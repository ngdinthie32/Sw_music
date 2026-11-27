---
version: alpha
name: SW Music — Obsidian Glass
description: Dark-first Obsidian Glass Floating Bento music workspace with pure #121216 surfaces, Ice Cyan playback telemetry, Be Vietnam Pro typography, and 60fps interruptible motion.
colors:
  primary: "#ffffff"
  on-primary: "#09090b"
  secondary: "#22d3ee"
  on-secondary: "#09090b"
  tertiary: "#34d399"
  on-tertiary: "#09090b"
  surface: "#121216"
  surface-base: "#000000"
  surface-recessed: "#121216"
  surface-panel: "#121216"
  surface-card: "#18181f"
  surface-elevated: "#22222c"
  surface-dialog: "#242429"
  surface-input: "#33333a"
  surface-light: "#f4f4f5"
  on-surface: "#f4f4f5"
  on-surface-secondary: "#a1a1aa"
  on-surface-muted: "#9494a0"
  on-light: "#09090b"
  danger: "#f87171"
  on-danger: "#09090b"
  control-surface: "#1c1c24"
typography:
  display-hero:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 40px
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: -0.03em
  headline-lg:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 32px
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: -0.03em
  headline-md:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: -0.02em
  title-md:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 15px
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: -0.01em
  body-md:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: 0em
  body-sm:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: 0em
  label-md:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: 0em
  label-caps:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 11.5px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: 0.05em
rounded:
  xs: 4px
  sm: 6px
  md: 8px
  lg: 10px
  xl: 12px
  2xl: 14px
  3xl: 16px
  full: 999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  3xl: 32px
  topbar-height: 56px
  playerbar-height: 82px
  sidebar-default: 284px
  sidebar-collapsed: 76px
components:
  app-canvas:
    backgroundColor: "{colors.surface-base}"
    textColor: "{colors.on-surface}"
  table-header-label:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.label-caps}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 22px
    height: 44px
  button-primary-hover:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.on-light}"
  button-secondary:
    backgroundColor: "{colors.control-surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 16px
    height: 40px
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-danger}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 16px
    height: 36px
  card-album:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.lg}"
    padding: 14px
  card-album-hover:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
  sidebar-shell:
    backgroundColor: "{colors.surface-recessed}"
    textColor: "{colors.on-surface-secondary}"
    width: 284px
  right-panel-shell:
    backgroundColor: "{colors.surface-panel}"
    textColor: "{colors.on-surface}"
    width: 430px
  topbar-account-trigger:
    backgroundColor: "{colors.control-surface}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.full}"
    height: 38px
  input-search:
    backgroundColor: "{colors.surface-input}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.lg}"
    height: 38px
  dialog-edit-playlist:
    backgroundColor: "{colors.surface-dialog}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.xl}"
    padding: 24px
    width: 524px
  toast-notice:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.on-light}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    padding: 16px
    height: 44px
  badge-active:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.on-secondary}"
    rounded: "{rounded.full}"
    padding: 6px
  badge-success:
    backgroundColor: "{colors.tertiary}"
    textColor: "{colors.on-tertiary}"
    rounded: "{rounded.full}"
    padding: 6px
---

# Design System: SW Music

## Overview

**Creative North Star: "The Obsidian Glass Listening Room"**

SW Music is a dark-first music streaming workspace built around **content-first darkness**: three uniform `#121216` floating Bento cards rest over a true-black `#000000` canvas so album artwork, playlist covers, and synced lyrics hold full visual priority. Inspired by Spotify's tactile pill-and-circle library geometry and Linear's crisp inset glass hairlines, the UI pairs high-contrast monochrome white CTAs with restrained Ice Cyan playback telemetry.

Every listening route preserves uninterrupted spatial anchoring: a full-width Topbar with global navigation and search, a dedicated left **Thư viện** sidebar rail, a focused center canvas, a unified right utility rail (`Queue`, `Lyrics`, `Add to Playlist`), and a persistent bottom `PlayerBar`.

