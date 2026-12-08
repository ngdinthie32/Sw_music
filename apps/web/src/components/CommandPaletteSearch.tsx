import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { PlaybackContext, Track } from '@swmusic/contracts';
import type { AlbumDetailData } from './AlbumDetailView';
import type { YouTubeSelection } from '../player/trackSources';
import {
  activateUnifiedSearchItem,
  useUnifiedSearch,
  type CommandPaletteItem,
} from './useUnifiedSearch';
import {
  SearchShortcutHints,
  UnifiedSearchResultsBody,
  handleSearchNavigationKeyDown,
} from './UnifiedSearchResults';

export type { CommandPaletteItem };

export interface CommandPaletteSearchProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuery?: string;
  recentSearches?: string[];
  onRemoveRecent?: (term: string) => void;
  albums: AlbumDetailData[];
  curatedTracks: Track[];
  libraryTracks: Track[];
  onlineTracks?: Track[];
  onlineAlbums?: import('./useUnifiedSearch').OnlineAlbumResult[];
  isSearchingOnline?: boolean;
  onPlayTrack: (track: Track, context: PlaybackContext, queue?: Track[]) => void;
  onPlayYouTube: (selection: YouTubeSelection) => void;
  onPlayAlbum?: (album: AlbumDetailData, tracks: Track[]) => void;
  onAddToQueue: (track: Track) => void;
  onOpenAlbum: (albumId: string) => void;
  onOpenArtist?: (artistName: string) => void;
}

const prefersInstantPaletteClose = () =>
  import.meta.env.MODE === 'test'
  || (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  || (typeof navigator !== 'undefined' && /jsdom|happy-dom/i.test(navigator.userAgent ?? ''));

export function CommandPaletteSearch({ isOpen, ...props }: CommandPaletteSearchProps) {
  const [rendered, setRendered] = useState(isOpen);
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      setIsClosing(false);
      return;
    }
    if (!rendered) return;
    if (prefersInstantPaletteClose()) {
      setRendered(false);
      setIsClosing(false);
      return;
    }
    setIsClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setIsClosing(false);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [isOpen, rendered]);

  return rendered ? <CommandPaletteDialog {...props} closing={isClosing} /> : null;
}

function CommandPaletteDialog({
  closing,
  onClose,
  initialQuery = '',
  recentSearches = [],
  onRemoveRecent,
  albums,
  curatedTracks,
  libraryTracks,
  onlineTracks,
  onlineAlbums,
  isSearchingOnline: isSearchingOnlineOverride,
  onPlayTrack,
  onPlayYouTube,
  onPlayAlbum,
  onAddToQueue,
  onOpenAlbum,
  onOpenArtist,
}: Omit<CommandPaletteSearchProps, 'isOpen'> & { closing: boolean }) {
  // Always starts fresh on Ctrl+K open and never syncs to Topbar or swmusic.recent-searches.
  const [paletteQuery, setPaletteQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const { searchTerm, results, isSearchingOnline, triggerOnlineSearch } = useUnifiedSearch({
    active: true,
    query: paletteQuery,
    albums,
    curatedTracks,
    libraryTracks,
    onlineTracksOverride: onlineTracks,
    onlineAlbumsOverride: onlineAlbums,
    isSearchingOnlineOverride,
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    if (!dialog.open) dialog.showModal?.();
    inputRef.current?.focus({ preventScroll: true });

    let pressedOutside = false;
    const isOutside = (event: PointerEvent | MouseEvent) => {
      const rect = dialog.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return event.target === dialog;
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };
    const onPointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event)) onClose();
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);

    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
      if (dialog.open) dialog.close?.();
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [onClose]);

  const navigableCount = searchTerm ? results.length : recentSearches.length;

  useEffect(() => {
    setActiveIndex(navigableCount > 0 ? 0 : -1);
  }, [searchTerm, navigableCount]);

  useEffect(() => {
    if (activeIndex < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-palette-index="${activeIndex}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  const playableQueue = results
    .map((entry) => ('queueTrack' in entry ? entry.queueTrack : undefined))
    .filter((t): t is Track => Boolean(t && t.provider !== 'youtube' && !t.youtube_id));

  function activateItem(item: CommandPaletteItem, playImmediately: boolean) {
    activateUnifiedSearchItem(item, playImmediately, {
      searchTerm,
      onClose,
      onSelectArtist: (artistName) => {
        if (onOpenArtist) {
          onOpenArtist(artistName);
          onClose();
          return;
        }
        setPaletteQuery(artistName);
        inputRef.current?.focus({ preventScroll: true });
      },
      onPlayTrack,
      playableQueue,
      onPlayYouTube,
      onPlayAlbum,
      onOpenAlbum,
    });
  }

  return (
    <dialog
      ref={dialogRef}
      className="cmd-palette"
      data-state={closing ? 'closing' : 'open'}
      inert={closing ? true : undefined}
      aria-label="Tìm kiếm bài hát, nghệ sĩ, album"
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(event) => {
        event.preventDefault();
        if (!closing) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !closing) {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) onClose();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (!closing) onClose();
        }
      }}
    >
      <div className="cmd-palette-searchbar">
        <Search size={18} className="cp-ico" aria-hidden="true" />
        <input
          ref={inputRef}
          id="cmd-palette-search"
          type="search"
          value={paletteQuery}
          placeholder="Bạn muốn nghe gì? Tìm bài hát, nghệ sĩ, album..."
          aria-label="Tìm kiếm nhanh bài hát, nghệ sĩ, album"
          autoComplete="off"
          autoFocus
          maxLength={512}
          onChange={(event) => setPaletteQuery(event.currentTarget.value)}
          onKeyDown={(event) =>
            handleSearchNavigationKeyDown(event, {
              searchTerm,
              results,
              recentSearches,
              activeIndex,
              setActiveIndex,
              onSelectRecent: (term) => {
                setPaletteQuery(term);
                inputRef.current?.focus({ preventScroll: true });
              },
              onActivateItem: activateItem,
              onSubmitQuery: (term) => void triggerOnlineSearch(term),
            })
          }
        />
        {paletteQuery && (
          <button
            type="button"
            className="cmd-palette-clear"
            aria-label="Xóa từ khóa Command Palette"
            onClick={() => {
              setPaletteQuery('');
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      <SearchShortcutHints />

      <UnifiedSearchResultsBody
        searchTerm={searchTerm}
        results={results}
        isSearchingOnline={isSearchingOnline}
        recentSearches={recentSearches}
        activeIndex={activeIndex}
        onActiveIndexChange={setActiveIndex}
        listRef={listRef}
        onSelectRecent={(term) => {
          setPaletteQuery(term);
          inputRef.current?.focus({ preventScroll: true });
        }}
        onRemoveRecent={onRemoveRecent}
        onActivateItem={activateItem}
        onAddToQueue={onAddToQueue}
      />
    </dialog>
  );
}
