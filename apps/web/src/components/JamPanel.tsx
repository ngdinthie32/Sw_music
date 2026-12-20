import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Disc3,
  Flame,
  Headphones,
  Heart,
  Link2,
  ListMusic,
  ListStart,
  LogOut,
  MoreHorizontal,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  User,
  Users,
  UserX,
  Volume2,
  X,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { normalizeMusicQuery } from '../data/openCatalog';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import {
  buildArtistProfilePath,
  getPrimaryArtistHref,
  isGenericArtistLabel,
} from '../player/artistDirectory';
import {
  buildJamInviteUrl,
  formatJamCodeInput,
  normalizeJamCodeInput,
  type JamReactionEvent,
  type JamReactionKind,
  type JamRoomSnapshot,
} from '../player/jamClient';
import {
  addTrackToPersonalPlaylist,
  createInstantPersonalPlaylist,
  isTrackInPersonalPlaylist,
  isTrackSupportedInPersonalPlaylist,
  readPersonalPlaylists,
  type UserPlaylist,
} from '../player/personalPlaylists';
import { buildTrackShareUrl, isShareableTrack } from '../player/shareLinks';
import { cleanMusicTitle, youtubeWatchUrl } from '../player/trackSources';
import { EqualizerBars } from './EqualizerBars';
import { filterOnlineSearchResults, stripRedundantArtistPrefix } from './useUnifiedSearch';
import './jam.css';
import { usePlaybackProfile } from '../config/playbackProfile';

const REACTION_BUTTONS: ReadonlyArray<{
  kind: JamReactionKind;
  label: string;
  Icon: typeof Flame;
}> = [
  { kind: 'fire', label: 'Thả lửa', Icon: Flame },
  { kind: 'heart', label: 'Thả tim', Icon: Heart },
  { kind: 'headphones', label: 'Đang phiêu', Icon: Headphones },
  { kind: 'sparkles', label: 'Lấp lánh', Icon: Sparkles },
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
  initialJoinCode?: string | null;
  requestCooldownUntilMs?: number;
  curatedTracks: readonly Track[];
  busy?: boolean;
  error?: string | null;
  incomingReactions: readonly JamReactionEvent[];
  userId?: string | null;
  favorites?: readonly Track[];
  playlists?: UserPlaylist[];
  enrichTrack?: (track: Track) => Track;
  onCreateRoom: (displayName: string) => Promise<void> | void;
  onJoinRoom: (code: string, displayName: string) => Promise<void> | void;
  onLeaveRoom: () => Promise<void> | void;
  onUnlockAudio: () => void;
  onResyncNow: () => void;
  onContributeTrack: (track: Track) => Promise<void> | void;
  onModerateRequest?: (requestId: string, decision: 'approve' | 'reject') => Promise<void> | void;
  onWithdrawRequest?: (requestId: string) => Promise<void> | void;
  onPlayUpcomingAt?: (upcomingIndex: number, track: Track) => void;
  onMoveUpcomingToNext?: (upcomingIndex: number, track: Track) => void;
  onRemoveUpcomingAt?: (upcomingIndex: number, track: Track) => void;
  onToggleFavorite?: (track: Track) => void;
  onNavigate?: (href: string) => void;
  onRequireAuth?: () => void;
  onKickMember?: (targetParticipantId: string, memberName: string) => Promise<void> | void;
  onSendReaction: (kind: JamReactionKind) => Promise<void> | void;
  onNotify?: (message: string) => void;
  onBack?: () => void;
  onClose: () => void;
}

function getTrackYtId(track: Track | null | undefined): string {
  if (!track) return '';
  const raw = track.youtube_id
    || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''));
  return raw ? resolveOfficialYouTubeId(raw) : '';
}

function resolveThumb(track: Track | null | undefined): { url: string | null; isYt: boolean } {
  if (!track) return { url: null, isYt: false };
  const ytId = getTrackYtId(track);
  const url = track.artwork_url || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null);
  if (!url) return { url: null, isYt: false };
  const isYt = Boolean(url.includes('i.ytimg.com'));
  return { url, isYt };
}

