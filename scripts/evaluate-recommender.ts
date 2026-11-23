// scripts/evaluate-recommender.ts
import pg from 'pg';

const { Pool } = pg;

interface RawListenRow {
  pseudonymous_user_key: string;
  recording_key: string;
  artist_key: string;
  track_name: string;
  artist_name: string;
  listened_at: Date;
  listened_date: string;
}

interface EvalMetricResult {
  modelName: string;
  isBaseline: boolean;
  ndcgAt10: number;
  catalogCoveragePct: number;
  precisionAt10: number;
  recallAt10: number;
  notes: string;
}

function calculateDcgAtK(recommended: string[], groundTruth: Set<string>, k = 10): number {
  let dcg = 0;
  for (let i = 0; i < Math.min(k, recommended.length); i++) {
    if (groundTruth.has(recommended[i])) {
      dcg += 1 / Math.log2(i + 2); // i=0 -> rank 1 -> log2(2) = 1
    }
  }
  return dcg;
}

function calculateIdcgAtK(groundTruthSize: number, k = 10): number {
  let idcg = 0;
  const numHits = Math.min(k, groundTruthSize);
  for (let i = 0; i < numHits; i++) {
    idcg += 1 / Math.log2(i + 2);
  }
  return idcg;
}

async function runEvaluation() {
  const pool = new Pool({
    connectionString:
      process.env.DATABASE_URL ??
      'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic'
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    console.log('=== SW MUSIC OFFLINE RECOMMENDER EVALUATION (TIME-SPLIT BENCHMARK) ===');

    const datasetId = process.argv[2] ?? 'lb_oct_2026_subset';
    const manifestRes = await client.query(
      'SELECT dataset_id, data_origin, observation_start_at, observation_end_at FROM dw.lb_dataset_manifests WHERE dataset_id = $1',
      [datasetId]
    );
    if (manifestRes.rows.length === 0) {
      throw new Error('Chưa có manifest cho dataset đã chọn. Hãy chạy npm run etl:listenbrainz trước.');
    }
    const { dataset_id, data_origin, observation_start_at, observation_end_at } = manifestRes.rows[0];
    console.log(`Dataset ${dataset_id} · data_origin=${data_origin}`);

    // 2. Tải toàn bộ lượt nghe theo thứ tự thời gian
    const listensRes = await client.query<RawListenRow>(
      `SELECT
        pseudonymous_user_key,
        recording_key,
        artist_key,
        track_name,
        artist_name,
        listened_at,
        listened_date::text
       FROM dw.lb_listens
       WHERE dataset_id = $1 AND data_origin = $2
       ORDER BY listened_at ASC`,
      [dataset_id, data_origin]
    );

    const allListens = listensRes.rows;
    if (allListens.length === 0) {
      throw new Error('Không có lượt nghe nào trong dw.lb_listens.');
    }

    // 3. Thiết lập mốc Time-Split T_split (Chọn mốc sau 10 ngày kể từ T_start để đảm bảo tập Test có đủ user hoạt động)
    const tStartMs = new Date(observation_start_at).getTime();
    const tEndMs = new Date(observation_end_at).getTime();
    const totalSpanMs = tEndMs - tStartMs;
    // For short fixtures (< 25 days), preserve the canonical 10-day split; for longer observation windows, use 60% train split
    const splitOffsetMs = totalSpanMs > 25 * 86400 * 1000 ? Math.floor(totalSpanMs * 0.6) : 10 * 86400 * 1000;
    const splitTimestamp = new Date(tStartMs + splitOffsetMs);
    const splitTsMs = splitTimestamp.getTime();

    console.log(`Khoảng quan sát: ${observation_start_at.toISOString().slice(0, 10)} -> ${observation_end_at.toISOString().slice(0, 10)}`);
    console.log(`Mốc Time-Split T_split: ${splitTimestamp.toISOString()}`);

    const trainListens: RawListenRow[] = [];
    const testListens: RawListenRow[] = [];

    for (const l of allListens) {
      if (new Date(l.listened_at).getTime() < splitTsMs) {
        trainListens.push(l);
      } else {
        testListens.push(l);
      }
    }

    console.log(`Lượt nghe Train: ${trainListens.length} | Lượt nghe Test: ${testListens.length}`);

    // Tập hợp người dùng và bài hát trong Train
    const trainUsers = new Set(trainListens.map((l) => l.pseudonymous_user_key));
    const catalogTracks = Array.from(new Set(trainListens.map((l) => l.recording_key)));
    const trackArtistMap = new Map<string, string>();
    for (const l of trainListens) {
      trackArtistMap.set(l.recording_key, l.artist_key);
    }

    // Ground truth cho tập Test theo từng user
    const testUserGroundTruth = new Map<string, Set<string>>();
    for (const l of testListens) {
      if (!testUserGroundTruth.has(l.pseudonymous_user_key)) {
        testUserGroundTruth.set(l.pseudonymous_user_key, new Set());
      }
      testUserGroundTruth.get(l.pseudonymous_user_key)!.add(l.recording_key);
    }

    // Chỉ đánh giá trên các người dùng có mặt ở cả Train và Test
    const evalUsers = Array.from(trainUsers).filter(
      (u) => testUserGroundTruth.has(u) && testUserGroundTruth.get(u)!.size > 0
    );

    console.log(`Người dùng đủ điều kiện đánh giá (Active ở cả Train & Test): ${evalUsers.length} users`);
    console.log(`Tổng số bài hát trong Catalog: ${catalogTracks.length} tracks\n`);

    if (evalUsers.length === 0) {
      throw new Error('Không có người dùng nào hoạt động ở cả 2 tập Train và Test.');
    }

    // 4. TÍNH ĐIỂM TƯƠNG TÁC TẬP TRAIN VỚI TIME DECAY (H = 14 ngày, C = 5 điểm/ngày)
    const H_DAYS = 14.0;
    const C_DAILY_CAP = 5.0;

    // user -> track -> date -> raw decayed points
    const userDailyScores = new Map<string, Map<string, Map<string, number>>>();

    for (const l of trainListens) {
      const u = l.pseudonymous_user_key;
      const track = l.recording_key;
      const dateStr = l.listened_date;
      const deltaDays = Math.max(0, (splitTsMs - new Date(l.listened_at).getTime()) / (86400 * 1000));
      const decayWeight = Math.pow(2, -deltaDays / H_DAYS);

      if (!userDailyScores.has(u)) userDailyScores.set(u, new Map());
      const uMap = userDailyScores.get(u)!;
      if (!uMap.has(track)) uMap.set(track, new Map());
      const tMap = uMap.get(track)!;
      tMap.set(dateStr, (tMap.get(dateStr) ?? 0) + decayWeight);
    }

    // user -> track -> capped aggregated score s(u, i)
    const userTasteProfiles = new Map<string, Map<string, number>>();
    // track -> overall popularity score in train
    const trackPopularity = new Map<string, number>();

    for (const [u, tracksMap] of userDailyScores.entries()) {
      if (!userTasteProfiles.has(u)) userTasteProfiles.set(u, new Map());
      const userProfile = userTasteProfiles.get(u)!;

      for (const [track, dailyMap] of tracksMap.entries()) {
        let totalTrackScore = 0;
        for (const rawDaily of dailyMap.values()) {
          totalTrackScore += Math.min(rawDaily, C_DAILY_CAP);
        }
        userProfile.set(track, totalTrackScore);
        trackPopularity.set(track, (trackPopularity.get(track) ?? 0) + totalTrackScore);
      }
    }

    // 5. XÂY DỰNG MA TRẬN ITEM SIMILARITY (Co-occurrence + Artist Affinity)
    const trackListeners = new Map<string, Set<string>>();
    for (const l of trainListens) {
      if (!trackListeners.has(l.recording_key)) trackListeners.set(l.recording_key, new Set());
      trackListeners.get(l.recording_key)!.add(l.pseudonymous_user_key);
    }

    const similarityMatrix = new Map<string, Map<string, number>>();
    for (let i = 0; i < catalogTracks.length; i++) {
      const tA = catalogTracks[i];
      if (!similarityMatrix.has(tA)) similarityMatrix.set(tA, new Map());
      for (let j = i; j < catalogTracks.length; j++) {
        const tB = catalogTracks[j];
        if (!similarityMatrix.has(tB)) similarityMatrix.set(tB, new Map());

        if (tA === tB) {
          similarityMatrix.get(tA)!.set(tB, 1.0);
          continue;
        }

        const setA = trackListeners.get(tA) ?? new Set();
        const setB = trackListeners.get(tB) ?? new Set();

        let intersection = 0;
        for (const user of setA) {
          if (setB.has(user)) intersection++;
        }

        const denom = Math.sqrt(setA.size * setB.size) + 0.1;
        let sim = intersection / denom;

        // Cùng nghệ sĩ được cộng thêm trọng số tương đồng gu nhạc
        if (trackArtistMap.get(tA) === trackArtistMap.get(tB)) {
          sim += 0.25;
        }

        similarityMatrix.get(tA)!.set(tB, sim);
        similarityMatrix.get(tB)!.set(tA, sim);
      }
    }

    // 6. POPULARITY BASELINE: TOP-10 PHỔ BIẾN NHẤT TOÀN TẬP TRAIN
    const sortedPopularityTracks = Array.from(catalogTracks).sort(
      (a, b) => (trackPopularity.get(b) ?? 0) - (trackPopularity.get(a) ?? 0)
    );
    const top10Popularity = sortedPopularityTracks.slice(0, 10);

    // 7. SINH GỢI Ý VÀ ĐÁNH GIÁ 2 MÔ HÌNH
    const modelsToEvaluate = [
      {
        name: 'Popularity Baseline (Top-10 Global)',
        isBaseline: true,
        recommendFn: (_user: string) => top10Popularity,
        notes: 'Chỉ gợi ý các bài hát phổ biến nhất toàn hệ thống, không cá nhân hóa.'
      },
      {
        name: 'Personalized Taste-Profile Recommender (Time-Decay H=14d, C=5)',
        isBaseline: false,
        recommendFn: (user: string) => {
          const profile = userTasteProfiles.get(user) ?? new Map<string, number>();
          const candidateScores = new Map<string, number>();

          for (const cand of catalogTracks) {
            let score = 0;
            for (const [historyTrack, userWeight] of profile.entries()) {
              const sim = similarityMatrix.get(historyTrack)?.get(cand) ?? 0;
              score += userWeight * sim;
            }
            // Thêm một lượng nhỏ baseline popularity để fallback
            score += 0.05 * (trackPopularity.get(cand) ?? 0);
            candidateScores.set(cand, score);
          }

          return Array.from(catalogTracks)
            .sort((a, b) => (candidateScores.get(b) ?? 0) - (candidateScores.get(a) ?? 0))
            .slice(0, 10);
        },
        notes: 'Cá nhân hóa theo vector sở thích decayed, có tính đến tương đồng nghệ sĩ và trần ngày.'
      }
    ];

    const results: EvalMetricResult[] = [];

    for (const m of modelsToEvaluate) {
      let sumNdcg = 0;
      let sumPrecision = 0;
      let sumRecall = 0;
      const allRecommendedTracks = new Set<string>();

      for (const u of evalUsers) {
        const recommended = m.recommendFn(u);
        recommended.forEach((t) => allRecommendedTracks.add(t));
        const gt = testUserGroundTruth.get(u)!;

        // NDCG@10
        const dcg = calculateDcgAtK(recommended, gt, 10);
        const idcg = calculateIdcgAtK(gt.size, 10);
        const ndcg = idcg > 0 ? dcg / idcg : 0;
        sumNdcg += ndcg;

        // Hits
        let hits = 0;
        for (let i = 0; i < Math.min(10, recommended.length); i++) {
          if (gt.has(recommended[i])) hits++;
        }

        sumPrecision += hits / 10;
        sumRecall += gt.size > 0 ? hits / gt.size : 0;
      }

      const evalN = evalUsers.length;
      const meanNdcg = sumNdcg / evalN;
      const meanPrecision = sumPrecision / evalN;
      const meanRecall = sumRecall / evalN;
      const catalogCoveragePct = (allRecommendedTracks.size / catalogTracks.length) * 100;

      results.push({
        modelName: m.name,
        isBaseline: m.isBaseline,
        ndcgAt10: Number(meanNdcg.toFixed(4)),
        catalogCoveragePct: Number(catalogCoveragePct.toFixed(2)),
        precisionAt10: Number(meanPrecision.toFixed(4)),
        recallAt10: Number(meanRecall.toFixed(4)),
        notes: m.notes
      });
    }

    // 8. IN BẢNG ĐỐI CHIẾU BENCHMARK RA CONSOLE
    console.log('--- KẾT QUẢ ĐỐI SOÁT BENCHMARK OFFLINE RECOMMENDER (NDCG@10 & COVERAGE) ---');
    console.table(
      results.map((r) => ({
        'Thuật toán (Model)': r.modelName,
        'NDCG@10': r.ndcgAt10,
        'Coverage (%)': `${r.catalogCoveragePct}%`,
        'Precision@10': `${(r.precisionAt10 * 100).toFixed(1)}%`,
        'Recall@10': `${(r.recallAt10 * 100).toFixed(1)}%`
      }))
    );

    // 9. LƯU KẾT QUẢ VÀO POSTGRESQL (dw.recommender_eval_runs, dw.recommender_eval_metrics)
    const runInsertRes = await client.query(
      `INSERT INTO dw.recommender_eval_runs (
        dataset_id, split_timestamp, train_listens_count, test_listens_count,
        eval_users_count, catalog_tracks_count, half_life_days, daily_cap, data_origin
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING run_id`,
      [
        dataset_id,
        splitTimestamp.toISOString(),
        trainListens.length,
        testListens.length,
        evalUsers.length,
        catalogTracks.length,
        H_DAYS,
        C_DAILY_CAP,
        data_origin
      ]
    );

    const runId = runInsertRes.rows[0].run_id;

    for (const r of results) {
      await client.query(
        `INSERT INTO dw.recommender_eval_metrics (
          run_id, model_name, is_baseline, ndcg_at_10,
          catalog_coverage_pct, precision_at_10, recall_at_10, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          runId,
          r.modelName,
          r.isBaseline,
          r.ndcgAt10,
          r.catalogCoveragePct,
          r.precisionAt10,
          r.recallAt10,
          r.notes
        ]
      );
    }

    await client.query('COMMIT');
    console.log(`Đã lưu kết quả đợt đánh giá vào dw.recommender_eval_runs (run_id: ${runId}).\n`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

void runEvaluation();