**Key Characteristics:**
- True-black `#000000` outer canvas (`8px` gutters) framing three uniform `#121216` floating cards with subtle `--glass-edge` inset highlights and **zero ambient color washes**
- High-contrast white pill CTAs (`primary` on `on-primary`) and neutral elevated surfaces (`#18181f` → `#22222c`)
- Ice Cyan (`secondary`) reserved strictly for active playback telemetry (active Shuffle/Repeat dots, playing track indicator, active queue tab underline) — never used for Sidebar/Topbar active bars, borders, or text-input focus rings
- Vietnamese-first typography set in `Be Vietnam Pro` with `tabular-nums` alignment for all durations, indices, and metrics
- Globally hidden scrollbars (`scrollbar-width: none`, no `scrollbar-gutter: stable`) for uncluttered Bento edges

## Colors

The palette relies on deep carbon neutrals with surgical cyan, emerald, and coral semantic highlights.

- **Primary (`#ffffff` / `on-primary: #09090b`):** Pure crisp white for primary pill CTAs (`Phát tất cả`, `Bắt đầu phát`, `Lưu`, `Đăng nhập ngay`) and active filter chips (`Playlist`, `Yêu thích`, `Cục bộ`).
- **Secondary (`#22d3ee`):** Ice Cyan playback telemetry accent — restricted to active Shuffle/Repeat dots, active playing track highlight, and active queue tab underline. Never used on Sidebar/Topbar active states or panel background glows.
- **Tertiary (`#34d399`):** Emerald confirmation accent used sparingly for added/synced states and positive status indicators.
- **Danger (`#f87171`):** Soft coral reserved for destructive actions (`Xóa danh sách phát`, `Xóa khỏi danh sách`) and form validation errors.
- **Neutral Surfaces (`#000000` → `#121216` → `#18181f` → `#22222c` → `#242429`):** True-black `#000000` Bento gutters (`8px`) separating three uniform `#121216` floating cards (`.sidebar`, `.main-stage`, `.right-panel-shell`), `#18181f` resting cards lifting to `#22222c` on hover, and `#242429` modal cards with `#33333a` inputs.
- **Library Pinned Artwork Gradients:** `Bài hát yêu thích` uses an indigo-violet gradient (`#4f46e5 → #818cf8 → #c7d2fe`) with a solid white heart; `Thư viện cục bộ` uses a deep emerald-teal gradient (`#0f766e → #14b8a6 → #99f6e4`) with a bold white library icon; empty playlists use a subtle charcoal bevel (`#282834 → #1b1b24`).
- **Accessible Muted Labels (`#9494a0` on `#121216`):** Guarantees `>= 4.5:1` WCAG AA contrast for artist subtitles, timestamps, and table column headers.
- **Light Notification Surface (`#f4f4f5` / `on-light: #09090b`):** Inverted crisp pill surface for Toast notifications centered above `PlayerBar`.

**The Pure Bento & Cyan Restraint Rule.** Keep all three Bento cards strictly uniform `#121216` without tinted top washes or radial panel glows. Keep `secondary` (`#22d3ee`) under 5% of screen area; never apply cyan borders/bars to Sidebar/Topbar items or text inputs (input focus uses translucent white `rgba(255, 255, 255, 0.28–0.36)`).

**The Autofill Integrity Rule.** Always preserve `:is(:autofill, :-webkit-autofill)` dark overrides so browser credential autofill never paints light-blue or yellow backgrounds over dark inputs.

## Typography

- **Display & UI Font:** `Be Vietnam Pro`, falling back to `-apple-system, BlinkMacSystemFont, sans-serif`.
- **Character:** Clean geometric neo-grotesque with native Vietnamese diacritic clarity at compact `12px–14px` densities and strong `800` weight presence for heroes.

### Hierarchy
- **Display Hero (`800`, `40px` / `clamp(26px, 3.6vw, 44px)`, line-height `1.08`, tracking `-0.03em`):** Playlist/Album Hero titles and greeting headers.
- **Headline Large (`800`, `32px`, line-height `1.15`, tracking `-0.03em`):** Page section headers (`/albums`, `/favorites`, `/search`).
- **Headline Medium (`700`, `22px`, line-height `1.25`, tracking `-0.02em`):** Shelf headings, dialog headers (`Sửa thông tin chi tiết`).
- **Title Medium (`700`, `15px`, line-height `1.3`):** Album card titles, track row titles, library titles, and panel headers.
- **Body Medium (`400`, `14px`, line-height `1.55`):** Descriptions, empty states, lyrics lines.
- **Label Caps (`700`, `11.5px`, letter-spacing `0.05em`, uppercase):** Table headers (`TIÊU ĐỀ`, `NGHỆ SĨ`, `THỜI LƯỢNG`), `DANH SÁCH PHÁT` eyebrow, and queue subsection headers.

