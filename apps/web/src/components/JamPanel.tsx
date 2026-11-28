import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Disc3,
  LogOut,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  SkipForward,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { normalizeMusicQuery } from '../data/openCatalog';
import {
  buildJamInviteUrl,
  formatJamCodeInput,
  normalizeJamCodeInput,
  type JamPlaybackAction,
  type JamReactionEvent,
  type JamReactionKind,
  type JamRoomSnapshot,
} from '../player/jamClient';
import { cleanMusicTitle } from '../player/trackSources';
import { EqualizerBars } from './EqualizerBars';
import './jam.css';

const REACTION_BUTTONS: ReadonlyArray<{ kind: JamReactionKind; emoji: string; label: string }> = [
  { kind: 'fire', emoji: '🔥', label: 'Thả lửa' },
  { kind: 'heart', emoji: '💜', label: 'Thả tim' },
  { kind: 'headphones', emoji: '🎧', label: 'Đang phiêu' },
  { kind: 'sparkles', emoji: '✨', label: 'Lấp lánh' },
];

const REACTION_EMOJI_MAP: Record<JamReactionKind, string> = {
  fire: '🔥',
  heart: '💜',
  headphones: '🎧',
  sparkles: '✨',
};

interface FloatingBubble {
  key: string;
  emoji: string;
  sender: string;
  offsetX: number;
}

export interface JamPanelProps {
  room: JamRoomSnapshot | null;
  participantId: string | null;
  isHost: boolean;
  audioUnlocked: boolean;
  hasLocalTrackWarning: boolean;
  defaultDisplayName: string;
  curatedTracks: readonly Track[];
  busy?: boolean;
  error?: string | null;
  incomingReactions: readonly JamReactionEvent[];
  onCreateRoom: (displayName: string) => Promise<void> | void;
  onJoinRoom: (code: string, displayName: string) => Promise<void> | void;
  onLeaveRoom: () => Promise<void> | void;
  onUnlockAudio: () => void;
  onResyncNow: () => void;
  onToggleAllowGuestControl: (next: boolean) => void;
  onContributeTrack: (track: Track) => Promise<void> | void;
  onSendPlaybackControl: (action: JamPlaybackAction) => Promise<void> | void;
  onSendReaction: (kind: JamReactionKind) => Promise<void> | void;
  onNotify?: (message: string) => void;
  onBack?: () => void;
  onClose: () => void;
}

