import { useEffect, useState, type CSSProperties, type RefObject } from 'react';
import { Pause, Play } from 'lucide-react';

export function StickyScrollHeader({
  title,
  adaptiveRgb,
  playing = false,
  canPlay = true,
  onPlayToggle,
  sentinelRef,
}: {
  title: string;
  adaptiveRgb: string;
  playing?: boolean;
  canPlay?: boolean;
  onPlayToggle?: () => void;
  sentinelRef: RefObject<HTMLDivElement | null>;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(false);
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const scrollRoot = sentinel.closest('main');
    const getScrollTop = () => (scrollRoot ? scrollRoot.scrollTop : window.scrollY);

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const rootTop = entry.rootBounds?.top ?? (scrollRoot ? scrollRoot.getBoundingClientRect().top : 0);
        const nextVisible =
          getScrollTop() > 64
          && !entry.isIntersecting
          && entry.boundingClientRect.top <= rootTop + 12;
        setVisible((prev) => (prev === nextVisible ? prev : nextVisible));
      },
      { root: scrollRoot, threshold: 0 },
    );

    observer.observe(sentinel);

    const onScroll = () => {
      if (getScrollTop() <= 24) {
        setVisible((prev) => (prev ? false : prev));
      }
    };
    const scrollTarget: EventTarget = scrollRoot ?? window;
    scrollTarget.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      observer.disconnect();
      scrollTarget.removeEventListener('scroll', onScroll);
    };
  }, [sentinelRef, title]);

  return (
    <div
      className="sw-sticky-header"
      data-visible={visible ? 'true' : 'false'}
      aria-hidden={!visible}
      style={{ '--adaptive-rgb': adaptiveRgb } as CSSProperties}
    >
      <div className="sw-sticky-header-bar">
        {canPlay && onPlayToggle && (
          <button
            type="button"
            className="sw-sticky-play"
            tabIndex={visible ? 0 : -1}
            aria-label={playing ? `Tạm dừng ${title}` : `Phát ${title}`}
            onClick={onPlayToggle}
          >
            {playing ? (
              <Pause size={18} fill="currentColor" aria-hidden="true" />
            ) : (
              <Play size={18} fill="currentColor" className="sw-play-optical" aria-hidden="true" />
            )}
          </button>
        )}
        <span className="sw-sticky-title">{title}</span>
      </div>
    </div>
  );
}
