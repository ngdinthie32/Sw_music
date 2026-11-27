---
version: alpha
name: SW Music — Obsidian Glass
description: Dark-first Obsidian Glass Floating Bento desktop workspace and layered-sheet mobile PWA with pure #121216 surfaces, Ice Cyan playback telemetry, Be Vietnam Pro typography, Shimmer Skeleton loading, and 60fps interruptible motion.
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

SW Music is a dark-first music streaming workspace built around **content-first darkness**: three uniform `#121216` floating Bento cards rest over a true-black `#000000` canvas on Desktop, transitioning to a single-column standalone-ready PWA with a LIFO Layered Sheet Stack on Mobile. Album artwork, editorial Daily Mix posters, playlist covers, and synced lyrics hold visual priority.

**Key Characteristics:**
- True-black `#000000` outer canvas (`8px` gutters) framing three uniform `#121216` floating cards with subtle `--glass-edge` inset highlights and **zero ambient color washes**
- High-contrast white pill CTAs (`primary` on `on-primary`) and neutral elevated surfaces (`#18181f` → `#22222c`)
- Ice Cyan (`secondary`) reserved strictly for active playback telemetry (active Shuffle/Repeat dots, playing track indicator) — never used for Sidebar, Topbar, Bottom Nav active states, or text-input focus rings
- Vietnamese-first typography in `Be Vietnam Pro` with `tabular-nums` alignment for all durations, indices, and metrics
- Globally hidden scrollbars (`scrollbar-width: none`, no `scrollbar-gutter: stable`) and **CSS Shimmer Skeletons (`CLS = 0`)** in place of spinners during loading states

## Colors

The palette relies on deep carbon neutrals with surgical cyan, emerald, and coral semantic highlights.

- **Primary (`#ffffff` / `on-primary: #09090b`):** Pure crisp white for primary pill CTAs (`Phát tất cả`, `Bắt đầu phát`, `Lưu`, `Đăng nhập ngay`) and active single-select filter chips (`Playlist`, `Yêu thích`, `Cục bộ`).
- **Secondary (`#22d3ee`):** Ice Cyan playback telemetry accent — restricted to active Shuffle/Repeat dots and playing track highlight. Never used on Sidebar/Topbar/Bottom Nav active chrome or panel background glows.
- **Tertiary (`#34d399`):** Emerald confirmation accent used sparingly for added/synced states and save confirmations.
- **Danger (`#f87171`):** Soft coral reserved for destructive actions (`Xóa danh sách phát`, `Xóa khỏi danh sách`) and form validation errors.
- **Neutral Surfaces (`#000000` → `#121216` → `#16161c` → `#18181f` → `#22222c` → `#242429`):** True-black `#000000` Bento gutters (`8px`), `#121216` floating stage cards, `#16161c` Mobile bottom sheets, `#18181f` resting cards lifting to `#22222c` on hover, and `#242429` modal dialogs with `#33333a` inputs.
- **Editorial Daily Mix Accents (4px bottom bar + numeric badge):** Mix 1 `#38bdf8`, Mix 2 `#a78bfa`, Mix 3 `#34d399`, Mix 4 `#fb7185`.
- **Library Pinned Artwork Gradients:** `Bài hát yêu thích` uses `#4f46e5 → #818cf8 → #c7d2fe` with a solid white heart; `Thư viện cục bộ` uses `#0f766e → #14b8a6 → #99f6e4` with a bold white library icon; empty playlists use `#282834 → #1b1b24`.
- **Shimmer Skeleton Surfaces:** Base `#18181f` with a soft directional highlight sweep `#242430` for zero-CLS loading states.
- **Accessible Muted Labels (`#9494a0` on `#121216`):** Guarantees `>= 4.5:1` WCAG AA contrast for artist subtitles, timestamps, and table column headers.
- **Light Notification Surface (`#f4f4f5` / `on-light: #09090b`):** Inverted crisp pill surface for Toast notifications centered above `PlayerBar` (and above Floating Mini-Player on Mobile).

