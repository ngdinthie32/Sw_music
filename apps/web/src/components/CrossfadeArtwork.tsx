import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Disc3 } from 'lucide-react';

export function CrossfadeArtwork({
  src,
  alt = '',
  isYouTube = false,
  className = '',
  imgClassName = '',
  fallback,
  fallbackIconSize = 24,
}: {
  src?: string | null;
  alt?: string;
  isYouTube?: boolean;
  className?: string;
  imgClassName?: string;
  fallback?: ReactNode;
  fallbackIconSize?: number;
}) {
  const normalizedSrc = src?.trim() || null;
  const [prevSrc, setPrevSrc] = useState<string | null>(null);
  const [prevYt, setPrevYt] = useState(false);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const lastSrcRef = useRef<string | null>(normalizedSrc);
  const lastYtRef = useRef<boolean>(isYouTube);

  useEffect(() => {
    if (lastSrcRef.current && lastSrcRef.current !== normalizedSrc) {
      setPrevSrc(lastSrcRef.current);
      setPrevYt(lastYtRef.current);
      const timer = window.setTimeout(() => setPrevSrc(null), 240);
      lastSrcRef.current = normalizedSrc;
      lastYtRef.current = isYouTube;
      return () => window.clearTimeout(timer);
    }
    lastSrcRef.current = normalizedSrc;
    lastYtRef.current = isYouTube;
    return undefined;
  }, [normalizedSrc, isYouTube]);

  const showCurrent = Boolean(normalizedSrc && failedSrc !== normalizedSrc);
  const currentYt = Boolean(normalizedSrc && (isYouTube || normalizedSrc.includes('i.ytimg.com')));
  const prevIsYt = Boolean(prevSrc && (prevYt || prevSrc.includes('i.ytimg.com')));

  return (
    <span className={`sw-crossfade-art${className ? ` ${className}` : ''}`}>
      {prevSrc && prevSrc !== normalizedSrc && (
        <img
          src={prevSrc}
          alt=""
          aria-hidden="true"
          className={`sw-crossfade-img is-prev${prevIsYt ? ' is-yt-crop' : ''}${imgClassName ? ` ${imgClassName}` : ''}`}
        />
      )}
      {showCurrent && normalizedSrc ? (
        <img
          key={normalizedSrc}
          src={normalizedSrc}
          alt={alt}
          className={`sw-crossfade-img is-curr${prevSrc ? ' is-fading' : ''}${currentYt ? ' is-yt-crop' : ''}${imgClassName ? ` ${imgClassName}` : ''}`}
          onError={() => setFailedSrc(normalizedSrc)}
        />
      ) : (
        <span className="sw-crossfade-fallback" aria-hidden="true">
          {fallback ?? <Disc3 size={fallbackIconSize} strokeWidth={1.4} />}
        </span>
      )}
    </span>
  );
}