**The Tabular Timing Rule.** Every track index (`#`), duration, scrubber timestamp, playlist count, release year, and analytics KPI must declare `font-variant-numeric: tabular-nums` so numbers align cleanly and never jitter during playback.

## Layout

SW Music uses a **Floating Obsidian Bento AppShell** on desktop (`>= 769px`): a `#000000` outer canvas (`padding: 8px 8px 0; gap: 8px;`) hosting a full-width `56px` Topbar row, three `12px`-rounded `#121216` floating cards (`.sidebar`, `.main-stage`, `.right-panel-shell`) in Row 2, and a persistent `82px` `PlayerBar` in Row 3. Scrollbars are globally hidden across all scrollable regions while preserving wheel, trackpad, touch, and keyboard scrolling.

- **Full-Width Topbar (Row 1, `56px`):** Brand mark + history back/forward buttons on the left; global navigation (`Khám phá` circular `40px` Home button + `Album` `40px` pill button) beside centered pill `TopbarSearch`; Settings + `.account-trigger` (`38px`) pill on the right.
- **Left "Thư viện" Sidebar Card (Column 1, Row 2):** Dedicated library card (`12px` radius, `#121216`) supporting 3 persisted modes (`sw_sidebar_state_v1`):
  - `collapsed`: `76px` centered column displaying expand toggle, circular `+` button, hairline divider, and `48px × 48px` square artwork icons (`Bài hát yêu thích`, `Thư viện cục bộ`, personal playlists).
  - `default`: `284px` default width, drag-resizable `284px–420px` (dragging `< 230px` snaps to `collapsed`; double-click resets to `284px`; persisted widths `< 284px` normalize to `284px`). Structured in 4 clean rows: Library header (`Thư viện`, `+`, `⤢`), single-select Spotify filter chips (`Playlist`, `Yêu thích`, `Cục bộ` fit cleanly within `284px` without scroll arrows; picking a chip temporarily hides unselected chips and displays `×` reset), inline expandable search + sort toggle (`Gần đây` / `Tên A–Z`), and `64px` media rows with `48px × 48px` covers.
  - `expanded` (`>= 1024px`): `min(620px, 50vw)` consolidating chips + search/sort onto a single toolbar row and rendering all library items as a responsive square-cover card grid (`repeat(auto-fill, minmax(148px, 1fr))`) with 2-line titles. On viewports `< 1600px`, expanding the sidebar automatically closes the right panel (and vice versa) to protect center stage legibility.
- **Center Main Stage Card (Column 2, Row 2):** `12px` radius `#121216` floating card with consistent `24px 28px 40px` stage padding and `32px` shelf rhythm across all routes (`/`, `/albums`, `/album/:id`, `/favorites`, `/library`, `/playlists`, `/search`).
- **Unified Right Panel Card (Column 3, Row 2):** Single mutually-exclusive `12px` radius `#121216` floating card (`RightPanelMode = 'none' | 'queue' | 'lyrics' | 'playlist-add'`) at `--right-panel-width` (`clamp(370px, 28vw, 430px)` on `>= 1200px`, `350px` on `900px–1199px`) with standardized `min-height: 76px; padding: 20px 18px 14px;` headers. Between `769px–899px`, converts to a right-edge slide-over drawer; on `<= 768px`, opens as an `88dvh` full-width Bottom Sheet (`16px` top radius, `rgba(0,0,0,0.68)` scrim).
- **Authentication Routes (`/login`, `/register`):** Full-screen centered layout (`.app-auth-screen`) hiding chrome and `PlayerBar` via CSS while keeping the audio engine mounted so playback continues seamlessly.
- **Mobile App Shell (`<= 768px`, `390×844` baseline):** Single-column `100dvh` `#121216` layout with `env(safe-area-inset-top/bottom)` support, `16px` horizontal stage padding, and `calc(132px + env(safe-area-inset-bottom))` bottom clearance. Hosts a `52px + safe-top` compact topbar (`SW Music` brand on left; search, settings, and `36px` circular account pill on right), Floating Mini-Player (`60px`, `#1c1c26`, `10px` radius, `42×42` artwork, `13.5px`/`12px` single-line track info, `44×44` Heart & Play/Pause, and `2px` `#ffffff` bottom `scaleX` progress bar — shown whenever a track is active), 4-item Bottom Navigation Bar (`Khám phá`, `Tìm kiếm`, `Album`, `Thư viện` Drawer without cyan indicators), `100dvh` `NowPlayingSheet` (`min(310px, 78vw)` square artwork, `20px` title, 5-button transport with `60×60` white Play/Pause, `Lời bài hát` & `Hàng đợi` sheet triggers), single-column `PlaylistEditDialog` (`<= 600px`, `140×140` cover, `16px` anti-zoom inputs), and standalone PWA manifest (`display: standalone`) + `navigator.mediaSession` integration.