**The Pure Bento & Cyan Restraint Rule.** Keep all three Desktop Bento cards strictly uniform `#121216` without tinted top washes or radial panel glows. Keep `secondary` (`#22d3ee`) under 5% of screen area; never apply cyan borders/bars to navigation chrome or text inputs (input focus uses translucent white `rgba(255, 255, 255, 0.28–0.36)`).

**The Autofill Integrity Rule.** Always preserve `:is(:autofill, :-webkit-autofill)` dark overrides so browser credential autofill never paints light-blue or yellow backgrounds over dark inputs.

## Typography

- **Display & UI Font:** `Be Vietnam Pro`, falling back to `-apple-system, BlinkMacSystemFont, sans-serif`.
- **Character:** Clean geometric neo-grotesque with native Vietnamese diacritic clarity at compact `12px–14px` densities and strong `800` weight presence for heroes.

### Hierarchy
- **Display Hero (`800`, `40px` / `clamp(24px, 3.6vw, 44px)`, line-height `1.08`, tracking `-0.03em`):** Playlist/Album Hero titles and greeting headers.
- **Headline Large (`800`, `32px`, line-height `1.15`, tracking `-0.03em`):** Page section headers (`/albums`, `/favorites`, `/search`).
- **Headline Medium (`700`, `22px`, line-height `1.25`, tracking `-0.02em`):** Shelf headings, Mobile Library header, dialog headers.
- **Title Medium (`700`, `15px`, line-height `1.3`):** Album card titles, track row titles, library rows, and panel headers.
- **Body Medium (`400`, `14px`, line-height `1.55`):** Descriptions, empty states; synced lyrics scale up to `21px` bold on Mobile for effortless reading.
- **Label Caps (`700`, `11.5px`, letter-spacing `0.05em`, uppercase):** Table headers (`TIÊU ĐỀ`, `NGHỆ SĨ`, `THỜI LƯỢNG`), `DANH SÁCH PHÁT` eyebrow, and queue subsection headers.

**The Tabular Timing Rule.** Every track index (`#`), duration, scrubber timestamp, playlist count, release year, Daily Mix index (`01–04`), and analytics KPI must declare `font-variant-numeric: tabular-nums`.

## Layout

### Desktop Floating Obsidian Bento (`>= 769px`)
A `#000000` outer canvas (`padding: 8px 8px 0; gap: 8px;`) hosting a full-width `56px` Topbar, three `12px`-rounded `#121216` floating cards (`.sidebar`, `.main-stage`, `.right-panel-shell`), and a persistent `82px` `PlayerBar`.

- **Full-Width Topbar (`56px`):** Brand mark + history back/forward buttons on the left; global navigation (`Khám phá` circular `40px` Home button + `Album` `40px` pill button) beside centered pill `TopbarSearch`; Settings + `.account-trigger` (`38px`) pill on the right.
- **Left "Thư viện" Sidebar Card:** Supports 3 persisted modes (`sw_sidebar_state_v1`):
  - `collapsed`: `76px` centered icon column (`48×48` artwork tiles).
  - `default`: **`284px` min & default width**, drag-resizable **`284px–420px`** (dragging `< 230px` snaps directly to `collapsed`; double-click resets to `284px`). Single-select filter chips (`Playlist`, `Yêu thích`, `Cục bộ`) fit cleanly inside `284px` without scroll arrows; selecting a chip shows `[×]` + active chip only.
  - `expanded` (`>= 1024px`): `min(620px, 50vw)` grid (`repeat(auto-fill, minmax(148px, 1fr))`). On `< 1600px`, expanding the sidebar closes the right panel (and vice versa).
