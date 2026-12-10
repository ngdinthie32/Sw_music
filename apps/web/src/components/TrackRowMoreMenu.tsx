import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Disc3,
  Heart,
  ListMusic,
  ListPlus,
  MoreHorizontal,
  Plus,
  Share2,
  User,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { CURATED_ALBUMS, type AlbumDetailData } from '../data/curatedAlbums';
import { normalizeMusicQuery } from '../data/openCatalog';
import {
  buildArtistProfilePath,
  getPrimaryArtistHref,
  isGenericArtistLabel,
} from '../player/artistDirectory';
import {
  addTrackToPersonalPlaylist,
  createInstantPersonalPlaylist,
  isTrackInPersonalPlaylist,
  isTrackSupportedInPersonalPlaylist,
  readPersonalPlaylists,
  type UserPlaylist,
} from '../player/personalPlaylists';
import { buildTrackShareUrl, isShareableTrack } from '../player/shareLinks';
import { cleanMusicTitle } from '../player/trackSources';
import './trackRowMoreMenu.css';

export interface TrackRowMoreMenuProps {
  track: Track;
  displayTitle: string;
  liked: boolean;
  userId?: string | null;
  playlists?: UserPlaylist[];
  onToggleFavorite: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onNavigate: (href: string) => void;
  onRequireAuth?: () => void;
  onOpenShareStudio?: (track: Track) => void;
  onNotify?: (message: string) => void;
}

export function matchCuratedAlbumForTrack(track: Track): AlbumDetailData | null {
  const rawYt = track.youtube_id
    || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''));
  const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';

  if (normYt) {
    const byYt = CURATED_ALBUMS.find((album) =>
      album.tracks.some(
        (t) => t.provider_track_id && resolveOfficialYouTubeId(t.provider_track_id) === normYt,
      ),
    );
    if (byYt) return byYt;
  }

  const rawNativeId = track.id.startsWith('jamendo:') ? track.id.slice('jamendo:'.length) : track.id;
  if (rawNativeId) {
    const byProviderId = CURATED_ALBUMS.find((album) =>
      album.tracks.some((t) => t.provider_track_id === rawNativeId || t.recording_id === track.id),
    );
    if (byProviderId) return byProviderId;
  }

  if (track.album) {
    const normAlbum = normalizeMusicQuery(track.album);
    if (normAlbum && normAlbum !== 'youtube' && normAlbum !== 'youtube music') {
      const byTitle = CURATED_ALBUMS.find(
        (album) => normalizeMusicQuery(album.release_title) === normAlbum,
      );
      if (byTitle) return byTitle;
    }
  }

  return null;
}

export function resolveSingleArtistDestination(artist?: string | null): string | null {
  const trimmed = artist?.trim();
  if (!trimmed || isGenericArtistLabel(trimmed)) return null;
  return getPrimaryArtistHref(trimmed)
    ?? buildArtistProfilePath(trimmed)
    ?? `/search?q=${encodeURIComponent(trimmed)}`;
}

