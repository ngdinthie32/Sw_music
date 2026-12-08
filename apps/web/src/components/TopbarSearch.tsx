import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { PlaybackContext, Track } from '@swmusic/contracts';
import type { AlbumDetailData } from './AlbumDetailView';
import type { YouTubeSelection } from '../player/trackSources';
import {
  activateUnifiedSearchItem,
  createQueryRecentSearch,
  toRichRecentSearch,
  useUnifiedSearch,
  type CommandPaletteItem,
  type RichRecentSearch,
} from './useUnifiedSearch';
import {
  SearchShortcutHints,
  UnifiedSearchResultsBody,
  handleSearchNavigationKeyDown,
} from './UnifiedSearchResults';

export interface TopbarSearchProps {
  query: string;
  onQueryChange: (nextQuery: string) => void;
  pathname: string;
  isPaletteOpen: boolean;
  recentSearches: RichRecentSearch[];
  onSaveRecent: (entry: RichRecentSearch) => void;
  onRemoveRecent: (key: string) => void;
  onClearRecentAll: () => void;
  onNavigateSearch: (term: string) => void;
  onOpenArtist?: (artistName: string) => void;
  albums: AlbumDetailData[];
  curatedTracks: Track[];
  libraryTracks: Track[];
  onPlayTrack: (track: Track, context: PlaybackContext, queue?: Track[]) => void;
  onPlayYouTube: (selection: YouTubeSelection) => void;
  onPlayAlbum?: (album: AlbumDetailData, tracks: Track[]) => void;
  onAddToQueue: (track: Track) => void;
  onOpenAlbum: (albumId: string) => void;
}

