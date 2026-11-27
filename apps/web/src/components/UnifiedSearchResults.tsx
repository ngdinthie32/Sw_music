import type { KeyboardEvent, RefObject } from 'react';
import { Clock3, Disc3, Music, Plus, User, X } from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import {
  formatUnifiedItemSubtitle,
  type CommandPaletteItem,
  type RichRecentSearch,
} from './useUnifiedSearch';
import { SearchHistory } from './SearchBrowse';

export function SearchShortcutHints({ mode = 'palette' }: { mode?: 'palette' | 'topbar' }) {
  if (mode === 'topbar') {
    return (
      <div className="cp-hints is-topbar" aria-hidden="true">
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> Điều hướng
        </span>
        <span>
          <kbd>Enter</kbd> Tìm kiếm
        </span>
      </div>
    );
  }
  return (
    <div className="cp-hints" aria-hidden="true">
      <span>
        <kbd>↑</kbd> <kbd>↓</kbd> Điều hướng
      </span>
      <span>
        <kbd>Enter</kbd> Mở
      </span>
      <span>
        <kbd>Shift</kbd> + <kbd>Enter</kbd> Phát ngay
      </span>
    </div>
  );
}

export function handleSearchNavigationKeyDown(
  event: KeyboardEvent<HTMLInputElement>,
  options: {
    searchTerm: string;
    results: CommandPaletteItem[];
    recentSearches: string[];
    activeIndex: number;
    setActiveIndex: (updater: (prev: number) => number) => void;
    onSelectRecent: (term: string, index: number) => void;
    onActivateItem: (item: CommandPaletteItem, shiftKey: boolean) => void;
    onSubmitQuery?: (term: string) => void;
    onEscape?: () => void;
  }
) {
  const {
    searchTerm,
    results,
    recentSearches,
    activeIndex,
    setActiveIndex,
    onSelectRecent,
    onActivateItem,
    onSubmitQuery,
    onEscape,
  } = options;
  const navigableCount = searchTerm ? results.length : recentSearches.length;

  if (event.key === 'Escape' && onEscape) {
    event.preventDefault();
    event.stopPropagation();
    onEscape();
    return;
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (navigableCount > 0) {
      setActiveIndex((prev) => (prev < 0 ? 0 : (prev + 1) % navigableCount));
    }
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (navigableCount > 0) {
      setActiveIndex((prev) => (prev <= 0 ? navigableCount - 1 : prev - 1));
    }
    return;
  }
  if (event.key === 'Enter') {
    if (!searchTerm && recentSearches.length > 0 && activeIndex >= 0 && activeIndex < recentSearches.length) {
      event.preventDefault();
      onSelectRecent(recentSearches[activeIndex], activeIndex);
      return;
    }
    if (results.length > 0 && activeIndex >= 0 && activeIndex < results.length) {
      event.preventDefault();
      onActivateItem(results[activeIndex], event.shiftKey);
      return;
    }
    if (searchTerm && onSubmitQuery) {
      event.preventDefault();
      onSubmitQuery(searchTerm);
    }
  }
}

