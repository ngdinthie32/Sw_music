import { useId, useState, type FormEvent } from 'react';
import { ArrowUpRight, Link2, Play } from 'lucide-react';
import { parseYouTubeSelection, youtubeWatchUrl, type YouTubeSelection } from '../player/trackSources';

export function YouTubeLinkInput({onPlayYouTube}: {onPlayYouTube: (selection: YouTubeSelection) => void}) {
  const id = useId();
  const [value, setValue] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const selection = parseYouTubeSelection(value);
  const href = selection?.playlist?.watchUrl ?? youtubeWatchUrl(selection?.id);
  const invalid = submitted && !selection;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (selection) onPlayYouTube(selection);
  }

  return (
    <form className="youtube-link-input" onSubmit={submit} noValidate>
      <label htmlFor={id}>Dán liên kết video, playlist hoặc Mix YouTube</label>
      <div className="youtube-link-controls">
        <div className="youtube-link-field">
          <Link2 size={19} aria-hidden="true" />
          <input id={id} type="url" inputMode="url" autoComplete="off" spellCheck={false} value={value}
            placeholder="https://youtu.be/…"
            onChange={(event) => setValue(event.currentTarget.value)}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-error` : undefined} />
        </div>
        <button type="submit"><Play size={15} fill="currentColor" aria-hidden="true" /> {selection?.playlist ? 'Phát danh sách' : 'Phát video'}</button>
      </div>
      {invalid && <p id={`${id}-error`} role="alert">Hãy dán liên kết trực tiếp tới một video hoặc playlist YouTube.</p>}
      {href && <a className="youtube-link-external" href={href} target="_blank" rel="noopener noreferrer">
        Mở trên YouTube <ArrowUpRight size={15} aria-hidden="true" />
      </a>}
    </form>
  );
}
