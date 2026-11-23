import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Disc3, Play, X } from 'lucide-react';
import type { PlaybackContext, Track } from '@swmusic/contracts';
import { cleanMusicTitle } from '../player/trackSources';

export type QueueEntry = { id: string; track: Track; context?: PlaybackContext; manual?: boolean };

function TrackThumb({ track, playable = false }: { track: Track; playable?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="sp-thumb" aria-hidden="true">
      {track.artwork_url && !failed ? (
        <img src={track.artwork_url} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : <Disc3 size={20} className="sp-thumb-fallback" />}
      {playable && <span className="sp-thumb-hover"><Play size={16} fill="currentColor" /></span>}
    </span>
  );
}

function TrackInfo({ track, active = false }: { track: Track; active?: boolean }) {
  const displayTitle = cleanMusicTitle(track.title);
  return (
    <span className="sp-info">
      <span className={`sp-title${active ? ' is-accent' : ''}`} title={track.title}>{displayTitle}</span>
      <span className="sp-artist" title={track.artist}>{track.artist}</span>
    </span>
  );
}

export function QueuePanel({ current, upcoming, playing, continuous, onToggleContinuous, onClose, onPlay, onRemove, onMove, onClear,
  onPlayRecent, recentPlayed = [] }: {
    current: Track | null;
    upcoming: QueueEntry[];
    playing: boolean;
    continuous: boolean;
    onToggleContinuous: () => void;
    onClose: () => void;
    onPlay: (id: string) => void;
    onRemove: (id: string) => void;
    onMove?: (id: string, direction: -1 | 1) => void;
    onClear: () => void;
    onPlayRecent: (track: Track) => void;
    recentPlayed?: Track[];
    onResolvePlay?: (queryOrUrl: string) => Promise<{ ok: boolean; title?: string; error?: string }>;
    onResolveQueue?: (queryOrUrl: string) => Promise<{ ok: boolean; title?: string; error?: string }>;
  }) {
  const media = '(min-width: 900px)';
  const [isDocked, setDocked] = useState(() => window.matchMedia(media).matches);
  const [activeTab, setActiveTab] = useState<'queue' | 'recent'>('queue');
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const query = window.matchMedia(media);
    const opener = document.activeElement;
    const onChange = () => setDocked(query.matches);
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const sheet = dialog.current;
    if (sheet && !sheet.open) sheet.showModal();
    close.current?.focus({ preventScroll: true });
    return () => {
      if (sheet?.open) sheet.close();
    };
  }, [isDocked]);

  const content = (
    <div className="sp-queue-root">
      <nav className="sp-queue-nav" aria-label="Chế độ xem hàng đợi">
        <div className="sp-queue-tabs">
          <button type="button" className={`sp-queue-tab${activeTab === 'queue' ? ' active' : ''}`}
            aria-pressed={activeTab === 'queue'} onClick={() => setActiveTab('queue')}>
            Hàng đợi
            {activeTab === 'queue' && <span className="sp-tab-indicator" />}
          </button>
          <button type="button" className={`sp-queue-tab${activeTab === 'recent' ? ' active' : ''}`}
            aria-pressed={activeTab === 'recent'} onClick={() => setActiveTab('recent')}>
            Đã phát gần đây
            {activeTab === 'recent' && <span className="sp-tab-indicator" />}
          </button>
        </div>
        <button ref={close} type="button" className="sp-queue-close-btn" aria-label="Đóng hàng đợi" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </nav>
      <div className="sp-queue-scroll">
        {activeTab === 'queue' ? (
          <>
            <section className="sp-section" aria-labelledby="sp-now-heading">
              <h3 id="sp-now-heading" className="sp-section-heading">Đang phát</h3>
              {current ? (
                <div className="sp-row is-now-playing">
                  <TrackThumb key={current.id} track={current} />
                  <TrackInfo track={current} active />
                  {playing && <span className="sp-playing-waves" aria-hidden="true"><span /><span /><span /></span>}
                </div>
              ) : <p className="sp-disclaimer">Chưa chọn bài.</p>}
            </section>
            <section className="sp-section" aria-labelledby="sp-next-heading">
              <div className="sp-continuous-row">
                <div className="sp-continuous-info">
                  <span className="sp-continuous-title">Phát liên tục</span>
                  <span className="sp-continuous-desc">Tự động phát bài liên quan khi hết danh sách</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={continuous}
                  className={`sp-switch-toggle ${continuous ? 'active' : ''}`}
                  onClick={onToggleContinuous}
                  aria-label="Bật hoặc tắt phát liên tục"
                >
                  <span className="sp-switch-thumb" />
                </button>
              </div>
              <div className="sp-section-header-flex">
                <h3 id="sp-next-heading" className="sp-section-heading">Phát tiếp theo</h3>
                {upcoming.length > 0 && <button type="button" className="sp-clear-text-btn"
                  onClick={() => { onClear(); close.current?.focus({ preventScroll: true }); }}>Xóa hàng đợi</button>}
              </div>
              {upcoming.length ? (
                <div className="sp-list">
                  {upcoming.map(({ id, track, context, manual }, index) => {
                    const isPlayNext = context?.context_id === 'play_next' || manual;
                    return (
                      <div className="sp-row" key={id}>
                        <button type="button" className="sp-row-play" aria-label={`Phát ${track.title}`} onClick={() => onPlay(id)}>
                          <TrackThumb track={track} playable />
                          <span className="sp-info">
                            <span className="sp-title" title={track.title}>{cleanMusicTitle(track.title)}</span>
                            <span className="sp-meta-row" style={{display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px'}}>
                              <span className="sp-artist" title={track.artist}>{track.artist}</span>
                              {isPlayNext && (
                                <span className="sp-badge-next" style={{fontSize: '9px', padding: '1px 5px', borderRadius: '4px', background: 'rgba(31, 215, 242, 0.18)', color: 'var(--accent, #1fd7f2)', fontWeight: 700}}>Phát tiếp</span>
                              )}
                            </span>
                          </span>
                        </button>
                        <div className="sp-actions">
                          {onMove && <>
                            <button type="button" className="sp-action-btn" disabled={index === 0}
                              aria-label={`Đưa ${track.title} lên`} onClick={() => onMove(id, -1)}><ChevronUp size={16} /></button>
                            <button type="button" className="sp-action-btn" disabled={index === upcoming.length - 1}
                              aria-label={`Đưa ${track.title} xuống`} onClick={() => onMove(id, 1)}><ChevronDown size={16} /></button>
                          </>}
                          <button type="button" className="sp-action-btn is-danger"
                            aria-label={`Bỏ ${track.title} khỏi hàng đợi`} onClick={() => { onRemove(id); close.current?.focus({ preventScroll: true }); }}>
                            <X size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : <p className="sp-disclaimer">Các bài thêm vào hàng đợi sẽ xuất hiện ở đây.</p>}
            </section>
          </>
        ) : (
          <section className="sp-section" aria-labelledby="sp-recent-heading">
            <h3 id="sp-recent-heading" className="sp-section-heading">Đã phát gần đây</h3>
            {recentPlayed.length ? (
              <div className="sp-list">
                {recentPlayed.map((track) => (
                  <div className="sp-row" key={track.id}>
                    <button type="button" className="sp-row-play" aria-label={`Phát lại ${track.title}`} onClick={() => onPlayRecent(track)}>
                      <TrackThumb track={track} playable />
                      <TrackInfo track={track} />
                    </button>
                  </div>
                ))}
              </div>
            ) : <p className="sp-disclaimer">Chưa có bài nghe gần đây.</p>}
          </section>
        )}
      </div>
    </div>
  );

  return isDocked ? (
    <aside className="queue-panel queue-docked" id="playback-queue" aria-label="Hàng đợi"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}>
      {content}
    </aside>
  ) : (
    <dialog ref={dialog} className="queue-panel queue-sheet" id="playback-queue" aria-label="Hàng đợi"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      {content}
    </dialog>
  );
}
