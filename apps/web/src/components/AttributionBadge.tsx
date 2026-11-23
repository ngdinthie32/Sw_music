import type {Track} from '@swmusic/contracts';

export function AttributionBadge({track}: {track: Track}) {
  if (track.provider === 'youtube') {
    return (
      <span className="track-attribution" title={track.attribution_text ?? 'YouTube'}>
        <a href={track.source_url} target="_blank" rel="noreferrer" aria-label={`Mở ${track.title} của ${track.artist} trên YouTube`}>YouTube</a>
      </span>
    );
  }
  if (!track.source_url || !track.license_url || !track.license_type) return null;
  const provider = track.provider === 'incompetech' ? 'Incompetech' : track.provider === 'jamendo' ? 'Jamendo' : 'Audius';
  return (
    <span className="track-attribution" title={track.attribution_text}>
      <a href={track.license_url} target="_blank" rel="noreferrer" aria-label={`Giấy phép ${track.license_type} của ${track.title}`}>{track.license_type}</a>
      <a href={track.source_url} target="_blank" rel="noreferrer" aria-label={`Mở ${track.title} của ${track.artist} trên ${provider}`}>{provider}</a>
    </span>
  );
}