export interface UnifiedSearchResultsBodyProps {
  variant?: 'palette' | 'topbar';
  searchTerm: string;
  results: CommandPaletteItem[];
  isSearchingOnline: boolean;
  recentSearches: string[];
  richRecent?: RichRecentSearch[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  listRef: RefObject<HTMLDivElement | null>;
  onSelectRecent: (term: string) => void;
  onSelectRichRecent?: (entry: RichRecentSearch) => void;
  onRemoveRecent?: (term: string) => void;
  onClearRecentAll?: () => void;
  onActivateItem: (item: CommandPaletteItem, playImmediately: boolean) => void;
  onAddToQueue: (track: Track) => void;
  onViewAllResults?: (term: string) => void;
}

/** Shared flat search results list, recent history, and shimmer states. */
export function UnifiedSearchResultsBody({
  variant = 'palette',
  searchTerm,
  results,
  isSearchingOnline,
  recentSearches,
  richRecent = [],
  activeIndex,
  onActiveIndexChange,
  listRef,
  onSelectRecent,
  onSelectRichRecent,
  onRemoveRecent,
  onClearRecentAll,
  onActivateItem,
  onAddToQueue,
  onViewAllResults,
}: UnifiedSearchResultsBodyProps) {
  const isTopbar = variant === 'topbar';

  return (
    <div className="cmd-palette-body" ref={listRef}>
      {!searchTerm ? (
        <div>
          {isTopbar ? (
            <>
              <div className="cp-sec-row">
                <div className="cp-sec">Tìm kiếm gần đây</div>
                {richRecent.length > 0 && onClearRecentAll && (
                  <button type="button" className="cp-clear-all" onClick={onClearRecentAll}>
                    Xóa tất cả
                  </button>
                )}
              </div>
              {richRecent.length > 0 ? (
                <div className="cp-list" role="listbox" aria-label="Tìm kiếm gần đây">
                  {richRecent.map((entry, index) => {
                    const isActive = index === activeIndex;
                    return (
                      <div
                        key={entry.key}
                        role="option"
                        aria-selected={isActive}
                        data-palette-index={index}
                        className={`cmd-palette-row is-recent${isActive ? ' is-active' : ''}`}
                        onMouseEnter={() => onActiveIndexChange(index)}
                      >
                        <button
                          type="button"
                          className="cp-row-btn"
                          onClick={() => (onSelectRichRecent ? onSelectRichRecent(entry) : onSelectRecent(entry.query))}
                        >
                          <span className={`cp-thumb${entry.kind === 'artist' ? ' is-artist' : ''}`} aria-hidden="true">
                            {entry.artwork ? (
                              <img
                                src={entry.artwork}
                                alt=""
                                loading="lazy"
                                className={entry.isYouTubeThumb ? 'is-yt' : undefined}
                                onError={(e) => {
                                  e.currentTarget.hidden = true;
                                }}
                              />
                            ) : entry.kind === 'artist' ? (
                              <User size={18} />
                            ) : entry.kind === 'album' ? (
                              <Disc3 size={18} />
                            ) : entry.kind === 'query' ? (
                              <Clock3 size={17} />
                            ) : (
                              <Music size={18} />
                            )}
                          </span>
                          <span className="cp-meta">
                            <strong className="cmd-palette-title">{entry.title}</strong>
                            <span className="cp-sub">{entry.subtitle}</span>
                          </span>
                        </button>
                        {onRemoveRecent && (
                          <button
                            type="button"
                            className="cp-remove"
                            aria-label={`Xóa ${entry.title} khỏi tìm kiếm gần đây`}
                            title="Xóa"
                            onClick={(event) => {
                              event.stopPropagation();
                              onRemoveRecent(entry.key);
                            }}
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="cmd-palette-empty">Nhập tên bài hát, nghệ sĩ, album hoặc dán liên kết YouTube.</p>
              )}
            </>
          ) : (
            <>
              <div className="cp-sec">Tìm kiếm gần đây</div>
              {recentSearches.length > 0 ? (
                <SearchHistory
                  recent={recentSearches}
                  onSearch={onSelectRecent}
                  onRemoveRecent={onRemoveRecent}
                />
              ) : (
                <p className="cmd-palette-empty">Nhập tên bài hát, nghệ sĩ, album hoặc dán liên kết YouTube.</p>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          {isSearchingOnline && results.length === 0 && (
            <div className="cp-list" role="status" aria-busy="true" aria-label="Đang tìm kiếm nhạc trực tuyến">
              {[0, 1, 2, 3].map((slot) => (
                <div key={slot} className="cmd-palette-skeleton-row" aria-hidden="true">
                  <span className="cp-sk-thumb sw-skeleton" />
                  <span className="cp-sk-lines">
                    <span className="cp-sk-line sw-skeleton" />
                    <span className="cp-sk-line is-short sw-skeleton" />
                  </span>
                </div>
              ))}
            </div>
          )}

          {!isSearchingOnline && results.length === 0 && (
            <p className="cmd-palette-empty">Chưa tìm thấy kết quả phù hợp cho “{searchTerm}”.</p>
          )}

          {results.length > 0 && (
            <div className="cp-list" role="listbox" aria-label="Kết quả tìm kiếm">
              {results.map((item, index) => {
                const isActive = index === activeIndex;
                return (
                  <div
                    key={item.key}
                    role="option"
                    aria-selected={isActive}
                    data-palette-index={index}
                    className={`cmd-palette-row${isActive ? ' is-active' : ''}`}
                    onMouseEnter={() => onActiveIndexChange(index)}
                  >
                    <button
                      type="button"
                      className="cp-row-btn"
                      onClick={() => onActivateItem(item, false)}
                    >
                      <span className={`cp-thumb${item.kind === 'artist' ? ' is-artist' : ''}`} aria-hidden="true">
                        {item.artwork ? (
                          <img
                            src={item.artwork}
                            alt=""
                            loading="lazy"
                            className={item.isYouTubeThumb ? 'is-yt' : undefined}
                            onError={(e) => {
                              e.currentTarget.hidden = true;
                            }}
                          />
                        ) : item.kind === 'artist' ? (
                          <User size={18} />
                        ) : item.kind === 'album' ? (
                          <Disc3 size={18} />
                        ) : (
                          <Music size={18} />
                        )}
                      </span>
                      <span className="cp-meta">
                        <strong className="cmd-palette-title">{item.title}</strong>
                        <span className="cp-sub">{isTopbar ? formatUnifiedItemSubtitle(item) : item.subtitle}</span>
                      </span>
                    </button>
                    <span className="cp-end">
                      {'queueTrack' in item && item.queueTrack && (() => {
                        const queued = item.queueTrack;
                        return (
                          <button
                            type="button"
                            className="cp-add"
                            aria-label={`Thêm ${item.title} vào hàng đợi`}
                            title="Thêm vào hàng đợi"
                            onClick={(event) => {
                              event.stopPropagation();
                              onAddToQueue(queued);
                            }}
                          >
                            <Plus size={15} aria-hidden="true" />
                          </button>
                        );
                      })()}
                      {!isTopbar && <span className="cp-badge">{item.badge}</span>}
                    </span>
                  </div>
                );
              })}

              {isSearchingOnline && (
                <div className="cp-list" role="status" aria-busy="true" aria-label="Đang tìm thêm kết quả trực tuyến">
                  {[0, 1].map((slot) => (
                    <div key={slot} className="cmd-palette-skeleton-row" aria-hidden="true">
                      <span className="cp-sk-thumb sw-skeleton" />
                      <span className="cp-sk-lines">
                        <span className="cp-sk-line sw-skeleton" />
                        <span className="cp-sk-line is-short sw-skeleton" />
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {isTopbar && onViewAllResults && (
                <button
                  type="button"
                  className="cp-footer-link"
                  onClick={() => onViewAllResults(searchTerm)}
                >
                  Xem tất cả kết quả cho “{searchTerm}”
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