function formatJamDuration(durationMs?: number): string {
  if (!durationMs || !Number.isFinite(durationMs) || durationMs <= 0) return '';
  const totalSec = Math.round(durationMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const rem = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${rem}`;
}

function resolveArtistDestination(artist?: string | null): string | null {
  const trimmed = artist?.trim();
  if (!trimmed || isGenericArtistLabel(trimmed)) return null;
  return getPrimaryArtistHref(trimmed)
    ?? buildArtistProfilePath(trimmed)
    ?? `/search?q=${encodeURIComponent(trimmed)}`;
}

function isTrackFavorited(track: Track, favorites: readonly Track[]): boolean {
  if (favorites.some((fav) => fav.id === track.id)) return true;
  const ytId = getTrackYtId(track);
  if (!ytId) return false;
  return favorites.some((fav) => getTrackYtId(fav) === ytId);
}

interface JamTrackMoreMenuProps {
  track: Track;
  displayTitle: string;
  isHost: boolean;
  isNowPlaying?: boolean;
  upcomingIndex?: number;
  liked: boolean;
  userId?: string | null;
  playlists?: UserPlaylist[];
  triggerTestId?: string;
  onPlayNow?: () => void;
  onMoveNext?: () => void;
  onRemoveFromQueue?: () => void;
  onToggleFavorite?: (track: Track) => void;
  onNavigate?: (href: string) => void;
  onRequireAuth?: () => void;
  onNotify?: (message: string) => void;
}

function JamTrackMoreMenu({
  track,
  displayTitle,
  isHost,
  isNowPlaying = false,
  upcomingIndex = 0,
  liked,
  userId,
  playlists,
  triggerTestId,
  onPlayNow,
  onMoveNext,
  onRemoveFromQueue,
  onToggleFavorite,
  onNavigate,
  onRequireAuth,
  onNotify,
}: JamTrackMoreMenuProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'root' | 'playlists'>('root');
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 12, top: 12 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const focusFirstOnOpenRef = useRef(false);

  const isLocalOnly = track.id.startsWith('local:')
    || ('localFile' in track && Boolean((track as { localFile?: unknown }).localFile));
  const canAddPlaylist = !isLocalOnly && isTrackSupportedInPersonalPlaylist(track);
  const canShare = !isLocalOnly && (isShareableTrack(track) || Boolean(getTrackYtId(track)));
  const artistHref = useMemo(
    () => (open ? resolveArtistDestination(track.artist) : null),
    [open, track.artist],
  );
  const effectivePlaylists = useMemo(() => {
    if (!open || step !== 'playlists') return playlists ?? [];
    if (playlists && playlists.length > 0) return playlists;
    return readPersonalPlaylists(userId);
  }, [open, playlists, step, userId]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setStep('root');
    if (restoreFocus) {
      queueMicrotask(() => triggerRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const popEl = popoverRef.current;
    const menuW = popEl?.offsetWidth || 246;
    const menuH = popEl?.offsetHeight || (step === 'playlists' ? 250 : 256);
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const pad = 10;

    let left = rect.right - menuW;
    if (left < pad) left = Math.min(rect.left, vw - menuW - pad);
    left = Math.max(pad, Math.min(left, vw - menuW - pad));

    const spaceBelow = vh - rect.bottom - pad;
    let top = rect.bottom + 6;
    if (spaceBelow < menuH && rect.top - pad > spaceBelow) {
      top = Math.max(pad, rect.top - menuH - 6);
    } else {
      top = Math.max(pad, Math.min(top, vh - menuH - pad));
    }
    setCoords({ left: Math.round(left), top: Math.round(top) });
  }, [step]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    if (focusFirstOnOpenRef.current) {
      focusFirstOnOpenRef.current = false;
      const firstItem = popoverRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
      firstItem?.focus({ preventScroll: true });
    }
  }, [open, step, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      closeMenu(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (step === 'playlists') {
          setStep('root');
        } else {
          closeMenu(true);
        }
        return;
      }
      if (event.key === 'Tab') {
        closeMenu(false);
      }
    };

    const onScroll = (event: Event) => {
      if (popoverRef.current && event.target instanceof Node && popoverRef.current.contains(event.target)) {
        return;
      }
      closeMenu(false);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [closeMenu, open, step, updatePosition]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (step === 'playlists' && event.key === 'ArrowLeft') {
      event.preventDefault();
      setStep('root');
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const pop = popoverRef.current;
    if (!pop) return;
    const items = [...pop.querySelectorAll<HTMLButtonElement>('[role="menuitem"], .jam-menu-back')].filter(
      (btn) => !btn.disabled,
    );
    if (!items.length) return;
    event.preventDefault();
    const cur = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIdx =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : cur < 0
            ? 0
            : (cur + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    items[nextIdx]?.focus({ preventScroll: true });
  };

  const handleOpenPlaylistsStep = () => {
    if (!userId) {
      closeMenu(false);
      onNotify?.('Vui lòng đăng nhập để thêm bài hát vào danh sách phát.');
      if (onRequireAuth) onRequireAuth();
      else onNavigate?.('/login');
      return;
    }
    focusFirstOnOpenRef.current = true;
    setStep('playlists');
  };

  const handleCreatePlaylistWithTrack = () => {
    if (!userId) {
      handleOpenPlaylistsStep();
      return;
    }
    const created = createInstantPersonalPlaylist(userId, track);
    closeMenu(false);
    if (!created) {
      onNotify?.('Không thể tạo danh sách phát mới.');
      return;
    }
    onNotify?.(`Đã tạo danh sách phát “${created.name}” và thêm bài hát.`);
  };

  const handleSelectPlaylist = (playlist: UserPlaylist) => {
    if (!userId) {
      handleOpenPlaylistsStep();
      return;
    }
    const res = addTrackToPersonalPlaylist(userId, playlist.id, track);
    closeMenu(false);
    if (res.status === 'added') {
      onNotify?.(`Đã thêm “${displayTitle}” vào “${playlist.name}”.`);
    } else if (res.status === 'duplicate') {
      onNotify?.(`Bài hát đã có trong “${playlist.name}”.`);
    } else {
      onNotify?.('Không thể thêm bài hát vào danh sách phát.');
    }
  };

  const handleCopyTrackLink = async () => {
    closeMenu(false);
    const ytId = getTrackYtId(track);
    const url = buildTrackShareUrl(track, 0) ?? (ytId ? youtubeWatchUrl(ytId) : null);
    if (!url) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
    } catch {}
    onNotify?.('Đã sao chép liên kết bài hát.');
  };

  const showHostUpcomingActions = isHost && !isNowPlaying;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`jam-more-btn${open ? ' is-open' : ''}`}
        data-testid={triggerTestId}
        aria-label={`Tùy chọn cho ${displayTitle}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Tùy chọn bài hát"
        onClick={(event) => {
          event.stopPropagation();
          if (open) {
            closeMenu(false);
          } else {
            focusFirstOnOpenRef.current = event.detail === 0;
            setStep('root');
            setOpen(true);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            focusFirstOnOpenRef.current = true;
            setStep('root');
            setOpen(true);
          }
        }}
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          className="jam-more-popover"
          data-testid="jam-more-popover"
          role="menu"
          aria-label={`Menu bài hát ${displayTitle}`}
          style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={handleMenuKeyDown}
        >
          {step === 'root' ? (
            <>
              {showHostUpcomingActions && (
                <>
                  {onPlayNow && (
                    <button
                      type="button"
                      role="menuitem"
                      className="jam-menu-item"
                      onClick={() => {
                        closeMenu(false);
                        onPlayNow();
                      }}
                    >
                      <Play size={15} aria-hidden="true" />
                      <span className="jam-menu-label">Phát ngay cho cả phòng</span>
                    </button>
                  )}

                  {upcomingIndex > 0 && onMoveNext && (
                    <button
                      type="button"
                      role="menuitem"
                      className="jam-menu-item"
                      onClick={() => {
                        closeMenu(false);
                        onMoveNext();
                      }}
                    >
                      <ListStart size={15} aria-hidden="true" />
                      <span className="jam-menu-label">Đưa lên phát tiếp theo</span>
                    </button>
                  )}

                  {onRemoveFromQueue && (
                    <button
                      type="button"
                      role="menuitem"
                      className="jam-menu-item is-danger"
                      onClick={() => {
                        closeMenu(false);
                        onRemoveFromQueue();
                      }}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                      <span className="jam-menu-label">Xóa khỏi hàng đợi phòng</span>
                    </button>
                  )}

                  <hr className="jam-menu-sep" />
                </>
              )}

              {!isLocalOnly && onToggleFavorite && (
                <button
                  type="button"
                  role="menuitem"
                  className="jam-menu-item"
                  onClick={() => {
                    closeMenu(false);
                    onToggleFavorite(track);
                  }}
                >
                  <Heart
                    size={15}
                    fill={liked ? '#22d3ee' : 'none'}
                    color={liked ? '#22d3ee' : 'currentColor'}
                    aria-hidden="true"
                  />
                  <span className="jam-menu-label">
                    {liked ? 'Xóa khỏi Bài hát yêu thích' : 'Thêm vào Bài hát yêu thích'}
                  </span>
                </button>
              )}

              {canAddPlaylist && (
                <button
                  type="button"
                  role="menuitem"
                  className="jam-menu-item"
                  onClick={handleOpenPlaylistsStep}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span className="jam-menu-label">Thêm vào danh sách phát</span>
                  <ChevronRight size={14} className="jam-menu-trail" aria-hidden="true" />
                </button>
              )}

              {artistHref && onNavigate && (
                <button
                  type="button"
                  role="menuitem"
                  className="jam-menu-item"
                  onClick={() => {
                    closeMenu(false);
                    onNavigate(artistHref);
                  }}
                >
                  <User size={15} aria-hidden="true" />
                  <span className="jam-menu-label">Đi tới nghệ sĩ</span>
                </button>
              )}

              {(!isHost || isNowPlaying) && canShare && (
                <button
                  type="button"
                  role="menuitem"
                  className="jam-menu-item"
                  onClick={() => void handleCopyTrackLink()}
                >
                  <Link2 size={15} aria-hidden="true" />
                  <span className="jam-menu-label">Sao chép liên kết bài hát</span>
                </button>
              )}
            </>
          ) : (
            <>
              <div className="jam-menu-subhead">
                <button
                  type="button"
                  className="jam-menu-back"
                  onClick={() => setStep('root')}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Chọn danh sách phát</span>
                </button>
              </div>

              <button
                type="button"
                role="menuitem"
                className="jam-menu-item is-create"
                onClick={handleCreatePlaylistWithTrack}
              >
                <Plus size={15} aria-hidden="true" />
                <span className="jam-menu-label">+ Tạo danh sách phát mới</span>
              </button>

              <div className="jam-menu-pl-list">
                {effectivePlaylists.length > 0 ? (
                  effectivePlaylists.map((pl) => {
                    const alreadyIn = isTrackInPersonalPlaylist(pl, track);
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        role="menuitem"
                        className={`jam-menu-item${alreadyIn ? ' is-accent' : ''}`}
                        onClick={() => handleSelectPlaylist(pl)}
                      >
                        <ListMusic size={15} aria-hidden="true" />
                        <span className="jam-menu-label">{pl.name}</span>
                        {alreadyIn && <Check size={14} className="jam-menu-trail" aria-hidden="true" />}
                      </button>
                    );
                  })
                ) : (
                  <p className="jam-menu-empty">Chưa có danh sách phát nào.</p>
                )}
              </div>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

export function JamPanel({
  room,
  participantId,
  isHost,
  audioUnlocked,
  hasLocalTrackWarning,
  defaultDisplayName,
  initialJoinCode = null,
  requestCooldownUntilMs = 0,
  curatedTracks,
  busy = false,
  error = null,
  incomingReactions,
  userId = null,
  favorites = [],
  playlists,
  enrichTrack,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUnlockAudio,
  onResyncNow,
  onContributeTrack,
  onModerateRequest,
  onWithdrawRequest,
  onPlayUpcomingAt,
  onMoveUpcomingToNext,
  onRemoveUpcomingAt,
  onToggleFavorite,
  onNavigate,
  onRequireAuth,
  onKickMember,
  onSendReaction,
  onNotify,
  onBack,
  onClose,
}: JamPanelProps) {
  const [displayName, setDisplayName] = useState(defaultDisplayName);
  const [joinCodeInput, setJoinCodeInput] = useState(() => (initialJoinCode ? formatJamCodeInput(initialJoinCode) : ''));
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [lanIp, setLanIp] = useState<string | null>(null);
  const [songQuery, setSongQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [bubbles, setBubbles] = useState<FloatingBubble[]>([]);
  const [cooldownNowMs, setCooldownNowMs] = useState(() => Date.now());
  const playbackProfile = usePlaybackProfile();
  const jamLockedForGuest = playbackProfile.requireAuthForPlayback && !userId;
  const displayNameInputRef = useRef<HTMLInputElement>(null);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const bubbleTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (defaultDisplayName && !displayName.trim()) {
      setDisplayName(defaultDisplayName);
    }
  }, [defaultDisplayName]);

  // Prefill invite code when opened via /jam/:code & focus name input if empty
  useEffect(() => {
    if (!initialJoinCode || room) return;
    setJoinCodeInput(formatJamCodeInput(initialJoinCode));
    if (!displayName.trim() && !defaultDisplayName.trim()) {
      window.requestAnimationFrame(() => {
        displayNameInputRef.current?.focus();
      });
    }
  }, [defaultDisplayName, initialJoinCode, room]);

  // Lightweight 1s countdown ticker ONLY while listener is in 15s request cooldown
  const cooldownRemainingSec = Math.max(0, Math.ceil((requestCooldownUntilMs - cooldownNowMs) / 1000));
  useEffect(() => {
    if (requestCooldownUntilMs <= Date.now()) return;
    setCooldownNowMs(Date.now());
    const timer = window.setInterval(() => {
      const now = Date.now();
      setCooldownNowMs(now);
      if (now >= requestCooldownUntilMs) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [requestCooldownUntilMs]);

  // Silently fetch active LAN IPv4 so localhost invite links work seamlessly on phones over Wi-Fi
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

  // Spawn GPU-animated floating reaction bubbles on incoming reactions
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
    if (
      (!playbackProfile.allowGuestOnlineSearch && !userId)
      || trimmed.length < 2
      || localCatalogMatches.length >= 4
    ) {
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
          const items = Array.isArray(data?.items)
            ? filterOnlineSearchResults(data.items, trimmed).slice(0, 5)
            : [];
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
  }, [localCatalogMatches.length, playbackProfile.allowGuestOnlineSearch, songQuery, userId]);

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

  const trimmedDisplayName = displayName.trim();
  const normalizedJoinCode = normalizeJamCodeInput(joinCodeInput);
  const canJoinRoom = !busy && Boolean(normalizedJoinCode) && Boolean(trimmedDisplayName);

  const handleJoinSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!normalizedJoinCode || !trimmedDisplayName) return;
    void onJoinRoom(normalizedJoinCode, trimmedDisplayName);
  };

  const curatedLookup = useMemo(() => {
    const byId = new Map<string, Track>();
    const byYt = new Map<string, Track>();
    for (const item of curatedTracks) {
      byId.set(item.id, item);
      const ytId = getTrackYtId(item);
      if (ytId && !byYt.has(ytId)) {
        byYt.set(ytId, item);
      }
    }
    return { byId, byYt };
  }, [curatedTracks]);

  const resolveEnrichedTrack = useCallback(
    <T extends Track>(raw: T): T => {
      const base = enrichTrack ? (enrichTrack(raw) as T) : raw;
      const ytId = getTrackYtId(base);
      const found = curatedLookup.byId.get(base.id) ?? (ytId ? curatedLookup.byYt.get(ytId) : undefined);
      const isGenericYt = !base.artwork_url || /i\.ytimg\.com\/vi\/[^/]+\/(?:mq|hq)default\.jpg/i.test(base.artwork_url);
      const nextDuration = base.duration_ms > 0 ? base.duration_ms : (found?.duration_ms ?? 0);
      const nextArtwork = (!isGenericYt ? base.artwork_url : found?.artwork_url)
        || base.artwork_url
        || found?.artwork_url
        || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null);
      if (nextDuration === base.duration_ms && nextArtwork === (base.artwork_url ?? null)) {
        return base;
      }
      return {
        ...base,
        duration_ms: nextDuration,
        artwork_url: nextArtwork,
      };
    },
    [curatedLookup, enrichTrack],
  );

  const enrichedCurrentTrack = useMemo(
    () => (room?.track ? resolveEnrichedTrack(room.track) : null),
    [resolveEnrichedTrack, room?.track],
  );
  const currentArt = resolveThumb(enrichedCurrentTrack);
  const stageRgb = useAdaptiveArtworkRgb(currentArt.url ?? undefined, enrichedCurrentTrack?.id ?? room?.code ?? 'jam');
  const currentTitle = enrichedCurrentTrack
    ? stripRedundantArtistPrefix(cleanMusicTitle(enrichedCurrentTrack.title) || enrichedCurrentTrack.title, enrichedCurrentTrack.artist)
    : '';
  const currentDurationLabel = formatJamDuration(enrichedCurrentTrack?.duration_ms);
  const enrichedUpcoming = useMemo(
    () => (room?.upcoming ?? []).slice(0, 12).map((item) => resolveEnrichedTrack(item)),
    [resolveEnrichedTrack, room?.upcoming],
  );
  const pendingRequests = room?.pendingRequests ?? [];
  const myPendingRequests = useMemo(
    () => (participantId ? pendingRequests.filter((item) => item.participantId === participantId) : []),
    [participantId, pendingRequests],
  );
  const hasInviteCode = Boolean(initialJoinCode);

  const joinCard = (
    <form
      className={`jam-card jam-join-card${hasInviteCode ? ' is-highlighted' : ''}`}
      onSubmit={handleJoinSubmit}
    >
      <div className="jam-card-head">
        <Users size={16} aria-hidden="true" />
        <h3>
          {hasInviteCode && normalizedJoinCode
            ? `Tham gia phòng ${normalizedJoinCode}`
            : 'Tham gia phòng bằng mã 6 số'}
        </h3>
      </div>

      {hasInviteCode && (
        <p className="jam-invite-note">
          Nhập tên hiển thị của bạn rồi nhấn Tham gia phòng để bắt nhịp cùng mọi người.
        </p>
      )}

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
          className={hasInviteCode ? 'jam-btn-primary' : 'jam-btn-secondary'}
          data-testid="jam-join-btn"
          disabled={!canJoinRoom}
        >
          Tham gia phòng
        </button>
      </div>
    </form>
  );

  const createCard = (
    <div className="jam-card jam-hero-card">
      <div className="jam-hero-icon" aria-hidden="true">
        <Radio size={20} />
      </div>
      <h3>Mở phòng nghe nhạc đồng bộ</h3>
      <p>
        Mời bạn bè cùng nghe theo nhịp của bạn, nhận đề xuất bài hát và thả cảm xúc trong thời gian thực.
      </p>
      <button
        type="button"
        className={hasInviteCode ? 'jam-btn-secondary' : 'jam-btn-primary'}
        data-testid="jam-create-btn"
        disabled={busy}
        onClick={() => void onCreateRoom(trimmedDisplayName || defaultDisplayName || 'Chủ phòng')}
      >
        <Radio size={15} aria-hidden="true" />
        <span>{busy ? 'Đang khởi tạo…' : 'Bắt đầu phòng Nghe chung'}</span>
      </button>
    </div>
  );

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
          <p>{room ? `Phòng ${room.code} • ${room.members.length}/16 người` : 'Phòng nghe nhạc đồng bộ'}</p>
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
          jamLockedForGuest ? (
            <div className="jam-lobby" data-testid="jam-auth-gate">
              <div className="jam-card jam-hero-card">
                <div className="jam-hero-icon" aria-hidden="true">
                  <Radio size={20} />
                </div>
                <h3>Đăng nhập để mở hoặc tham gia Nghe chung</h3>
                <p>
                  Phòng Nghe chung yêu cầu đăng nhập tài khoản để đồng bộ bài hát và nhận đề xuất thời gian thực.
                </p>
                <button
                  type="button"
                  className="jam-btn-primary"
                  data-testid="jam-auth-login-btn"
                  onClick={() => onRequireAuth?.()}
                >
                  <span>Đăng nhập ngay</span>
                </button>
              </div>
            </div>
          ) : (
          <div className="jam-lobby">
            <div className="jam-field-group">
              <label htmlFor="jam-display-name" className="jam-field-label">
                Tên hiển thị của bạn
              </label>
              <input
                ref={displayNameInputRef}
                id="jam-display-name"
                type="text"
                className="jam-input"
                data-testid="jam-display-name-input"
                maxLength={40}
                placeholder="Nhập tên hiển thị..."
                value={displayName}
                onChange={(e) => setDisplayName(e.currentTarget.value)}
              />
            </div>

            {hasInviteCode ? (
              <>
                {joinCard}
                {createCard}
              </>
            ) : (
              <>
                {createCard}
                {joinCard}
              </>
            )}

            {error && (
              <p className="jam-alert" role="alert">
                {error}
              </p>
            )}
          </div>
          )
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

            {/* Compact Top Room Code & Actions Bar */}
            <div className="jam-card jam-room-summary">
              <div className="jam-room-head-row">
                <button
                  type="button"
                  className="jam-code-copy-btn"
                  title="Nhấn để sao chép link mời"
                  onClick={() => void handleCopyInvite()}
                >
                  <span className="jam-code-caption">MÃ PHÒNG</span>
                  <strong className="jam-code-digits" data-testid="jam-room-code">
                    {room.code}
                  </strong>
                </button>
                <span className="jam-role-badge">
                  {isHost ? 'Chủ phòng' : `Chủ phòng: ${room.hostName}`}
                </span>
              </div>

              <div className="jam-action-row">
                <button
                  type="button"
                  className="jam-btn-primary jam-action-btn"
                  data-testid="jam-copy-invite-btn"
                  onClick={() => void handleCopyInvite()}
                >
                  {copiedInvite ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  <span>{copiedInvite ? 'Đã chép link' : 'Sao chép link mời'}</span>
                </button>

                {!isHost && (
                  <button
                    type="button"
                    className="jam-btn-ghost jam-action-btn"
                    data-testid="jam-resync-btn"
                    onClick={onResyncNow}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Đồng bộ nhịp</span>
                  </button>
                )}

                <button
                  type="button"
                  className="jam-leave-btn jam-action-btn"
                  data-testid="jam-leave-btn"
                  onClick={() => void onLeaveRoom()}
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span>{isHost ? 'Kết thúc phòng' : 'Rời phòng'}</span>
                </button>
              </div>
            </div>

            {/* Now Playing Stage Card with Adaptive Artwork Aura & Reaction Strip */}
            <div
              className="jam-card jam-stage-card"
              style={{ '--jam-rgb': stageRgb } as CSSProperties}
            >
              <div className="jam-stage-eyebrow">
                <span>Đang phát trong phòng</span>
                <span className={`jam-status-pill${room.playing && enrichedCurrentTrack ? ' is-playing' : ''}`}>
                  <span className="jam-status-dot" aria-hidden="true" />
                  <span>
                    {!enrichedCurrentTrack
                      ? 'Chưa có bài'
                      : room.playing
                        ? 'Đang phát'
                        : 'Đang tạm dừng'}
                  </span>
                </span>
              </div>

              {enrichedCurrentTrack ? (
                <div className="jam-stage-track">
                  <span className="jam-stage-art" aria-hidden="true">
                    {currentArt.url ? (
                      <img
                        src={currentArt.url}
                        alt=""
                        className={currentArt.isYt ? 'is-yt-crop' : undefined}
                      />
                    ) : (
                      <Disc3 size={22} />
                    )}
                  </span>

                  <div className="jam-track-meta">
                    <strong title={enrichedCurrentTrack.title}>{currentTitle}</strong>
                    <small title={enrichedCurrentTrack.artist}>
                      {enrichedCurrentTrack.artist}
                      {currentDurationLabel ? ` · ${currentDurationLabel}` : ''}
                    </small>
                  </div>

                  <EqualizerBars playing={room.playing} />

                  <JamTrackMoreMenu
                    track={enrichedCurrentTrack}
                    displayTitle={currentTitle}
                    isHost={isHost}
                    isNowPlaying
                    liked={isTrackFavorited(enrichedCurrentTrack, favorites)}
                    userId={userId}
                    playlists={playlists}
                    triggerTestId="jam-now-more-btn"
                    onToggleFavorite={onToggleFavorite}
                    onNavigate={onNavigate}
                    onRequireAuth={onRequireAuth}
                    onNotify={onNotify}
                  />
                </div>
              ) : (
                <p className="jam-empty-note">
                  {isHost
                    ? 'Hãy chọn hoặc tìm một bài hát để phát đồng bộ cho cả phòng.'
                    : `Đang chờ ${room.hostName} bắt đầu phát nhạc…`}
                </p>
              )}

              <div className="jam-reactions-bar" role="group" aria-label="Thả cảm xúc vào phòng">
                {REACTION_BUTTONS.map(({ kind, label, Icon }) => (
                  <button
                    key={kind}
                    type="button"
                    className="jam-reaction-btn"
                    data-testid="jam-reaction-btn"
                    data-reaction={kind}
                    aria-label={label}
                    title={label}
                    onClick={() => void onSendReaction(kind)}
                  >
                    <Icon size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>

            {/* Host Moderation Queue: Pending Track Requests */}
            {isHost && pendingRequests.length > 0 && (
              <section
                className="jam-section jam-moderation-card"
                data-testid="jam-pending-requests"
                aria-label="Đề xuất chờ duyệt"
              >
                <div className="jam-section-head">
                  <h3>Đề xuất chờ duyệt ({pendingRequests.length})</h3>
                </div>
                <div className="jam-pending-list">
                  {pendingRequests.map((req) => {
                    const enrichedReqTrack = resolveEnrichedTrack(req.track);
                    const thumb = resolveThumb(enrichedReqTrack);
                    const reqTitle = stripRedundantArtistPrefix(
                      cleanMusicTitle(enrichedReqTrack.title) || enrichedReqTrack.title,
                      enrichedReqTrack.artist,
                    );
                    return (
                      <div key={req.requestId} className="jam-track-row jam-pending-row" data-testid="jam-pending-row">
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
                          <strong>{reqTitle}</strong>
                          <small>
                            {req.displayName}{' '}
                            <span className="jam-member-tag">{req.memberTag}</span>
                          </small>
                        </div>
                        <div className="jam-mod-actions">
                          <button
                            type="button"
                            className="jam-mod-btn is-approve"
                            data-testid="jam-approve-request-btn"
                            aria-label={`Duyệt bài ${req.track.title}`}
                            title="Duyệt"
                            onClick={() => void onModerateRequest?.(req.requestId, 'approve')}
                          >
                            <Check size={14} aria-hidden="true" />
                            <span>Duyệt</span>
                          </button>
                          <button
                            type="button"
                            className="jam-mod-btn is-reject"
                            data-testid="jam-reject-request-btn"
                            aria-label={`Bỏ qua bài ${req.track.title}`}
                            title="Bỏ qua"
                            onClick={() => void onModerateRequest?.(req.requestId, 'reject')}
                          >
                            <X size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Upcoming Room Queue (right below Now Playing Stage!) */}
            <section className="jam-section" aria-label="Sắp phát trong phòng">
              <div className="jam-section-head">
                <h3>Sắp phát ({room.upcoming.length})</h3>
              </div>
              {enrichedUpcoming.length > 0 ? (
                <div className="jam-upcoming-list">
                  {enrichedUpcoming.map((item, idx) => {
                    const thumb = resolveThumb(item);
                    const itemTitle = stripRedundantArtistPrefix(
                      cleanMusicTitle(item.title) || item.title,
                      item.artist,
                    );
                    const durLabel = formatJamDuration(item.duration_ms);
                    return (
                      <div key={`${item.id}-${idx}`} className="jam-track-row jam-upcoming-row" data-testid="jam-upcoming-row">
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
                          <strong title={item.title}>{itemTitle}</strong>
                          <small title={item.artist}>
                            {item.artist}
                            {item.jam_added_by ? ` • ${item.jam_added_by}` : ''}
                          </small>
                        </div>
                        {durLabel && <span className="jam-track-dur">{durLabel}</span>}
                        <JamTrackMoreMenu
                          track={item}
                          displayTitle={itemTitle}
                          isHost={isHost}
                          upcomingIndex={idx}
                          liked={isTrackFavorited(item, favorites)}
                          userId={userId}
                          playlists={playlists}
                          triggerTestId="jam-upcoming-more-btn"
                          onPlayNow={isHost && onPlayUpcomingAt ? () => onPlayUpcomingAt(idx, item) : undefined}
                          onMoveNext={isHost && onMoveUpcomingToNext ? () => onMoveUpcomingToNext(idx, item) : undefined}
                          onRemoveFromQueue={isHost && onRemoveUpcomingAt ? () => onRemoveUpcomingAt(idx, item) : undefined}
                          onToggleFavorite={onToggleFavorite}
                          onNavigate={onNavigate}
                          onRequireAuth={onRequireAuth}
                          onNotify={onNotify}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="jam-empty-note">
                  {isHost
                    ? 'Chưa có bài sắp phát. Tìm bài hát ở dưới để thêm vào phòng.'
                    : 'Chưa có bài sắp phát. Bạn có thể đề xuất bài hát cho chủ phòng ở dưới.'}
                </p>
              )}
            </section>

            {/* Track Suggestion / Add Area */}
            <section
              className="jam-section"
              aria-label={isHost ? 'Thêm bài vào phòng' : 'Đề xuất bài cho chủ phòng'}
            >
              <div className="jam-section-head">
                <h3>{isHost ? 'Thêm bài vào phòng' : 'Đề xuất bài cho chủ phòng'}</h3>
                {searchingOnline ? (
                  <span className="jam-subtle-tag">Đang tìm…</span>
                ) : !isHost && cooldownRemainingSec > 0 ? (
                  <span className="jam-cooldown-tag" data-testid="jam-cooldown-tag">
                    <Clock size={12} aria-hidden="true" />
                    <span>Đợi {cooldownRemainingSec}s</span>
                  </span>
                ) : null}
              </div>

              <div className="jam-search-box">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  className="jam-search-input"
                  data-testid="jam-song-search"
                  placeholder={isHost ? 'Tìm bài hát để thêm vào phòng...' : 'Tìm bài hát để đề xuất cho chủ phòng...'}
                  aria-label={isHost ? 'Tìm bài hát thêm vào phòng' : 'Tìm bài hát đề xuất cho chủ phòng'}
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
                      const enrichedMatch = resolveEnrichedTrack(track);
                      const thumb = resolveThumb(enrichedMatch);
                      const disabledForListener = !isHost && (cooldownRemainingSec > 0 || myPendingRequests.length >= 2);
                      return (
                        <div key={enrichedMatch.id} className="jam-track-row">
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
                            <strong>{cleanMusicTitle(enrichedMatch.title) || enrichedMatch.title}</strong>
                            <small>{enrichedMatch.artist}</small>
                          </div>
                          <button
                            type="button"
                            className="jam-contribute-btn"
                            data-testid="jam-contribute-btn"
                            disabled={disabledForListener}
                            aria-label={`${isHost ? 'Thêm bài' : 'Đề xuất bài'} ${enrichedMatch.title}`}
                            onClick={() => {
                              void onContributeTrack(enrichedMatch);
                              setSongQuery('');
                            }}
                          >
                            <Plus size={14} aria-hidden="true" />
                            <span>{isHost ? 'Thêm' : 'Đề xuất'}</span>
                          </button>
                        </div>
                      );
                    })
                  ) : !searchingOnline ? (
                    <p className="jam-empty-note">Không tìm thấy bài hát phù hợp.</p>
                  ) : null}
                </div>
              )}

              {/* Listener's own pending requests */}
              {!isHost && myPendingRequests.length > 0 && (
                <div className="jam-my-pending" data-testid="jam-my-pending">
                  <div className="jam-my-pending-head">
                    <span>Chờ chủ phòng duyệt ({myPendingRequests.length}/2)</span>
                    <small>tối đa 2 bài</small>
                  </div>
                  <div className="jam-pending-list">
                    {myPendingRequests.map((req) => {
                      const enrichedReq = resolveEnrichedTrack(req.track);
                      const thumb = resolveThumb(enrichedReq);
                      return (
                        <div key={req.requestId} className="jam-track-row is-compact">
                          <span className="jam-track-thumb" aria-hidden="true">
                            {thumb.url ? (
                              <img
                                src={thumb.url}
                                alt=""
                                loading="lazy"
                                className={thumb.isYt ? 'is-yt-crop' : undefined}
                              />
                            ) : (
                              <Disc3 size={15} />
                            )}
                          </span>
                          <div className="jam-track-meta">
                            <strong>{cleanMusicTitle(enrichedReq.title) || enrichedReq.title}</strong>
                            <small>{enrichedReq.artist}</small>
                          </div>
                          <span className="jam-pending-pill">Đang chờ</span>
                          {onWithdrawRequest && (
                            <button
                              type="button"
                              className="jam-withdraw-btn"
                              data-testid="jam-withdraw-request-btn"
                              aria-label={`Thu hồi đề xuất ${enrichedReq.title}`}
                              title="Thu hồi"
                              onClick={() => void onWithdrawRequest(req.requestId)}
                            >
                              <X size={12} aria-hidden="true" />
                              <span>Thu hồi</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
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
                  const canKick = isHost && !member.isHost && !isSelf && Boolean(onKickMember);
                  const hue = Number.isFinite(member.avatarHue) ? member.avatarHue : 210;
                  return (
                    <li key={member.id} className="jam-member-row" data-testid="jam-member-row">
                      <span
                        className="jam-member-avatar"
                        aria-hidden="true"
                        style={{
                          background: `hsl(${hue} 44% 26%)`,
                          borderColor: `hsl(${hue} 52% 46% / 0.42)`,
                        }}
                      >
                        {(member.displayName.trim().charAt(0) || 'U').toUpperCase()}
                      </span>
                      <div className="jam-member-info">
                        <div className="jam-member-name-row">
                          <strong>
                            {member.displayName}
                            {isSelf ? ' (Bạn)' : ''}
                          </strong>
                          {member.memberTag && (
                            <span className="jam-member-tag">{member.memberTag}</span>
                          )}
                        </div>
                        <small className="jam-member-presence">
                          <span
                            className="jam-presence-dot"
                            data-online={member.connected ? 'true' : 'false'}
                            aria-hidden="true"
                          />
                          <span>
                            {member.isHost
                              ? 'Chủ phòng'
                              : member.connected
                                ? 'Đang nghe cùng'
                                : 'Đang kết nối lại'}
                          </span>
                        </small>
                      </div>
                      {canKick ? (
                        <button
                          type="button"
                          className="jam-kick-btn"
                          data-testid="jam-kick-btn"
                          aria-label={`Mời ${member.displayName} rời phòng`}
                          title="Mời rời phòng"
                          onClick={() => void onKickMember?.(member.id, member.displayName)}
                        >
                          <UserX size={14} aria-hidden="true" />
                        </button>
                      ) : (
                        <EqualizerBars playing={Boolean(member.connected && room.track && room.playing)} />
                      )}
                    </li>
                  );
                })}
              </ul>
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
