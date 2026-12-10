export function EqualizerBars({
  playing,
  className = '',
}: {
  playing: boolean;
  className?: string;
}) {
  return (
    <span
      className={`sw-eq-bars${playing ? '' : ' is-paused'}${className ? ` ${className}` : ''}`}
      data-playing={playing ? 'true' : 'false'}
      aria-hidden="true"
    >
      <span className="sw-eq-bar" />
      <span className="sw-eq-bar" />
      <span className="sw-eq-bar" />
      <span className="sw-eq-bar" />
    </span>
  );
}
