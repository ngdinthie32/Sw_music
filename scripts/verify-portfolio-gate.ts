// scripts/verify-portfolio-gate.ts
import {readFileSync} from 'node:fs';
import {equal, ok} from 'node:assert/strict';
import {notebookPath, numbersPath, snapshotDigest, type ReportNumbers} from './report-numbers';

export function verifyPortfolioGate(numbersFilePath = numbersPath, notebookFilePath = notebookPath) {
  const snapshotRaw = readFileSync(numbersFilePath, 'utf8');
  const snapshot = JSON.parse(snapshotRaw) as ReportNumbers;
  const numbers = snapshot.numbers;

  console.log('=== SW MUSIC · PORTFOLIO ACCEPTANCE GATE VERIFICATION ===');

  // Check 1: ListenBrainz CC0 Public Listens >= 100,000
  const publicListens = numbers.public_listens;
  ok(publicListens, 'Missing public_listens in numbers.json');
  console.log(`- Public Listens Status: ${publicListens.status}, Value: ${publicListens.value}`);
  equal(publicListens.status, 'measured', 'public_listens must be measured for portfolio acceptance');
  ok(typeof publicListens.value === 'number' && publicListens.value >= 100_000,
    `public_listens must be >= 100,000 (actual: ${publicListens.value})`);

  // Check 2: ListenBrainz CC0 Public Accounts >= 500
  const publicAccounts = numbers.public_accounts;
  ok(publicAccounts, 'Missing public_accounts in numbers.json');
  console.log(`- Public Accounts Status: ${publicAccounts.status}, Value: ${publicAccounts.value}`);
  equal(publicAccounts.status, 'measured', 'public_accounts must be measured for portfolio acceptance');
  ok(typeof publicAccounts.value === 'number' && publicAccounts.value >= 500,
    `public_accounts must be >= 500 (actual: ${publicAccounts.value})`);

  // Check 3: At least 1 public cohort with N >= 30 and Wilson 95% CI
  const publicCohorts = Object.entries(numbers).filter(([k]) => /^public_w1_\d{4}-\d{2}-\d{2}$/.test(k));
  const validCohorts = publicCohorts.filter(([, c]) =>
    c.status === 'measured' && typeof c.n === 'number' && c.n >= 30 &&
    typeof c.filter?.ci_low_pct === 'number' && typeof c.filter?.ci_high_pct === 'number'
  );
  console.log(`- Public Cohorts: ${publicCohorts.length} total, ${validCohorts.length} meeting N >= 30 with Wilson CI`);
  ok(validCohorts.length >= 1, 'Portfolio acceptance requires at least 1 public cohort with N >= 30 and Wilson CI');

  // Check 4: At least 1 public behavioral segment with N >= 30
  const publicSegments = Object.entries(numbers).filter(([k]) => k.startsWith('public_segment_'));
  const validSegments = publicSegments.filter(([, s]) =>
    s.status === 'measured' && typeof s.filter?.segment_accounts === 'number' && s.filter.segment_accounts >= 30
  );
  console.log(`- Public Segments: ${publicSegments.length} total, ${validSegments.length} meeting N >= 30`);
  ok(validSegments.length >= 1, 'Portfolio acceptance requires at least 1 public behavioral segment with N >= 30');

  // Check 5: Recommender Benchmark in snapshot
  const recommenderKeys = Object.keys(numbers).filter((k) => k.startsWith('recommender_'));
  console.log(`- Recommender Benchmark Metrics: ${recommenderKeys.length} metrics found`);
  ok(recommenderKeys.length >= 1, 'Portfolio acceptance requires offline recommender benchmark metrics in snapshot');

  // Check 6: Matching snapshot digest with notebook metadata
  const notebookRaw = readFileSync(notebookFilePath, 'utf8');
  const notebook = JSON.parse(notebookRaw) as {metadata?: {swmusic?: {snapshot_sha256?: string}}};
  const expectedDigest = snapshotDigest(snapshotRaw);
  const actualDigest = notebook.metadata?.swmusic?.snapshot_sha256;
  console.log(`- Snapshot SHA256: ${expectedDigest}`);
  console.log(`- Notebook Metadata SHA256: ${actualDigest}`);
  equal(actualDigest, expectedDigest, 'Notebook snapshot_sha256 metadata does not match reports/numbers.json digest');

  console.log('✅ ALL PORTFOLIO ACCEPTANCE GATE CRITERIA SATISFIED.');
}

if (import.meta.main) {
  try {
    verifyPortfolioGate();
  } catch (err) {
    console.error('❌ PORTFOLIO ACCEPTANCE GATE FAILED:', err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