export function TrackRowMoreMenu({
  track,
  displayTitle,
  liked,
  userId,
  playlists,
  onToggleFavorite,
  onAddToQueue,
  onNavigate,
  onRequireAuth,
  onOpenShareStudio,
  onNotify,
}: TrackRowMoreMenuProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'root' | 'playlists'>('root');
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 12, top: 12 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const isLocalOnly = track.id.startsWith('local:')
    || ('localFile' in track && Boolean((track as { localFile?: unknown }).localFile));
  const canAddPlaylist = !isLocalOnly && isTrackSupportedInPersonalPlaylist(track);
  const canShare = !isLocalOnly && isShareableTrack(track);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setStep('root');
  }, []);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const popEl = popoverRef.current;
    const menuW = popEl?.offsetWidth || 244;
    const menuH = popEl?.offsetHeight || (step === 'playlists' ? 250 : 248);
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
  }, [open, step, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      closeMenu();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (step === 'playlists') {
        setStep('root');
      } else {
        closeMenu();
        triggerRef.current?.focus();
      }
    };

    const onScroll = (event: Event) => {
      if (popoverRef.current && event.target instanceof Node && popoverRef.current.contains(event.target)) {
        return;
      }
      closeMenu();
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

  const effectivePlaylists = useMemo(() => {
    if (!open || step !== 'playlists') return playlists ?? [];
    if (playlists && playlists.length > 0) return playlists;
    return readPersonalPlaylists(userId);
  }, [open, playlists, step, userId]);

  const matchedAlbum = useMemo(
    () => (open ? matchCuratedAlbumForTrack(track) : null),
    [open, track],
  );
  const artistHref = useMemo(
    () => (open ? resolveSingleArtistDestination(track.artist) : null),
    [open, track.artist],
  );

  const handleOpenPlaylistsStep = () => {
    if (!userId) {
      closeMenu();
      onNotify?.('Vui lòng đăng nhập để thêm bài hát vào danh sách phát.');
      if (onRequireAuth) {
        onRequireAuth();
      } else {
        onNavigate('/login');
      }
      return;
    }
    setStep('playlists');
  };

  const handleCreatePlaylistWithTrack = () => {
    if (!userId) {
      handleOpenPlaylistsStep();
      return;
    }
    const created = createInstantPersonalPlaylist(userId, track);
    closeMenu();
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
    closeMenu();
    if (res.status === 'added') {
      const cleanName = cleanMusicTitle(track.title) || displayTitle || track.title;
      onNotify?.(`Đã thêm “${cleanName}” vào “${playlist.name}”.`);
    } else if (res.status === 'duplicate') {
      onNotify?.(`Bài hát đã có trong “${playlist.name}”.`);
    } else {
      onNotify?.('Không thể thêm bài hát vào danh sách phát.');
    }
  };

  const handleShare = async () => {
    closeMenu();
    if (onOpenShareStudio) {
      onOpenShareStudio(track);
      return;
    }
    const url = buildTrackShareUrl(track, 0);
    if (!url) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
    } catch {
      // Clipboard may be restricted on non-HTTPS origins
    }
    onNotify?.('Đã sao chép liên kết bài hát');
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`track-action-btn trm-trigger${open ? ' active' : ''}`}
        aria-label={`Tùy chọn cho ${displayTitle}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Tùy chọn khác"
        onClick={(event) => {
          event.stopPropagation();
          if (open) {
            closeMenu();
          } else {
            setStep('root');
            setOpen(true);
          }
        }}
      >
        <MoreHorizontal size={17} aria-hidden="true" />
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          className="trm-popover"
          role="menu"
          aria-label={`Menu bài hát ${displayTitle}`}
          style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          {step === 'root' ? (
            <>
              {canAddPlaylist && (
                <button
                  type="button"
                  role="menuitem"
                  className="trm-item"
                  onClick={handleOpenPlaylistsStep}
                >
                  <Plus size={16} aria-hidden="true" />
                  <span className="trm-item-label">Thêm vào danh sách phát</span>
                  <ChevronRight size={15} className="trm-item-trail" aria-hidden="true" />
                </button>
              )}

              {!isLocalOnly && (
                <button
                  type="button"
                  role="menuitem"
                  className="trm-item"
                  onClick={() => {
                    closeMenu();
                    onToggleFavorite(track);
                  }}
                >
                  <Heart
                    size={16}
                    fill={liked ? '#22d3ee' : 'none'}
                    color={liked ? '#22d3ee' : 'currentColor'}
                    aria-hidden="true"
                  />
                  <span className="trm-item-label">
                    {liked ? 'Xóa khỏi Bài hát yêu thích' : 'Thêm vào Bài hát yêu thích'}
                  </span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                className="trm-item"
                onClick={() => {
                  closeMenu();
                  onAddToQueue(track);
                }}
              >
                <ListPlus size={16} aria-hidden="true" />
                <span className="trm-item-label">Thêm vào hàng đợi</span>
              </button>

              {(artistHref || matchedAlbum || canShare) && <hr className="trm-sep" />}

              {artistHref && (
                <button
                  type="button"
                  role="menuitem"
                  className="trm-item"
                  onClick={() => {
                    closeMenu();
                    onNavigate(artistHref);
                  }}
                >
                  <User size={16} aria-hidden="true" />
                  <span className="trm-item-label">Đi tới nghệ sĩ</span>
                </button>
              )}

              {matchedAlbum && (
                <button
                  type="button"
                  role="menuitem"
                  className="trm-item"
                  onClick={() => {
                    closeMenu();
                    onNavigate(`/album/${matchedAlbum.release_id}`);
                  }}
                >
                  <Disc3 size={16} aria-hidden="true" />
                  <span className="trm-item-label">Đi tới album</span>
                </button>
              )}

              {canShare && (
                <button
                  type="button"
                  role="menuitem"
                  className="trm-item"
                  onClick={() => void handleShare()}
                >
                  <Share2 size={16} aria-hidden="true" />
                  <span className="trm-item-label">Chia sẻ bài hát</span>
                </button>
              )}
            </>
          ) : (
            <>
              <div className="trm-subhead">
                <button
                  type="button"
                  className="trm-back-btn"
                  onClick={() => setStep('root')}
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Chọn danh sách phát</span>
                </button>
              </div>

              <button
                type="button"
                role="menuitem"
                className="trm-item is-create"
                onClick={handleCreatePlaylistWithTrack}
              >
                <Plus size={16} aria-hidden="true" />
                <span className="trm-item-label">+ Tạo danh sách phát mới</span>
              </button>

              <div className="trm-pl-list">
                {effectivePlaylists.length > 0 ? (
                  effectivePlaylists.map((pl) => {
                    const alreadyIn = isTrackInPersonalPlaylist(pl, track);
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        role="menuitem"
                        className={`trm-item${alreadyIn ? ' is-accent' : ''}`}
                        onClick={() => handleSelectPlaylist(pl)}
                      >
                        <ListMusic size={15} aria-hidden="true" />
                        <span className="trm-item-label">{pl.name}</span>
                        {alreadyIn && <Check size={14} className="trm-item-trail" aria-hidden="true" />}
                      </button>
                    );
                  })
                ) : (
                  <p className="trm-empty">Chưa có danh sách phát nào.</p>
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