/** Spotify-style Topbar search with rich recent searches and /search submit flow. */
export function TopbarSearch({
  query,
  onQueryChange,
  pathname,
  isPaletteOpen,
  recentSearches,
  onSaveRecent,
  onRemoveRecent,
  onClearRecentAll,
  onNavigateSearch,
  onOpenArtist,
  albums,
  curatedTracks,
  libraryTracks,
  onPlayTrack,
  onPlayYouTube,
  onPlayAlbum,
  onAddToQueue,
  onOpenAlbum,
}: TopbarSearchProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const { searchTerm, results, isSearchingOnline } = useUnifiedSearch({
    active: dropdownOpen,
    query,
    albums,
    curatedTracks,
    libraryTracks,
  });

  useEffect(() => {
    setDropdownOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (isPaletteOpen) setDropdownOpen(false);
  }, [isPaletteOpen]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [dropdownOpen]);

  // Keep activeIndex = -1 by default on Topbar so pressing Enter navigates to /search?q=...
  useEffect(() => {
    setActiveIndex(-1);
  }, [searchTerm, dropdownOpen]);

  useEffect(() => {
    if (!dropdownOpen || activeIndex < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-palette-index="${activeIndex}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, dropdownOpen]);

  const recentTerms = useMemo(() => recentSearches.map((entry) => entry.query), [recentSearches]);

  const playableQueue = useMemo(
    () => results
      .map((entry) => ('queueTrack' in entry ? entry.queueTrack : undefined))
      .filter((t): t is Track => Boolean(t && t.provider !== 'youtube' && !t.youtube_id)),
    [results]
  );

  function activateItem(item: CommandPaletteItem, playImmediately: boolean) {
    activateUnifiedSearchItem(item, playImmediately, {
      searchTerm,
      onClose: () => setDropdownOpen(false),
      onSelectArtist: (artistName) => {
        onSaveRecent(toRichRecentSearch(item, searchTerm));
        setDropdownOpen(false);
        if (onOpenArtist) {
          onOpenArtist(artistName);
        } else {
          onQueryChange(artistName);
          onNavigateSearch(artistName);
        }
      },
      onPlayTrack,
      playableQueue,
      onPlayYouTube,
      onPlayAlbum,
      onOpenAlbum,
      onCommitSearch: (term, activated) => {
        if (activated) {
          onSaveRecent(toRichRecentSearch(activated, term));
        } else {
          const entry = createQueryRecentSearch(term);
          if (entry) onSaveRecent(entry);
        }
      },
    });
  }

  function submitQueryToResultsPage(term: string) {
    const trimmed = term.trim();
    if (!trimmed) return;
    const entry = createQueryRecentSearch(trimmed);
    if (entry) onSaveRecent(entry);
    setDropdownOpen(false);
    onNavigateSearch(trimmed);
  }

  function activateRecentEntry(entry: RichRecentSearch) {
    onSaveRecent(entry);
    if (entry.kind === 'artist' && onOpenArtist) {
      setDropdownOpen(false);
      onOpenArtist(entry.title || entry.query);
      return;
    }
    if (entry.kind === 'album' && entry.albumId) {
      setDropdownOpen(false);
      onOpenAlbum(entry.albumId);
      return;
    }
    if ((entry.kind === 'track' || entry.kind === 'library' || entry.kind === 'direct') && entry.track) {
      activateUnifiedSearchItem(
        {
          key: entry.key,
          kind: entry.kind === 'library' ? 'library' : 'track',
          title: entry.title,
          subtitle: entry.subtitle,
          artwork: entry.artwork,
          isYouTubeThumb: Boolean(entry.isYouTubeThumb),
          badge: '',
          score: 0,
          track: entry.track,
          queueTrack: entry.track,
        },
        false,
        {
          searchTerm: entry.query,
          onClose: () => setDropdownOpen(false),
          onSelectArtist: () => {},
          onPlayTrack,
          onPlayYouTube,
          onPlayAlbum,
          onOpenAlbum,
        }
      );
      return;
    }
    onQueryChange(entry.query);
    setDropdownOpen(false);
    onNavigateSearch(entry.query);
  }

  return (
    <div
      ref={containerRef}
      className="global-search"
      onBlur={(event) => {
        const nextTarget = event.relatedTarget;
        if (nextTarget instanceof Node && !containerRef.current?.contains(nextTarget)) {
          setDropdownOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && dropdownOpen) {
          event.preventDefault();
          event.stopPropagation();
          setDropdownOpen(false);
          inputRef.current?.focus({ preventScroll: true });
        }
      }}
    >
      <form className="topbar-search" role="search" onSubmit={(event) => event.preventDefault()}>
        <Search size={16} aria-hidden="true" />
        <input
          ref={inputRef}
          id="music-search"
          type="search"
          value={query}
          placeholder="Bạn muốn nghe gì?"
          aria-label="Tìm bài hát, nghệ sĩ"
          aria-expanded={dropdownOpen}
          aria-controls={dropdownOpen ? 'topbar-search-dropdown' : undefined}
          autoComplete="off"
          maxLength={512}
          onFocus={() => setDropdownOpen(true)}
          onClick={() => setDropdownOpen(true)}
          onChange={(event) => {
            onQueryChange(event.currentTarget.value);
            setDropdownOpen(true);
          }}
          onKeyDown={(event) =>
            handleSearchNavigationKeyDown(event, {
              searchTerm,
              results,
              recentSearches: recentTerms,
              activeIndex,
              setActiveIndex,
              onSelectRecent: (_term, idx) => {
                const entry = recentSearches[idx];
                if (entry) activateRecentEntry(entry);
              },
              onActivateItem: activateItem,
              onSubmitQuery: submitQueryToResultsPage,
              onEscape: dropdownOpen ? () => setDropdownOpen(false) : undefined,
            })
          }
        />
        {query && (
          <button
            type="button"
            className="topbar-search-clear"
            aria-label="Xóa từ khóa tìm kiếm"
            onClick={() => {
              onQueryChange('');
              setDropdownOpen(true);
              inputRef.current?.focus({ preventScroll: true });
            }}
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </form>

      {dropdownOpen && (
        <div id="topbar-search-dropdown" className="topbar-search-dropdown">
          {searchTerm && <SearchShortcutHints mode="topbar" />}
          <UnifiedSearchResultsBody
            variant="topbar"
            searchTerm={searchTerm}
            results={results}
            isSearchingOnline={isSearchingOnline}
            recentSearches={recentTerms}
            richRecent={recentSearches}
            activeIndex={activeIndex}
            onActiveIndexChange={setActiveIndex}
            listRef={listRef}
            onSelectRecent={(term) => submitQueryToResultsPage(term)}
            onSelectRichRecent={activateRecentEntry}
            onRemoveRecent={onRemoveRecent}
            onClearRecentAll={onClearRecentAll}
            onActivateItem={activateItem}
            onAddToQueue={onAddToQueue}
            onViewAllResults={submitQueryToResultsPage}
          />
        </div>
      )}
    </div>
  );
}