## Elevation & Depth

Depth is expressed through **true-black `#000000` Bento separation, uniform `#121216` floating cards, and subtle inset glass highlights (`--glass-edge`)** rather than heavy drop shadows or colored background washes.

- **Level 0 — Bento Gutter Void (`#000000`):** Outer application frame (`8px` gaps) and persistent `82px` `PlayerBar` ground.
- **Level 1 — Floating Stage Cards (`#121216`):** `.sidebar`, `.main-stage`, and `.right-panel-shell` with `12px` corners and `--glass-edge` (`inset 0 1px 0 rgba(255, 255, 255, 0.07), inset 0 0 0 1px rgba(255, 255, 255, 0.035)`).
- **Level 2 — Content Cards & Interactive Surfaces (`#18181f` → `#22222c`):** Album cards, Daily Mixes, Discovery cards, and active library rows (`#24242f`) resting cleanly on `#121216` and lifting to `#22222c` on hover.
- **Level 3 — Floating Overlays (`#1c1c22`, `#242429`):** Context menus (`box-shadow: 0 18px 48px rgba(0, 0, 0, 0.72)`), Command Palette, and `PlaylistEditDialog` (`#242429`, `0 24px 60px rgba(0, 0, 0, 0.65)` over clean `rgba(0, 0, 0, 0.68)` backdrop without full-screen blur).

**The Clean Backdrop Rule.** Modal dialogs for playlist editing use a clean `rgba(0, 0, 0, 0.68)` dim scrim without `backdrop-filter: blur()` so the background never looks muddy or smeared.

## Shapes

- **Pills (`999px`):** Primary CTAs, secondary action buttons, Topbar `Album` button, `.account-trigger`, library filter chips, `.discovery-filter-pill`, Toast pills, and the `Danh sách / Thu gọn` segmented switch.
- **Circles (`50%`):** Topbar `Khám phá` Home button (`40px`), Sidebar `+` button (`34px`), circular Play overlays, `+` / `✓` quick-add buttons (`32px`), avatar badges, and panel close buttons (`32px`).
- **Cards & Dialogs (`10px–16px`):** `10px` for album cards, square cover containers, and queue rows; `12px` for the 3 Bento shell cards, `PlaylistEditDialog`, and discovery cards; `16px` for `CommandPalette`.
- **Thumbnails & Form Fields (`6px–8px`):** `6px` for `48px × 48px` library covers and Spotify-style dialog inputs (`#33333a`); `8px` for card/panel track thumbnails (`48px–50px`).
- **YouTube Artwork Crop (`.is-yt-crop`):** Conditionally applied to `i.ytimg.com` 4:3 thumbnails (`transform: scale(1.36)`, `object-fit: cover` inside `aspect-ratio: 1 / 1; overflow: hidden`) to eliminate black letterbox bars without distorting square covers.

## Motion & Micro-interaction

Motion follows **60fps compositor-first, interruptible CSS transitions** tuned to `--ease: cubic-bezier(0.22, 1, 0.36, 1)` with zero `filter: blur()` transitions or per-row entrance stagger on daily panels.