- **Center Main Stage Card:** `12px` radius `#121216` floating card (`padding: 24px 28px 40px`, `32px` shelf rhythm).
- **Unified Right Panel Card:** Single mutually-exclusive `12px` radius `#121216` floating card (`queue` | `lyrics` | `playlist-add`) at `--right-panel-width` (`clamp(370px, 28vw, 430px)` on `>= 1200px`, `350px` on `900px–1199px`) with standardized `min-height: 76px` headers.

### Mobile App Shell & PWA (`<= 768px`, `390×844` baseline)
- Single-column `#121216` layout using `100dvh` and `env(safe-area-inset-top/bottom)` (`viewport-fit=cover`, `display: standalone` PWA manifest).
- **Topbar (`52px + safe-top`):** Left brand mark; right Search, Settings, and `36px` circular account trigger (`>= 44px` hit targets).
- **Floating Mini-Player (`60px`, `#1c1c26`, `10px` radius):** Floats above Bottom Nav only when a track is selected, with `42×42` artwork, tappable track metadata, `44×44` Favorite & Play/Pause buttons, and a `2px` `scaleX` bottom progress line.
- **Fixed Bottom Nav (`58px + safe-bottom`):** 4 equal tabs (`Khám phá`, `Tìm kiếm`, `Album`, `Thư viện`). Tapping `Thư viện` opens a full-height Mobile Library tab view above the Bottom Nav with `56×56` rows, list/grid toggle, search, and `+` button.
- **LIFO Layered Sheet Stack (`mobileSheetStack`):** `NowPlayingSheet` (`100dvh`), `QueuePanel` (`86dvh`, pinned `Đang phát` outside `.sp-queue-scroll` + 3-button bottom bar), `SyncedLyricsView` (`86dvh`), and `AddToPlaylistPanel` stack cleanly over one another with `data-stack-depth` push-back.
- **Authentication Routes (`/login`, `/register`):** Full-screen centered `.app-auth-screen` hiding chrome and `PlayerBar` via CSS while keeping the audio engine mounted.

## Elevation & Depth

Depth is expressed through **true-black `#000000` Bento separation, uniform `#121216` floating cards, subtle `--glass-edge` inset highlights, and physical sheet stacking** rather than heavy drop shadows or colored washes.

- **Level 0 — Bento Gutter Void (`#000000`):** Desktop outer frame (`8px` gaps) and persistent `82px` `PlayerBar`.
- **Level 1 — Floating Stage Cards (`#121216`):** `.sidebar`, `.main-stage`, `.right-panel-shell` with `12px` corners and `--glass-edge`.
- **Level 2 — Content Cards & Sheets (`#16161c`, `#18181f` → `#22222c`):** Album cards, Daily Mix Editorial posters, active library rows (`#24242f`), and Mobile Bottom Sheets (`20px 20px 0 0`).
- **Level 3 — Floating Overlays (`#1c1c22`, `#242429`):** Context menus, Command Palette, and `PlaylistEditDialog` over clean `rgba(0, 0, 0, 0.68)` backdrop without full-screen blur.

**The Clean Backdrop Rule.** Modal dialogs and mobile sheet backdrops use clean dim scrims (`rgba(0, 0, 0, 0.56–0.68)`) without `backdrop-filter: blur()` so backgrounds never look muddy or drop frames.

## Shapes

- **Pills (`999px`):** Primary/secondary CTAs, Topbar `Album` button, `.account-trigger`, filter chips, Toast pills, and segmented switches.
- **Circles (`50%`):** Topbar `Khám phá` Home button (`40px`), Sidebar `+` button, circular Play overlays (`44px`), Mobile `NowPlayingSheet` Play button (`60px`), and close buttons (`32px–44px`).
- **Cards, Sheets & Dialogs (`10px–20px`):** `10px` for album cards, queue rows, and Floating Mini-Player; `12px` for Bento cards, Daily Mix posters, and `PlaylistEditDialog`; `16px` for `CommandPalette`; `20px 20px 0 0` for Mobile Bottom Sheets.
- **Thumbnails & Form Fields (`6px–8px`):** `6px` for library covers and inputs (`#33333a` / `#2c2c35`); `8px` for card/panel artwork.
- **YouTube Artwork Crop (`.is-yt-crop`):** Applied conditionally to `i.ytimg.com` 4:3 thumbnails (`transform: scale(1.36)`, `object-fit: cover` inside `aspect-ratio: 1 / 1; overflow: hidden`).

