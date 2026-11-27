import { useEffect, useRef, useState, type CSSProperties } from 'react';

export function MarqueeText({
  text,
  className = '',
  as = 'span',
  title,
}: {
  text: string;
  className?: string;
  as?: 'span' | 'strong' | 'h3';
  title?: string;
}) {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const contentRef = useRef<HTMLSpanElement>(null);
  const [shiftPx, setShiftPx] = useState(0);

  useEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    const measure = () => {
      const overflow = Math.ceil(content.scrollWidth - viewport.clientWidth);
      setShiftPx(overflow > 4 ? overflow : 0);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [text]);

  const isOverflowing = shiftPx > 0;
  const durationSec = Math.max(8, Math.min(20, 4.5 + shiftPx / 24)).toFixed(1);
  const Tag = as;

  return (
    <Tag
      ref={viewportRef as never}
      className={`sw-marquee${isOverflowing ? ' is-overflowing' : ''}${className ? ` ${className}` : ''}`}
      data-overflow={isOverflowing ? 'true' : 'false'}
      title={title ?? text}
    >
      <span
        ref={contentRef}
        className="sw-marquee-inner"
        style={
          isOverflowing
            ? ({ '--marquee-shift': `${shiftPx}px`, '--marquee-duration': `${durationSec}s` } as CSSProperties)
            : undefined
        }
      >
        {text}
      </span>
    </Tag>
  );
}