- **Right Panel Expand / Collapse & Tab Swap:** `.right-panel-shell` declares `overflow: hidden; contain: layout paint;` and transitions `220ms` open / `170ms` close while `.right-panel-inner` stays fixed at `--right-panel-width` to prevent text reflow. Switching among `['queue', 'lyrics', 'playlist-add']` inside an already-open panel runs a `150ms` pure-GPU slide (`transform` + `opacity`, matched to `data-direction`).
- **Sidebar Resize & Mode Switch:** `200ms` transitions across `76px / 284px / min(620px, 50vw)`. On `pointerdown` of `.sidebar-resizer`, `data-resizing="true"` immediately disables transitions (`transition: none !important; user-select: none;`) and updates `--sidebar-w` via `requestAnimationFrame`.
- **Mobile Sheets (`NowPlayingSheet`, `MobileLibrarySheet`, `RightPanel`):** `240ms` pure-GPU `translateY(100%) → 0` slide transitions (`@starting-style`, zero `filter: blur`), and `2px` mini-player progress driven exclusively by `transform: scaleX(...)`.
- **Tactile Press & Layout-Stable Hover:** Interactive buttons and controls compress on `:active` with `scale(0.96)` (`100ms ease-out`). Track rows keep a fixed `36px` index column using `grid-area: 1 / 1` to swap `# ↔ ▶` without shifting text, and reveal right-side actions via `opacity` inside `@media (hover: hover) and (pointer: fine)`. Album & Daily Mix cards lift to `#22222c` (`160ms`) while sliding their circular Play CTA up (`translateY(8px) → 0`, `180ms`, triangle offset `+1.5px` right, `:active scale(0.95)`).
- **Scrubber & Volume Precision:** `PlayerBar` sliders maintain `>= 16px` hit areas around `4px` tracks, lighting the fill to crisp white `#ffffff` and scaling the `12px` thumb (`scale(0) → scale(1)`, `120ms`) on hover, focus, or active drag (`data-scrubbing`).
- **Reduced Motion Integrity:** Under `@media (prefers-reduced-motion: reduce)`, all `translate`, `scale`, and keyframe motion are disabled (preserving `.is-yt-crop`), leaving only subtle opacity fades.

## Voice & Content Strategy

- **Language & Tone:** Natural, concise Vietnamese (`vi`); calm, clear, and direct — avoid hyperbolic marketing copy or excessive exclamation marks.
- **Capitalization:** Sentence case across buttons, menu items, form labels, and empty states; uppercase reserved strictly for `DANH SÁCH PHÁT` eyebrow and table column headers (`TIÊU ĐỀ`, `NGHỆ SĨ`, `THỜI LƯỢNG`).
- **Canonical Terminology:** Always use `Thư viện` (sidebar library), `Danh sách phát` (personal playlists), `Hàng đợi` (queue), `Lời bài hát` (lyrics), `Khám phá` (discovery), `Yêu thích` (favorites), and `Hoàn tác` (undo action on destructive toast).
- **Action Labels:** Outcome-oriented verb phrases (`Phát tất cả`, `Thêm bài`, `Tên & chi tiết`, `Đóng thêm bài`, `Lưu`, `Đăng nhập ngay`), never generic `"OK"` or `"Submit"`.
- **Empty & Feedback States:** Light-theme single-line Toast (`#f4f4f5` on `#09090b`) confirms playlist edits, track additions, and provides a `6000ms` `Hoàn tác` action on playlist deletion (pausing auto-dismiss on hover/focus).

## Components

