import type { ReactNode } from 'react';

interface SkeletonRegionProps {
  label?: string;
  className?: string;
  children: ReactNode;
}

function SkeletonRegion({
  label = 'Đang tải nội dung',
  className = '',
  children,
}: SkeletonRegionProps) {
  return (
    <div className={className} role="status" aria-busy="true" aria-label={label}>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

/** Topbar 38px pill skeleton while /api/auth/session hydrates on reload (CLS = 0). */
export function TopbarAccountSkeleton() {
  return (
    <SkeletonRegion label="Đang tải tài khoản" className="sw-sk-topbar">
      <div className="sw-skeleton sw-sk-pill sw-sk-topbar-pill" />
    </SkeletonRegion>
  );
}

/** 3–4 rows of 48×48 artwork + 2 text bars for Sidebar & Mobile Library loading states. */
export function SidebarLibrarySkeleton({
  rows = 4,
  label = 'Đang tải thư viện',
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="sw-sk-sidebar">
      <div className="sw-sk-stack" style={{ gap: 6, paddingTop: 4 }}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="sw-sk-row">
            <div className="sw-skeleton sw-sk-48" />
            <div className="sw-sk-stack" style={{ gap: 7 }}>
              <div className="sw-skeleton sw-sk-line" style={{ width: `${66 + (i % 3) * 8}%` }} />
              <div className="sw-skeleton sw-sk-line is-sm" style={{ width: `${42 + (i % 2) * 14}%` }} />
            </div>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Greeting header + 4 Daily Mix cards (2 cols mobile) + 1 shelf of square cover cards. */
export function DiscoverySkeleton() {
  return (
    <SkeletonRegion label="Đang tải trang khám phá" className="sw-sk-page">
      <div className="sw-sk-stack" style={{ gap: 10 }}>
        <div className="sw-skeleton sw-sk-title-lg" />
        <div className="sw-skeleton sw-sk-line is-sm" style={{ width: 240, maxWidth: '72%' }} />
      </div>

      <div className="sw-sk-between">
        <div className="sw-skeleton sw-sk-title-md" />
        <div className="sw-skeleton sw-sk-pill sw-sk-pill-sm" />
      </div>

      <div className="sw-sk-grid">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="sw-sk-card">
            <div className="sw-skeleton sw-sk-sq" />
            <div className="sw-skeleton sw-sk-line" style={{ width: '74%' }} />
            <div className="sw-skeleton sw-sk-line is-sm" style={{ width: '52%' }} />
          </div>
        ))}
      </div>

      <div className="sw-sk-between">
        <div className="sw-skeleton sw-sk-title-md" />
        <div className="sw-skeleton sw-sk-pill sw-sk-pill-sm" />
      </div>

      <div className="sw-sk-grid is-auto">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="sw-sk-card">
            <div className="sw-skeleton sw-sk-sq" />
            <div className="sw-skeleton sw-sk-line" style={{ width: '78%' }} />
            <div className="sw-skeleton sw-sk-line is-sm" style={{ width: '56%' }} />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Filter chip bar + responsive square album cards grid for /albums. */
export function AlbumsGridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <SkeletonRegion label="Đang tải danh sách album" className="sw-sk-page">
      <div className="sw-sk-stack" style={{ gap: 10 }}>
        <div className="sw-skeleton sw-sk-title-lg" />
        <div className="sw-skeleton sw-sk-line is-sm" style={{ width: 220, maxWidth: '70%' }} />
      </div>

      <div className="sw-sk-chips">
        {Array.from({ length: 4 }, (_, i) => (
          <div
            key={i}
            className="sw-skeleton sw-sk-pill"
            style={{ width: 74 + (i % 3) * 18, height: 34 }}
          />
        ))}
      </div>

      <div className="sw-sk-grid is-auto">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="sw-sk-card">
            <div className="sw-skeleton sw-sk-sq" />
            <div className="sw-skeleton sw-sk-line" style={{ width: '76%' }} />
            <div className="sw-skeleton sw-sk-line is-sm" style={{ width: '54%' }} />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Shared Hero square cover + metadata + 8 track rows for /album/:id, /playlists, /favorites, /library. */
export function DetailHeroTracksSkeleton({
  rows = 8,
  label = 'Đang tải danh sách bài hát',
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="sw-sk-page">
      <div className="sw-sk-hero">
        <div className="sw-skeleton sw-sk-hero-cover" />
        <div className="sw-sk-stack" style={{ gap: 10 }}>
          <div className="sw-skeleton sw-sk-pill sw-sk-pill-sm" />
          <div className="sw-skeleton sw-sk-title-lg" />
          <div className="sw-skeleton sw-sk-line" style={{ width: 260, maxWidth: '82%' }} />
          <div className="sw-sk-chips" style={{ gap: 10, marginTop: 4 }}>
            <div className="sw-skeleton sw-sk-pill" style={{ width: 140, height: 42 }} />
            <div className="sw-skeleton sw-sk-pill" style={{ width: 112, height: 42 }} />
          </div>
        </div>
      </div>

      <div className="sw-sk-stack">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="sw-sk-row is-track">
            <div className="sw-skeleton sw-sk-44" />
            <div className="sw-sk-stack" style={{ gap: 7 }}>
              <div className="sw-skeleton sw-sk-line" style={{ width: `${52 + (i % 4) * 10}%` }} />
              <div className="sw-skeleton sw-sk-line is-sm" style={{ width: `${34 + (i % 3) * 9}%` }} />
            </div>
            <div className="sw-skeleton sw-sk-dur" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Search input bar + top result card + 6 result rows for /search. */
export function SearchSkeleton({
  rows = 6,
  showSearchInput = true,
  label = 'Đang tìm kiếm',
}: {
  rows?: number;
  showSearchInput?: boolean;
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="sw-sk-page">
      {showSearchInput && <div className="sw-skeleton sw-sk-pill" style={{ height: 44 }} />}

      <div className="sw-sk-card is-top">
        <div className="sw-skeleton sw-sk-84" />
        <div className="sw-sk-stack" style={{ gap: 7 }}>
          <div className="sw-skeleton sw-sk-title-md" />
          <div className="sw-skeleton sw-sk-line is-sm" style={{ width: '48%' }} />
        </div>
      </div>

      <div className="sw-sk-stack">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="sw-sk-row is-track">
            <div className="sw-skeleton sw-sk-44" />
            <div className="sw-sk-stack" style={{ gap: 7 }}>
              <div className="sw-skeleton sw-sk-line" style={{ width: `${50 + (i % 4) * 11}%` }} />
              <div className="sw-skeleton sw-sk-line is-sm" style={{ width: `${32 + (i % 3) * 10}%` }} />
            </div>
            <div className="sw-skeleton sw-sk-dur" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Minimal obsidian placeholder for full-screen /login and /register auth route chunks. */
export function AuthRouteSkeleton() {
  return (
    <SkeletonRegion label="Đang tải trang đăng nhập" className="sw-sk-auth">
      <div className="sw-sk-stack" style={{ width: 'min(380px, 100%)', gap: 16 }}>
        <div className="sw-skeleton sw-sk-title-md" style={{ marginInline: 'auto' }} />
        <div className="sw-skeleton sw-sk-pill" style={{ height: 44 }} />
        <div className="sw-skeleton sw-sk-pill" style={{ height: 44 }} />
        <div className="sw-skeleton sw-sk-pill" style={{ height: 42 }} />
      </div>
    </SkeletonRegion>
  );
}