function resolveThumb(track: Track | null | undefined): { url: string | null; isYt: boolean } {
  if (!track) return { url: null, isYt: false };
  const isYt =
    track.provider === 'youtube'
    || Boolean(track.youtube_id)
    || track.id.startsWith('yt-')
    || Boolean(track.artwork_url?.includes('i.ytimg.com'));
  if (track.artwork_url) return { url: track.artwork_url, isYt };
  const ytId = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  if (ytId) return { url: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`, isYt: true };
  return { url: null, isYt };
}

export function JamPanel({
  room,
  participantId,
  isHost,
  audioUnlocked,
  hasLocalTrackWarning,
  defaultDisplayName,
  curatedTracks,
  busy = false,
  error = null,
  incomingReactions,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUnlockAudio,
  onResyncNow,
  onToggleAllowGuestControl,
  onContributeTrack,
  onSendPlaybackControl,
  onSendReaction,
  onNotify,
  onBack,
  onClose,
}: JamPanelProps) {
  const [displayName, setDisplayName] = useState(defaultDisplayName);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [lanIp, setLanIp] = useState<string | null>(null);
  const [songQuery, setSongQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [bubbles, setBubbles] = useState<FloatingBubble[]>([]);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const bubbleTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (defaultDisplayName && !displayName.trim()) {
      setDisplayName(defaultDisplayName);
    }
  }, [defaultDisplayName]);

  // Fetch active LAN IPv4 when in a room so localhost invite links work immediately on phones over Wi-Fi
  useEffect(() => {
    if (!room) return;
    let cancelled = false;
    void fetch('/api/jam/network-info')
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { lanIp?: string | null };
      })
      .then((data) => {
        if (!cancelled && data?.lanIp) {
          setLanIp(data.lanIp);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [room?.code]);

  // Spawn GPU-animated floating emoji bubbles on incoming reactions
  useEffect(() => {
    for (const rx of incomingReactions) {
      if (seenReactionIdsRef.current.has(rx.id)) continue;
      seenReactionIdsRef.current.add(rx.id);
      if (seenReactionIdsRef.current.size > 120) {
        const first = seenReactionIdsRef.current.values().next().value;
        if (first) seenReactionIdsRef.current.delete(first);
      }

      const offsetX = ((rx.id.charCodeAt(0) + rx.id.charCodeAt(rx.id.length - 1)) % 76) - 38;
      const bubble: FloatingBubble = {
        key: rx.id,
        emoji: REACTION_EMOJI_MAP[rx.kind] ?? '✨',
        sender: rx.displayName,
        offsetX,
      };
      setBubbles((prev) => [...prev.slice(-11), bubble]);

      const timer = window.setTimeout(() => {
        bubbleTimersRef.current.delete(rx.id);
        setBubbles((prev) => prev.filter((item) => item.key !== rx.id));
      }, 1450);
      bubbleTimersRef.current.set(rx.id, timer);
    }
  }, [incomingReactions]);

  useEffect(() => () => {
    for (const timer of bubbleTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    bubbleTimersRef.current.clear();
  }, []);

  // Quick song search: instant curated catalog match + debounced YouTube search fallback
  const localCatalogMatches = useMemo(() => {
    const trimmed = songQuery.trim();
    if (!trimmed) return [];
    const norm = normalizeMusicQuery(trimmed);
    const rawLower = trimmed.toLocaleLowerCase('vi');
    const results: Track[] = [];
    for (const track of curatedTracks) {
      if (track.id.startsWith('local:')) continue;
      const hay = normalizeMusicQuery(`${track.title} ${track.artist}`);
      const match = norm
        ? hay.includes(norm)
        : `${track.title} ${track.artist}`.toLocaleLowerCase('vi').includes(rawLower);
      if (match) {
        results.push(track);
        if (results.length >= 6) break;
      }
    }
    return results;
  }, [curatedTracks, songQuery]);

  useEffect(() => {
    const trimmed = songQuery.trim();
    if (trimmed.length < 2 || localCatalogMatches.length >= 4) {
      setOnlineResults([]);
      setSearchingOnline(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setSearchingOnline(true);
    const timer = window.setTimeout(() => {
      void fetch(`/api/youtube/search?q=${encodeURIComponent(trimmed)}&fallback=1`, {
        signal: controller.signal,
      })
        .then(async (res) => (res.ok ? ((await res.json()) as { items?: Track[] }) : null))
        .then((data) => {
          if (cancelled) return;
          const items = Array.isArray(data?.items) ? data!.items.slice(0, 5) : [];
          setOnlineResults(items);
        })
        .catch(() => {
          if (!cancelled) setOnlineResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingOnline(false);
        });
    }, 320);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [localCatalogMatches.length, songQuery]);

  const combinedSearchMatches = useMemo(() => {
    const seen = new Set<string>();
    const list: Track[] = [];
    for (const t of [...localCatalogMatches, ...onlineResults]) {
      const key = t.youtube_id || t.id;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(t);
      if (list.length >= 6) break;
    }
    return list;
  }, [localCatalogMatches, onlineResults]);

  const inviteUrl = useMemo(() => {
    if (!room) return '';
    return buildJamInviteUrl(room.code, lanIp);
  }, [lanIp, room]);

  const handleCopyInvite = async () => {
    if (!room || !inviteUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
      }
    } catch {}
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 2000);
    onNotify?.('Đã sao chép liên kết mời Nghe chung.');
  };

  const handleJoinSubmit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeJamCodeInput(joinCodeInput);
    if (!normalized) return;
    void onJoinRoom(normalized, displayName.trim() || defaultDisplayName || 'Thành viên');
  };

  const currentArt = resolveThumb(room?.track);
  const currentTitle = room?.track ? (cleanMusicTitle(room.track.title) || room.track.title) : '';

  return (
    <section className="jam-panel" id="sw-jam-panel" data-testid="jam-panel" aria-labelledby="jam-panel-heading">
      <header className="rp-header">
        {onBack && (
          <button
            type="button"
            className="rp-back-btn"
            aria-label="Quay lại bảng trước"
            title="Quay lại"
            onClick={onBack}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
        )}
        <div className="rp-header-text">
          <h2 id="jam-panel-heading">Nghe chung</h2>
          <p>{room ? `Phòng ${room.code} • ${room.members.length} người` : 'SW Live Jam thời gian thực'}</p>
        </div>
        <button
          type="button"
          className="btn-icon sp-queue-close-btn"
          aria-label="Đóng bảng Nghe chung"
          title="Đóng (Esc)"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="jam-body">
        {!room ? (
          <div className="jam-lobby">
            <div className="jam-field-group">
              <label htmlFor="jam-display-name" className="jam-field-label">
                Tên hiển thị của bạn
              </label>
              <input
                id="jam-display-name"
                type="text"
                className="jam-input"
                maxLength={40}
                placeholder="Nhập tên hiển thị..."
                value={displayName}
                onChange={(e) => setDisplayName(e.currentTarget.value)}
              />
            </div>

            <div className="jam-card jam-hero-card">
              <div className="jam-hero-icon" aria-hidden="true">
                <Radio size={22} />
              </div>
              <h3>Mở phòng nghe nhạc thời gian thực</h3>
              <p>
                Mời bạn bè trên điện thoại hoặc máy tính cùng nghe đồng bộ từng nhịp nhạc, thả cảm xúc và góp bài vào hàng đợi chung.
              </p>
              <button
                type="button"
                className="jam-btn-primary"
                data-testid="jam-create-btn"
                disabled={busy}
                onClick={() => void onCreateRoom(displayName.trim() || defaultDisplayName || 'Chủ phòng')}
              >
                <Radio size={16} aria-hidden="true" />
                <span>{busy ? 'Đang khởi tạo…' : 'Bắt đầu phòng Nghe chung'}</span>
              </button>
            </div>

            <form className="jam-card jam-join-card" onSubmit={handleJoinSubmit}>
              <div className="jam-card-head">
                <Users size={16} aria-hidden="true" />
                <h3>Tham gia phòng bằng mã 6 số</h3>
              </div>
              <div className="jam-join-row">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  className="jam-input jam-code-field"
                  data-testid="jam-code-input"
                  aria-label="Mã phòng 6 chữ số"
                  placeholder="482-916"
                  maxLength={7}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(formatJamCodeInput(e.currentTarget.value))}
                />
                <button
                  type="submit"
                  className="jam-btn-secondary"
                  data-testid="jam-join-btn"
                  disabled={busy || !normalizeJamCodeInput(joinCodeInput)}
                >
                  Tham gia phòng
                </button>
              </div>
            </form>

            {error && (
              <p className="jam-alert" role="alert">
                {error}
              </p>
            )}
          </div>
        ) : (
          <div className="jam-room-stage">
            {/* Floating GPU Reaction Stage */}
            <div className="jam-reactions-stage" aria-hidden="true">
              {bubbles.map((b) => (
                <span
                  key={b.key}
                  className="jam-reaction-fly"
                  style={{ '--rx-x': `${b.offsetX}px` } as CSSProperties}
                >
                  <span className="jam-reaction-emoji">{b.emoji}</span>
                  <small>{b.sender}</small>
                </span>
              ))}
            </div>

            {/* Mandatory Mobile/New-Tab Safe Audio Unlock Step for Listeners */}
            {!isHost && !audioUnlocked && (
              <div className="jam-card jam-unlock-banner" data-testid="jam-unlock-card">
                <div className="jam-unlock-head">
                  <Volume2 size={18} aria-hidden="true" />
                  <div>
                    <strong>Sẵn sàng đồng bộ âm thanh</strong>
                    <p>
                      {room.track
                        ? `${currentTitle} • ${room.track.artist}`
                        : `Cùng nghe trực tiếp với ${room.hostName}`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="jam-btn-primary jam-unlock-cta"
                  data-testid="jam-unlock-btn"
                  onClick={onUnlockAudio}
                >
                  <Play size={16} fill="currentColor" aria-hidden="true" />
                  <span>Chạm để bắt nhịp nghe chung</span>
                </button>
              </div>
            )}

            {/* Polite Host Local File Warning */}
            {isHost && hasLocalTrackWarning && (
              <div className="jam-local-notice" role="status" data-testid="jam-local-warning">
                Tệp nhạc cục bộ trên máy không thể truyền sang thiết bị khác. Hãy chọn một bài hát trực tuyến để đồng bộ cho cả phòng.
              </div>
            )}

            {/* Room Code & Invite Card */}
            <div className="jam-card jam-room-summary">
              <div className="jam-room-top">
                <span className="jam-live-pill">
                  <span className="jam-live-dot" aria-hidden="true" />
                  LIVE JAM
                </span>
                <span className="jam-role-badge">{isHost ? 'Chủ phòng' : `Host: ${room.hostName}`}</span>
              </div>

              <div className="jam-code-display-row">
                <div>
                  <span className="jam-code-caption">MÃ PHÒNG</span>
                  <strong className="jam-code-digits" data-testid="jam-room-code">
                    {room.code}
                  </strong>
                </div>

                <button
                  type="button"
                  className="jam-btn-primary jam-invite-btn"
                  data-testid="jam-copy-invite-btn"
                  onClick={() => void handleCopyInvite()}
                >
                  {copiedInvite ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                  <span>{copiedInvite ? 'Đã chép link' : 'Sao chép link mời'}</span>
                </button>
              </div>

              {lanIp && typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && (
                <p className="jam-lan-hint">
                  Link mời tự động dùng Wi-Fi LAN ({lanIp}) cho điện thoại cùng mạng.
                </p>
              )}

              {/* Current Synced Track Mini Row */}
              {room.track && (
                <div className="jam-now-playing-strip">
                  <span className="jam-track-thumb" aria-hidden="true">
                    {currentArt.url ? (
                      <img
                        src={currentArt.url}
                        alt=""
                        className={currentArt.isYt ? 'is-yt-crop' : undefined}
                      />
                    ) : (
                      <Disc3 size={18} />
                    )}
                  </span>
                  <div className="jam-track-meta">
                    <strong>{currentTitle}</strong>
                    <small>{room.track.artist}</small>
                  </div>
                  <EqualizerBars playing={room.playing} />
                </div>
              )}

              {/* Host / Listener Room Controls */}
              <div className="jam-room-controls">
                {isHost ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={room.allowGuestControl}
                    className={`jam-switch-row${room.allowGuestControl ? ' is-on' : ''}`}
                    data-testid="jam-guest-control-switch"
                    onClick={() => onToggleAllowGuestControl(!room.allowGuestControl)}
                  >
                    <span>Cho phép thành viên điều khiển</span>
                    <span className="jam-switch-track" aria-hidden="true">
                      <span className="jam-switch-thumb" />
                    </span>
                  </button>
                ) : (
                  <div className="jam-listener-actions">
                    <button
                      type="button"
                      className="jam-btn-secondary"
                      data-testid="jam-resync-btn"
                      onClick={onResyncNow}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      <span>Đồng bộ nhịp</span>
                    </button>

                    {room.allowGuestControl && (
                      <>
                        <button
                          type="button"
                          className="jam-btn-icon"
                          aria-label={room.playing ? 'Tạm dừng phòng' : 'Phát tiếp phòng'}
                          title={room.playing ? 'Tạm dừng phòng' : 'Phát tiếp phòng'}
                          onClick={() => void onSendPlaybackControl('toggle')}
                        >
                          {room.playing ? <Pause size={15} /> : <Play size={15} />}
                        </button>
                        <button
                          type="button"
                          className="jam-btn-icon"
                          aria-label="Chuyển bài tiếp theo"
                          title="Bài tiếp theo"
                          onClick={() => void onSendPlaybackControl('next')}
                        >
                          <SkipForward size={15} />
                        </button>
                      </>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  className="jam-leave-btn"
                  data-testid="jam-leave-btn"
                  onClick={() => void onLeaveRoom()}
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span>{isHost ? 'Kết thúc phòng' : 'Rời phòng'}</span>
                </button>
              </div>
            </div>

            {/* 4 Emoji Reactions Bar */}
            <div className="jam-reactions-bar" role="group" aria-label="Thả cảm xúc vào phòng">
              {REACTION_BUTTONS.map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  className="jam-reaction-btn"
                  data-reaction={item.kind}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => void onSendReaction(item.kind)}
                >
                  <span aria-hidden="true">{item.emoji}</span>
                </button>
              ))}
            </div>

            {/* Quick Contribute Track Search */}
            <section className="jam-section" aria-label="Góp bài vào phòng">
              <div className="jam-section-head">
                <h3>Góp bài vào phòng</h3>
                {searchingOnline && <span className="jam-subtle-tag">Đang tìm…</span>}
              </div>

              <div className="jam-search-box">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  className="jam-search-input"
                  data-testid="jam-song-search"
                  placeholder="Tìm bài hát trực tuyến để góp vào phòng..."
                  aria-label="Tìm bài hát góp vào phòng"
                  value={songQuery}
                  onChange={(e) => setSongQuery(e.currentTarget.value)}
                />
                {songQuery && (
                  <button
                    type="button"
                    className="jam-search-clear"
                    aria-label="Xóa từ khóa"
                    onClick={() => setSongQuery('')}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>

              {songQuery.trim() && (
                <div className="jam-search-results">
                  {combinedSearchMatches.length > 0 ? (
                    combinedSearchMatches.map((track) => {
                      const thumb = resolveThumb(track);
                      return (
                        <div key={track.id} className="jam-track-row">
                          <span className="jam-track-thumb" aria-hidden="true">
                            {thumb.url ? (
                              <img
                                src={thumb.url}
                                alt=""
                                loading="lazy"
                                className={thumb.isYt ? 'is-yt-crop' : undefined}
                              />
                            ) : (
                              <Disc3 size={16} />
                            )}
                          </span>
                          <div className="jam-track-meta">
                            <strong>{cleanMusicTitle(track.title) || track.title}</strong>
                            <small>{track.artist}</small>
                          </div>
                          <button
                            type="button"
                            className="jam-contribute-btn"
                            data-testid="jam-contribute-btn"
                            aria-label={`Góp bài ${track.title}`}
                            onClick={() => {
                              void onContributeTrack(track);
                              setSongQuery('');
                            }}
                          >
                            <Plus size={14} aria-hidden="true" />
                            <span>Góp bài</span>
                          </button>
                        </div>
                      );
                    })
                  ) : !searchingOnline ? (
                    <p className="jam-empty-note">Không tìm thấy bài hát phù hợp.</p>
                  ) : null}
                </div>
              )}
            </section>

            {/* Online Members */}
            <section className="jam-section" aria-label="Thành viên trực tuyến">
              <div className="jam-section-head">
                <h3>Thành viên ({room.members.length}/16)</h3>
              </div>
              <ul className="jam-member-list">
                {room.members.map((member) => {
                  const isSelf = member.id === participantId;
                  return (
                    <li key={member.id} className="jam-member-row" data-testid="jam-member-row">
                      <span className="jam-member-avatar" aria-hidden="true">
                        {(member.displayName.trim().charAt(0) || 'U').toUpperCase()}
                      </span>
                      <div className="jam-member-info">
                        <strong>
                          {member.displayName}
                          {isSelf ? ' (Bạn)' : ''}
                        </strong>
                        <small>{member.isHost ? 'Chủ phòng' : 'Đang nghe cùng'}</small>
                      </div>
                      <EqualizerBars playing={Boolean(room.track && room.playing)} />
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Upcoming Room Queue */}
            <section className="jam-section" aria-label="Sắp phát trong phòng">
              <div className="jam-section-head">
                <h3>Sắp phát ({room.upcoming.length})</h3>
              </div>
              {room.upcoming.length > 0 ? (
                <div className="jam-upcoming-list">
                  {room.upcoming.slice(0, 12).map((item, idx) => {
                    const thumb = resolveThumb(item);
                    return (
                      <div key={`${item.id}-${idx}`} className="jam-track-row">
                        <span className="jam-track-thumb" aria-hidden="true">
                          {thumb.url ? (
                            <img
                              src={thumb.url}
                              alt=""
                              loading="lazy"
                              className={thumb.isYt ? 'is-yt-crop' : undefined}
                            />
                          ) : (
                            <Disc3 size={16} />
                          )}
                        </span>
                        <div className="jam-track-meta">
                          <strong>{cleanMusicTitle(item.title) || item.title}</strong>
                          <small>
                            {item.artist}
                            {item.jam_added_by ? ` • Thêm bởi ${item.jam_added_by}` : ''}
                          </small>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="jam-empty-note">Chưa có bài sắp phát. Hãy tìm bài hát ở trên để góp vào phòng.</p>
              )}
            </section>

            {error && (
              <p className="jam-alert" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
