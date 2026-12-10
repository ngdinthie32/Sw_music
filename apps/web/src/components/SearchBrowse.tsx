import type {CSSProperties} from 'react';
import {Clock3, X} from 'lucide-react';

const categories = [
  {id: 'focus', label: 'Tập trung', query: 'Lo-Fi Beats'},
  {id: 'electronic', label: 'Điện tử', query: 'Electronic'},
  {id: 'indie', label: 'Indie', query: 'Indie'},
  {id: 'hip-hop', label: 'Hip-hop', query: 'Hip-Hop'},
  {id: 'pop', label: 'Pop', query: 'Pop'},
  {id: 'jazz', label: 'Jazz', query: 'Jazz'},
  {id: 'rock', label: 'Rock', query: 'Rock'},
  {id: 'ambient', label: 'Ambient', query: 'Ambient'},
  {id: 'acoustic', label: 'Acoustic', query: 'Acoustic'},
  {id: 'soundtrack', label: 'Nhạc phim', query: 'Soundtrack'}
] as const;

interface SearchHistoryProps {
  recent: string[];
  onSearch: (query: string) => void;
  onRemoveRecent?: (query: string) => void;
}

export function SearchHistory({recent, onSearch, onRemoveRecent}: SearchHistoryProps) {
  return (
    <ul className="search-history">
      {recent.map((query) => <li key={query}>
        <button type="button" className="search-history-query" onClick={() => onSearch(query)} title={query}>
          <Clock3 size={16} aria-hidden="true" /><span>{query}</span>
        </button>
        {onRemoveRecent && (
          <button type="button" className="search-history-remove" aria-label={`Xóa tìm kiếm ${query}`} onClick={() => onRemoveRecent(query)}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </li>)}
    </ul>
  );
}

export function BrowseGenres({onSearch}: {onSearch: (query: string) => void}) {
  return (
    <section className="search-section genre-browse" aria-labelledby="browse-genres-heading">
      <h2 id="browse-genres-heading">Duyệt thể loại</h2>
      <div className="browse-grid genre-grid">
        {categories.map(({id, label, query}, index) => <button
          type="button"
          key={id}
          className="browse-tile genre-tile"
          data-category={id}
          data-genre={id}
          style={{'--browse-column': index % 5, '--browse-row': Math.floor(index / 5)} as CSSProperties}
          onClick={() => onSearch(query)}
        >
          <span className="browse-tile-art" aria-hidden="true" />
          <span className="browse-tile-label">{label}</span>
        </button>)}
      </div>
    </section>
  );
}