## Motion & Micro-interaction

Motion follows **60fps compositor-first, interruptible CSS transitions** tuned to `--ease: cubic-bezier(0.22, 1, 0.36, 1)` with zero `filter: blur()` transitions.

- **Desktop Right Panel & Sidebar:** `.right-panel-shell` declares `overflow: hidden; contain: layout paint;` (`220ms` open / `170ms` close) with fixed-width `.right-panel-inner`. Sidebar drag sets `data-resizing="true"` (`transition: none !important`) and updates `--sidebar-w` via `requestAnimationFrame`.
- **Mobile Layered Sheet Stack (`data-stack-depth`):** Entering sheets slide `translate3d(0, 100%, 0) → 0` (`280ms var(--ease)`); exiting sheets slide back down (`220ms`) before unmounting. Underlying sheets shift cleanly to `depth=1` (`scale(0.955) translate3d(0, 8px, 0)` + dim scrim) and `depth=2+` (`scale(0.92) translate3d(0, 16px, 0)`). Dragging `.rp-sheet-handle` mutates `transform` directly (dismiss threshold `> 90px`).
- **Tactile Press & Layout-Stable Hover:** Buttons compress `:active` with `scale(0.96)` (`100ms`). Track rows swap `# ↔ ▶` via `grid-area: 1 / 1` without shifting text. Album & Daily Mix cards lift to `#22222c` (`160ms`) while sliding their circular Play CTA up (`translateY(8px) → 0`, `180ms`, `+1.5px` optical icon offset).
- **Shimmer Skeletons (Zero-CLS Loading):** `.sw-skeleton` runs a smooth directional dark shimmer sweep during route chunk loading, session hydration, and async fetches; disabled cleanly under `prefers-reduced-motion`.
- **Reduced Motion Integrity:** Under `@media (prefers-reduced-motion: reduce)`, all `translate`, `scale`, shimmer, and keyframe motion are disabled (preserving `.is-yt-crop`), leaving subtle opacity fades.

## Voice & Content Strategy

- **Language & Tone:** Natural, concise Vietnamese (`vi`); calm, clear, and direct — avoid hyperbolic copy or fake placeholder lyrics.
- **Capitalization:** Sentence case across buttons, menus, forms, and empty states; uppercase strictly for `DANH SÁCH PHÁT` eyebrow, `SW MIX` badge, and table headers (`TIÊU ĐỀ`, `NGHỆ SĨ`, `THỜI LƯỢNG`).
- **Canonical Terminology:** `Thư viện`, `Danh sách phát`, `Hàng đợi`, `Lời bài hát`, `Khám phá`, `Yêu thích`, `Hoàn tác`.
- **Action Labels:** Outcome-oriented verb phrases (`Phát tất cả`, `Thêm bài`, `Tên & chi tiết`, `Lưu`, `Hủy`, `Xóa danh sách phát`, `Đăng nhập ngay`).
- **Feedback States:** Light-theme single-line Toast (`#f4f4f5` on `#09090b`) confirms playlist edits/additions and provides a `6000ms` `Hoàn tác` action on playlist deletion.

## Components

