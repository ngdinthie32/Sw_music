import {useRef, useState, type CSSProperties} from 'react';
import {playbackProgressStore} from '../player/playbackProgressStore';

const seekKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
type Edit = {kind: 'pointer' | 'keyboard'; value: number | null};

export function SeekBar({position, duration, disabled, onSeek}: {
  position: number;
  duration: number;
  disabled: boolean;
  onSeek: (seconds: number) => void;
}) {
  const edit = useRef<Edit | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const max = duration || 1;
  const value = Math.min(Math.max(preview ?? position, 0), max);

  function finish(commit: boolean) {
    const next = edit.current?.value;
    edit.current = null;
    setPreview(null);
    setScrubbing(false);
    if (commit && next != null) {
      playbackProgressStore.setProgress({position: next});
      onSeek(next);
    }
  }

  return (
    <div className="player-scrubber" data-scrubbing={scrubbing ? 'true' : undefined}>
      <span className="time-label">{formatTime(value)}</span>
      <input
        className="scrub-slider"
        aria-label="Tua bài hát"
        aria-valuetext={formatTime(value) + ' / ' + formatTime(duration)}
        type="range"
        min="0"
        max={max}
        step="0.1"
        value={value}
        data-scrubbing={scrubbing ? 'true' : undefined}
        style={{'--range-progress': value / max * 100 + '%'} as CSSProperties}
        disabled={disabled}
        onPointerDown={(event) => {
          if (disabled || !event.isPrimary || event.button !== 0) return;
          edit.current = {kind: 'pointer', value: null};
          setScrubbing(true);
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
        }}
        onPointerUp={(event) => { if (event.isPrimary && edit.current?.kind === 'pointer') finish(true); }}
        onPointerCancel={(event) => { if (event.isPrimary && edit.current?.kind === 'pointer') finish(false); }}
        onLostPointerCapture={(event) => { if (event.isPrimary && edit.current?.kind === 'pointer') finish(false); }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (seekKeys.has(event.key) && !edit.current) edit.current = {kind: 'keyboard', value: null};
        }}
        onKeyUp={(event) => { if (!disabled && seekKeys.has(event.key) && edit.current?.kind === 'keyboard') finish(true); }}
        onBlur={() => { if (edit.current?.kind === 'keyboard') finish(true); }}
        onChange={(event) => {
          if (disabled) return;
          const next = Number(event.currentTarget.value);
          if (!edit.current) {
            playbackProgressStore.setProgress({position: next});
            onSeek(next);
            return;
          }
          edit.current.value = next;
          setPreview(next);
        }}
      />
      <span className="time-label">{formatTime(duration)}</span>
    </div>
  );
}

function formatTime(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = String(Math.floor(whole / 60)).padStart(2, '0');
  const remainder = String(whole % 60).padStart(2, '0');
  return minutes + ':' + remainder;
}