- **Full-Width Topbar & Global Nav** → `@apps/web/src/App.tsx`, `@apps/web/src/styles.css` — `56px` bar hosting Brand, history buttons, circular `Khám phá` (`Home`) + pill `Album` (`Disc3`) navigation beside `TopbarSearch`, Settings, and `.account-trigger` (`38px`).
- **Spotify-Style "Thư viện" Sidebar** → `@apps/web/src/App.tsx`, `@apps/web/src/components/PlaylistArtwork.tsx` — 3 persisted modes (`76px` / `284px–420px` resizable / `expanded` grid), single-select filter chips (`Playlist`, `Yêu thích`, `Cục bộ` + `×` reset), inline search + sort, and `48px × 48px` artwork rows.
- **Obsidian Mobile App Shell & PWA** → `@apps/web/src/App.tsx`, `@apps/web/src/components/NowPlayingSheet.tsx`, `@apps/web/src/player/mediaSession.ts`, `@apps/web/public/manifest.webmanifest` — `100dvh` safe-area layout, `60px` Floating Mini-Player, 4-tab Bottom Nav + `#mobile-library-sheet`, `100dvh` `NowPlayingSheet`, standalone PWA manifest, and Media Session lock-screen sync.
- **Primary & Secondary Pill Buttons** → `@apps/web/src/styles.css` — `button-primary` (`44px` height on Discovery hero, `42px` inside `PlaylistEditDialog`), `button-secondary` (`#1c1c24` glass pill, `gap: 8px`, `white-space: nowrap`).
- **Album & Discovery Cards** → `@apps/web/src/components/albums.css`, `@apps/web/src/components/discovery.css` — `card-album` with `1:1` `.album-card-artwork` (`position: relative; overflow: hidden; border-radius: 8px–10px`), conditional `.is-yt-crop`, and slide-up circular Play CTA.
- **Persistent PlayerBar** → `@apps/web/src/components/PlayerBar.tsx`, `@apps/web/src/components/SeekBar.tsx` — Fixed `82px` 3-column grid; centered `.player-center` (`max-width: 640px`) with full-width `.scrub-slider` aligned directly beneath the Play button; independent `Shuffle` and `Repeat` buttons with `4px` cyan active dot.
- **Unified Right Panel (`Queue`, `Lyrics`, `AddToPlaylistPanel`)** → `@apps/web/src/components/QueuePanel.tsx`, `@apps/web/src/components/AddToPlaylistPanel.tsx`, `@apps/web/src/components/SyncedLyricsView.tsx` — Standardized `min-height: 76px` (`padding: 20px 18px 14px`) headers, `48px–50px` square artwork rows, and `contain: layout paint`.
- **Spotify-Style `PlaylistEditDialog`** → `@apps/web/src/components/PlaylistEditDialog.tsx` — `524px` `#242429` card with `180px × 180px` cover mosaic, flush-aligned `#33333a` inputs (`Tên` + `Mô tả tùy chọn`), white `Lưu` pill, and safe drag-selection backdrop dismissal.
- **Dual Search Architecture** → `@apps/web/src/components/TopbarSearch.tsx`, `@apps/web/src/components/CommandPaletteSearch.tsx` — Persistent recent history in `TopbarSearch`; zero-history quick lookup in `Ctrl+K` Command Palette.

## Do's and Don'ts

### Do:
- **Do** validate any `DESIGN.md` edits with `npx -y -p @google/design.md designmd lint DESIGN.md`.
- **Do** keep the production CSS bundle `< 26 kB` gzip (`< 125 kB` raw), edit existing CSS rules in place, and run `npm run reports:audit` after changes.
- **Do** ensure every interactive pill button uses `display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;` with explicit `gap` (`6px–8px`) so icons and Vietnamese labels never wrap or collide.
- **Do** wrap square artwork and YouTube thumbnails in `position: relative; aspect-ratio: 1 / 1; overflow: hidden` with conditional `.is-yt-crop` (`scale(1.36)` on `i.ytimg.com`) to prevent black letterbox bars.
- **Do** keep `PlayerBar` mounted on `/login` and `/register` (hidden via `.app-auth-screen`) so audio playback never drops during authentication.
- **Do** keep scrollbars globally hidden (`scrollbar-width: none`, `*::-webkit-scrollbar { display: none }`) without `scrollbar-gutter: stable`.

### Don't:
- **Don't** add tinted gradient washes or radial glows on `.main-stage::before` or `.right-panel-shell`, and never use cyan (`#22d3ee`) borders/bars on Sidebar/Topbar active states or text inputs.
- **Don't** reintroduce dimmed-backdrop `<dialog>` modals for authentication or inline playlist confirmation bars; `/login` and `/register` are full-screen routes and playlist deletion uses instant delete + `Hoàn tác` Toast.
- **Don't** use `filter: blur(...)` in panel animations or large scroll containers, and never animate `grid-template-columns` or `width: clamp(...)` directly in Chromium.
- **Don't** run byte-hunting scripts or blindly strip/merge shared CSS selectors across components.
- **Don't** modify `captureContextFor` in `apps/web/src/player/engine.ts` or change `analytics_allowed: false` for YouTube sources.