- **Full-Width Topbar & Global Nav** → `@apps/web/src/App.tsx`, `@apps/web/src/styles.css` — `56px` Desktop bar; `52px + safe-top` compact Mobile bar.
- **Spotify-Style "Thư viện" Sidebar & Mobile Library** → `@apps/web/src/App.tsx`, `@apps/web/src/components/PlaylistArtwork.tsx` — Desktop `76px` / `284–420px` / `expanded` grid with single-select chips; Mobile full-height view with `56×56` rows and list/grid switch.
- **Editorial Daily Mix Poster Cards** → `@apps/web/src/components/DailyMixesSection.tsx`, `@apps/web/src/components/dailyMixes.css` — 4-column Desktop / 2-column Mobile square posters with `SW MIX` badge, `01–04` color bar, dynamic artist line, and Play/Pause state.
- **Album & Discovery Cards** → `@apps/web/src/components/albums.css`, `@apps/web/src/components/discovery.css` — `1:1` full-bleed artwork with conditional `.is-yt-crop` and slide-up Play CTA.
- **Persistent PlayerBar & Floating Mini-Player** → `@apps/web/src/components/PlayerBar.tsx`, `@apps/web/src/components/SeekBar.tsx`, `@apps/web/src/components/NowPlayingSheet.tsx` — Desktop `82px` bar; Mobile `60px` Floating Mini-Player + `100dvh` `NowPlayingSheet`.
- **Unified Right Panel & Mobile Bottom Sheets** → `@apps/web/src/components/QueuePanel.tsx`, `@apps/web/src/components/AddToPlaylistPanel.tsx`, `@apps/web/src/components/SyncedLyricsView.tsx` — Desktop `76px`-header Bento panel; Mobile `86dvh` LIFO stacked bottom sheets.
- **`PlaylistEditDialog`** → `@apps/web/src/components/PlaylistEditDialog.tsx` — `524px` 2-column Desktop card; Spotify-style Mobile Bottom Sheet (`Hủy` / `Lưu` + `Xóa danh sách phát`).
- **Shimmer Skeletons** → `@apps/web/src/components/PageSkeletons.tsx`, `@apps/web/src/styles.css` — Geometry-matched `.sw-skeleton` placeholders for zero-CLS loading across routes and Library.
- **Dual Search Architecture** → `@apps/web/src/components/TopbarSearch.tsx`, `@apps/web/src/components/CommandPaletteSearch.tsx` — Persistent recent history in `TopbarSearch`; zero-history quick lookup in `Ctrl+K`.

## Do's and Don'ts

### Do:
- **Do** validate any `DESIGN.md` edits with `npx -y -p @google/design.md designmd lint DESIGN.md`.
- **Do** keep the production CSS bundle `< 26 kB` gzip (`< 125 kB` raw; target `<= 115 kB` raw after consolidation), edit existing rules in place, and run `npm run reports:audit` after changes.
- **Do** replace spinners and empty flash states with geometry-matched `.sw-skeleton` shimmer placeholders (`CLS = 0`).
- **Do** ensure mobile touch targets are `>= 44px` and mobile form inputs use `font-size: 16px` to prevent iOS Safari auto-zoom.
- **Do** wrap square artwork and YouTube thumbnails in `position: relative; aspect-ratio: 1 / 1; overflow: hidden` with conditional `.is-yt-crop` (`scale(1.36)` on `i.ytimg.com`).
- **Do** keep `PlayerBar` mounted on `/login` and `/register` (hidden via `.app-auth-screen`) so audio playback never drops.
- **Do** keep scrollbars globally hidden (`scrollbar-width: none`, `*::-webkit-scrollbar { display: none }`) without `scrollbar-gutter: stable`.

### Don't:
- **Don't** add tinted gradient washes or radial glows on `.main-stage::before` or `.right-panel-shell`, and never use cyan (`#22d3ee`) borders/bars on navigation chrome or text inputs.
- **Don't** use `filter: blur(...)` in panel/sheet animations or large scroll containers, and never animate `grid-template-columns` or `width: clamp(...)` directly in Chromium.
- **Don't** render full-screen spinners or fake placeholder lyrics during loading.
- **Don't** run byte-hunting scripts or blindly strip/merge unrelated CSS selectors across components.
- **Don't** modify `captureContextFor` in `apps/web/src/player/engine.ts` or change `analytics_allowed: false` for YouTube sources.