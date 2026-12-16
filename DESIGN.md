---
version: alpha
name: SW Music — Obsidian Glass 2.0
description: Dark-first Obsidian Glass 2.0 music streaming workspace built on a Unified Obsidian Canvas (#09090b) with 1px hairline structural dividers, Floating Glass Dock, Top Mode Switcher, Editorial Home, Ice Cyan playback telemetry, Be Vietnam Pro typography, Shimmer Skeleton loading, and 60fps interruptible motion.
colors:
  primary: "#ffffff"
  on-primary: "#09090b"
  secondary: "#22d3ee"
  on-secondary: "#09090b"
  tertiary: "#34d399"
  on-tertiary: "#09090b"
  surface-base: "#09090b"
  surface: "#09090b"
  surface-recessed: "#0c0c10"
  surface-panel: "#0c0c10"
  surface-card: "#14141b"
  surface-elevated: "#1e1e27"
  surface-dock: "#101016"
  surface-dialog: "#242429"
  surface-input: "#2c2c35"
  surface-light: "#f4f4f5"
  on-surface: "#f4f4f5"
  on-surface-secondary: "#a1a1aa"
  on-surface-muted: "#9494a0"
  on-light: "#09090b"
  danger: "#f87171"
  on-danger: "#09090b"
  control-surface: "#181820"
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
  dock: 18px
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
  playerbar-height: 80px
  dock-clearance: 116px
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
    width: 410px
  floating-glass-dock:
    backgroundColor: "{colors.surface-dock}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.dock}"
    height: 80px
  top-mode-switcher:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.on-surface-secondary}"
    typography: "{typography.label-md}"
    rounded: "{rounded.full}"
    height: 40px
  top-mode-switcher-active:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
  topbar-account-trigger:
    backgroundColor: "{colors.control-surface}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.full}"
    height: 38px
  input-search:
    backgroundColor: "{colors.surface-input}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.full}"
    height: 40px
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

# Design System: SW Music — Obsidian Glass 2.0

## Overview

**Creative North Star: "The Unified Obsidian Glass Listening Room"**

SW Music is a dark-first audiophile streaming workspace built around **architectural clarity and editorial storytelling**. Obsidian Glass 2.0 replaces segmented `#121216` Bento boxes and `#000000` gutters with a seamless **Unified Obsidian Canvas (`#09090b`)** articulated by crisp `1px` hairline structural dividers (`rgba(255, 255, 255, 0.07)`), a levitating **Floating Glass Dock** on Desktop, a segmented **Top Mode Switcher**, and an independent magazine-inspired **Editorial Home**. On Mobile (`<= 768px`), the same `#09090b` canvas transitions smoothly into a standalone-ready PWA with a LIFO Layered Sheet Stack.

**Key Characteristics:**
- **Unified Obsidian Canvas (`#09090b`)** with `1px` hairline structural dividers (`border-bottom` on `.topbar`, `border-right` on `.sidebar`, `border-left` on `.right-panel-shell`) and zero `8px` Bento gutter voids
- **Floating Glass Dock (`PlayerBar` Desktop `>= 769px`):** Inset `12px–16px` from viewport edges (`bottom: 12px`, `max-width: 1280px`, `18px` radius), frosted `rgba(16, 16, 22, 0.84)` surface with static `backdrop-filter: blur(14px) saturate(140%)` (never animated, with opaque `prefers-reduced-motion` fallback) and `108px–116px` bottom scroll clearance
- **Top Mode Switcher:** Segmented 5-mode pill bar in the Desktop Topbar surfacing SW Music's signature modes (`Khám phá · Album · Nghe chung · Sân khấu · Karaoke`) beside `TopbarSearch`
- **Editorial Home (`/`):** Replaces the Spotify-style `4×2` Quick-Pick grid with a **Horizontal Spotlight Hero** + slim quick-resume strip, **`16:10` Editorial Feature Collection Cards**, Daily Mix posters, and a **2-Column Compact Editorial Tracklist**
- **Controlled Adaptive Artwork Wash:** Soft ambient artwork tint at the top of `.main-stage` dissolving completely into `#09090b` within `300px–380px` — never bleeding into Sidebar, Right Panel, or Topbar
- High-contrast `#ffffff` / `#09090b` primary CTAs and surgical **Ice Cyan (`#22d3ee`)** playback telemetry (`< 5%` viewport area, never Spotify green `#1ed760`)
- Vietnamese-first typography in `Be Vietnam Pro` with `tabular-nums`, globally hidden scrollbars (`scrollbar-width: none`), and **Zero-CLS Shimmer Skeletons**

## Colors

The palette pairs deep obsidian carbon surfaces with crisp white primary actions and disciplined cyan, emerald, and coral semantic accents.

- **Primary (`#ffffff` / `on-primary: #09090b`):** Pure white for primary Play buttons, Spotlight Hero CTAs (`Nghe ngay`, `Phát tất cả`, `Bắt đầu phát`, `Lưu`, `Đăng nhập ngay`), and active filter chips. Never substitute Spotify green (`#1ed760`).
- **Secondary (`#22d3ee`):** Ice Cyan playback telemetry accent — restricted strictly to active Shuffle/Repeat/Panel indicator dots, Live Jam active telemetry dot in Top Mode Switcher, currently playing track highlight, synchronized `.sw-eq-bars` Equalizer bars, and SeekBar/Volume hover/scrub progress fill. Never used for navigation tab borders, active sidebar rows, or text-input focus rings.
- **Tertiary (`#34d399`):** Emerald confirmation accent used sparingly for added/synced states and save confirmations.
- **Danger (`#f87171`):** Soft coral reserved for destructive actions (`Xóa danh sách phát`, `Xóa khỏi danh sách`) and form validation errors.
- **Obsidian Neutral Surfaces (`#09090b` → `#0c0c10` → `#14141b` → `#1e1e27` → `#242429`):**
  - `surface-base` & `surface` (`#09090b`): Primary unified canvas, `.topbar`, `.main-stage`, and Mobile PWA shell.
  - `surface-recessed` & `surface-panel` (`#0c0c10`): Architectural rail background for `.sidebar` and `.right-panel-shell`, divided from `#09090b` by `1px` hairlines (`rgba(255, 255, 255, 0.07)`).
  - `surface-card` (`#14141b`) → `surface-elevated` (`#1e1e27`): Resting media/editorial cards, segmented switcher track, and interactive hover lift.
  - `surface-dock` (`#101016` / `--dock-bg: rgba(16, 16, 22, 0.84)`): Frosted Desktop Floating Glass Dock surface with `1px solid rgba(255, 255, 255, 0.11)` edge highlight.
  - `surface-dialog` (`#242429`) & `surface-input` (`#2c2c35`): Modal dialogs and search/form inputs.
- **Editorial Daily Mix Accents (4px bottom bar + numeric badge):** Mix 1 `#38bdf8`, Mix 2 `#a78bfa`, Mix 3 `#34d399`, Mix 4 `#fb7185`.
- **Library Pinned Artwork Gradients:** `Bài hát yêu thích` uses `#4f46e5 → #818cf8 → #c7d2fe` with a solid white heart; `Thư viện cục bộ` uses `#0f766e → #14b8a6 → #99f6e4` with a bold white library icon; `Karaoke Studio` (Mobile Library pin) uses `#1e1b4b → #0e7490 → #67e8f9` with a bold white microphone icon; empty playlists use `#282834 → #1b1b24`.
- **Shimmer Skeleton Surfaces:** Base `#14141b` / `#18181f` with directional highlight sweep `#242430` for zero-CLS loading states.
- **Accessible Muted Labels (`#9494a0` on `#09090b` / `#0c0c10`):** Guarantees `>= 6.4:1` contrast (exceeding WCAG AA `4.5:1`) for subtitles, timestamps, and table column headers.
- **Light Notification Surface (`#f4f4f5` / `on-light: #09090b`):** Inverted crisp pill surface for Toast notifications centered at `bottom: 104px` above the Desktop Floating Glass Dock (and `calc(134px + env(safe-area-inset-bottom))` above the Mobile Mini-Player).

**The Controlled Adaptive Artwork Wash & Cyan Restraint Rule.** Extracted artwork color washes (`--adaptive-rgb`, normalized to HSL saturation `28%–52%`, lightness `20%–32%`, WCAG `>= 7:1` against `#ffffff`, with an 8-tone Obsidian CORS fallback palette) are permitted ONLY at the top of `.main-stage` (Editorial Spotlight Hero on `/`, and Hero of `/album/:id`, `/artist/:slug`, `/playlists`, `/favorites`, `/library`), dissolving completely into `#09090b` within `300px–380px`. Never bleed color into `.sidebar`, `.right-panel-shell`, or `.topbar`. Keep `secondary` (`#22d3ee`) under 5% of screen area; never apply cyan borders/bars to navigation tabs or text inputs (input focus uses translucent white `rgba(255, 255, 255, 0.28–0.36)`).

**The Autofill Integrity Rule.** Always preserve `:is(:autofill, :-webkit-autofill)` dark overrides so browser credential autofill never paints light-blue or yellow backgrounds over dark inputs.

## Typography

- **Display & UI Font:** `Be Vietnam Pro`, falling back to `-apple-system, BlinkMacSystemFont, sans-serif`.
- **Character:** Clean geometric neo-grotesque with native Vietnamese diacritic clarity at compact `12px–14px` densities and strong `800` editorial display presence for Spotlight Heroes.

### Hierarchy
- **Display Hero (`800`, `40px` / `clamp(24px, 3.2vw, 42px)`, line-height `1.08`, tracking `-0.03em`):** Home Editorial Spotlight Hero titles, Playlist/Album/Artist Hero titles.
- **Headline Large (`800`, `32px`, line-height `1.15`, tracking `-0.03em`):** Page section headers (`/albums`, `/favorites`, `/search`).
- **Headline Medium (`700`, `22px`, line-height `1.25`, tracking `-0.02em`):** Editorial shelf headings, Mobile Library header, dialog headers.
- **Title Medium (`700`, `15px`, line-height `1.3`):** `16:10` Feature Card titles, album card titles, track row titles, library rows, and panel headers.
- **Body Medium (`400`, `14px`, line-height `1.55`):** Editorial blurbs, descriptions, empty states; synced lyrics scale up to `21px` bold on Mobile for effortless reading.
- **Label Caps (`700`, `11.5px`, letter-spacing `0.05em`, uppercase):** Editorial eyebrows (`TIÊU ĐIỂM HÔM NAY`, `ĐANG NGHE`, `BỘ SƯU TẬP CHỌN LỌC`), `SW MIX` badge, and table headers (`TIÊU ĐỀ`, `NGHỆ SĨ`, `THỜI LƯỢNG`).

**The Tabular Timing Rule.** Every track index (`01–10`, `#`), duration, scrubber timestamp, playlist count, release year, Daily Mix index (`01–04`), and analytics KPI must declare `font-variant-numeric: tabular-nums`.

## Layout

### Desktop Unified Obsidian Canvas (`>= 769px`)
A seamless `100dvh` `#09090b` workspace (`padding: 0; gap: 0; grid-template-rows: 56px minmax(0, 1fr);`) articulated by `1px` `rgba(255, 255, 255, 0.07)` hairline structural dividers, with the **Floating Glass Dock** levitating cleanly above the bottom edge.

- **Full-Width Hairline Topbar (`56px`, `border-bottom: 1px solid var(--border-hairline)`):**
  - Left: Brand mark + history back/forward circular buttons.
  - Center: **Top Mode Switcher** segmented 5-mode pill bar (`Khám phá` · `Album` · `Nghe chung` with `#22d3ee` live room dot · `Sân khấu` Cinema Stage trigger · `Karaoke` `/karaoke` Studio route) paired beside `TopbarSearch`. Below `1220px` (and down to `769px`), secondary mode labels compact gracefully to icons so `TopbarSearch` and `.account-trigger` maintain `0px` horizontal overflow across `769px–1440px+`.
  - Right: Settings button + `.account-trigger` (`38px`) pill.
- **Left "Thư viện" Architectural Rail (`#0c0c10`, `border-right: 1px solid var(--border-hairline)`):** Zero outer border-radius or gutter margin; `padding-bottom: 112px` on `.sidebar-playlists` clears the Floating Glass Dock. Preserves all 3 persisted modes (`sw_sidebar_state_v1`):
  - `collapsed`: `76px` centered icon rail (`48×48` artwork tiles).
  - `default`: **`284px` min & default width**, drag-resizable **`284px–420px`** (dragging `< 230px` snaps directly to `collapsed`; double-click resets to `284px`). Single-select filter chips (`Playlist`, `Yêu thích`, `Cục bộ`), sort toggle (`Gần đây` / `Tên A–Z`), inline search, and pinned routes (`Bài hát yêu thích`, `Thư viện cục bộ`).
  - `expanded` (`>= 1024px`): `min(620px, 50vw)` grid (`repeat(auto-fill, minmax(148px, 1fr))`). On `< 1600px`, expanding the sidebar closes the right panel (and vice versa).
- **Center Main Stage (`#09090b`, `#main` with `padding: 0 28px 116px`):**
  - **Editorial Home (`/`):** Structured in 3 distinct magazine tiers over a `360px` top adaptive artwork wash:
    1. **Editorial Spotlight Hero:** Horizontal 2-column showcase with large square `CrossfadeArtwork` on the left, editorial eyebrow (`TIÊU ĐIỂM HÔM NAY` / `ĐANG NGHE`), `Display Hero` title, artist/release metadata, `#ffffff` **Nghe ngay** / **Tạm dừng** primary pill CTA + secondary album action on the right, and a slim 3–4 chip **Nghe tiếp nhanh** strip along the foot (replacing Spotify's `4×2` Quick-Pick grid).
    2. **`16:10` Editorial Feature Collection Cards & Daily Mixes:** Landscape `16:10` feature cards with bottom dark gradient scrims (`>= 7:1` text contrast), content-type badges, and hover circular `#ffffff` Play CTAs paired with the 4-column Daily Mixes shelf to break `1:1` square-wall monotony.
    3. **Compact Editorial Tracklist & Personalized Shelves:** Lead tracklist rendered as a dense 2-column table on Desktop (1-column on Mobile) with `tabular-nums` indices & durations, synchronized `.sw-eq-bars` Equalizer, quick play, and `Đổi gợi ý` (`rerollShelf`), followed by horizontal carousels with floating `36×36` `‹`/`›` scroll arrows.
  - **Detail Pages (`/album/:id`, `/artist/:slug`, `/playlists`, `/favorites`, `/library`):** Pair a `350px` adaptive Hero wash dissolving into `#09090b` with a `64px` `IntersectionObserver`-driven frosted `StickyScrollHeader` and `top: 64px` sticky table column headers.
- **Unified Right Panel Rail (`#0c0c10`, `border-left: 1px solid var(--border-hairline)` when open):** Hosts the LIFO panel stack (`now-playing` | `queue` | `lyrics` | `playlist-add` | `jam`) at `--right-panel-width` (`350px–410px`), with `min-height: 76px` headers, `←` back button when stack depth `>= 2`, `×` to close all, `inert` when closed, and `112px` bottom scroll padding to clear the Floating Glass Dock.
- **Floating Glass Dock (`PlayerBar` Desktop `>= 769px`):** Fixed floating dock (`bottom: 12px`, horizontal inset `16px`, `max-width: 1280px`, `height: 80px`, `border-radius: 18px`), styled with `var(--dock-bg)` (`rgba(16, 16, 22, 0.84)`), `1px solid rgba(255, 255, 255, 0.11)` glass border, `0 18px 42px rgba(0, 0, 0, 0.62)` shadow, and static `backdrop-filter: blur(14px) saturate(140%)`. Mounted outside `<Routes>` so mode and route transitions never interrupt audio.

### Mobile App Shell & PWA (`<= 768px`, `390×844` baseline)
- Single-column `#09090b` layout using `100dvh`, `1px` `var(--border-hairline)` dividers, and `env(safe-area-inset-top/bottom)` (`viewport-fit=cover`, `display: standalone` PWA manifest).
- **Topbar (`52px + safe-top`):** Left brand mark; right Search, Settings, and `36px` circular account trigger (`>= 44px` hit targets).
- **Floating Mini-Player (`60px`, adaptive `--mini-rgb` wash over `#14141b`, `10px` radius, `1px` hairline border):** Floats immediately above the Bottom Nav when a track is active, with `42×42` artwork, horizontal swipe-to-skip gesture, tappable track metadata, `44×44` Favorite & Play/Pause buttons, and a `2px` `scaleX` bottom progress line.
- **Fixed Bottom Nav (`58px + safe-bottom`):** 4 equal tabs (`Khám phá`, `Tìm kiếm`, `Album`, `Thư viện`) over `rgba(9, 9, 11, 0.96)` with `1px` top hairline. Tapping `Thư viện` opens the full-height `#09090b` Mobile Library view (`#mobile-library-sheet`) with `56×56` rows, pinned routes (`Bài hát yêu thích`, `Thư viện cục bộ`, `Karaoke Studio`), list/grid toggle, search, and `+` button.
- **LIFO Layered Sheet Stack (`mobileSheetStack`):** `NowPlayingSheet` (`100dvh` full-bleed `--sheet-rgb` over `#09090b`), `QueuePanel` (`86dvh`), `SyncedLyricsView` (`86dvh`), `AddToPlaylistPanel`, and `JamPanel` stack cleanly with `data-stack-depth` push-back.
- **Authentication Routes (`/login`, `/register`):** Full-screen centered `.app-auth-screen` on `#09090b` hiding Topbar, Sidebar, and Floating Glass Dock via CSS without unmounting the audio engine.

## Elevation & Depth

Depth is established through **architectural `1px` hairlines on `#09090b`, tonal steps (`#09090b` → `#0c0c10` → `#14141b` → `#1e1e27`), and two static frosted-glass chrome planes**.

- **Level 0 — Unified Obsidian Canvas (`#09090b`):** Primary stage floor, Topbar, and Mobile PWA shell.
- **Level 1 — Recessed Architectural Rails (`#0c0c10` + `1px` `rgba(255, 255, 255, 0.07)` hairline):** Desktop `.sidebar` and `.right-panel-shell`.
- **Level 2 — Editorial & Media Cards (`#14141b` → `#1e1e27`):** Editorial Spotlight Hero surface, `16:10` Feature Cards, `NowPlayingPanel` cards, active library rows, and `#16161c` Mobile Bottom Sheets (`20px 20px 0 0`). Square album, Daily Mix, and shelf cards rest cleanly on `#09090b` with physical artwork shadows (`0 10px 26px rgba(0, 0, 0, 0.52)`) and lift to `#181820` on hover.
- **Level 3 — Floating Glass Dock & Overlays (`rgba(16, 16, 22, 0.84)`, `#1c1c22`, `#242429`):** Desktop `PlayerBar` Floating Glass Dock (`0 18px 42px rgba(0, 0, 0, 0.62)`), context menus, Command Palette, and `PlaylistEditDialog`.

**The Static Glass & Clean Backdrop Rule.** Modal dialogs and mobile sheet backdrops use clean dim scrims (`rgba(0, 0, 0, 0.56–0.68)`) without animated blur. Static `backdrop-filter` is permitted strictly on two persistent chrome elements — the fixed Desktop **Floating Glass Dock** (`blur(14px) saturate(140%)`) and the `64px` **`StickyScrollHeader`** (`blur(12px) saturate(135%)`) — never animated, and reset to opaque dark surfaces under `@media (prefers-reduced-motion: reduce)` and `@media (prefers-reduced-transparency: reduce)`.

## Shapes

- **Floating Glass Dock (`18px`):** Desktop `PlayerBar` rounded floating capsule (`inset: auto 16px 12px`).
- **Pills (`999px`):** Primary/secondary CTAs, Top Mode Switcher container and active segment pills, `TopbarSearch`, `.account-trigger`, filter chips, quick-resume chips, and Toast notices.
- **Circles (`50%`):** History nav buttons, Sidebar `+` button, circular Play overlays (`40px–44px`), Mobile `NowPlayingSheet` Play button (`60px`), and close buttons (`32px–44px`).
- **Editorial & Media Cards (`10px–20px`):** `14px` for Spotlight Hero artwork and `16:10` Editorial Feature Cards; `10px–12px` for album cards, Daily Mix posters, Floating Mini-Player, and `PlaylistEditDialog`; `16px` for `CommandPalette`; `20px 20px 0 0` for Mobile Bottom Sheets.
- **Aspect Ratios (`16:10` & `1:1`):** `16 / 10` landscape cards for Featured Editorial Collections to contrast with `1 / 1` album/track covers. Conditional `.is-yt-crop` (`scale(1.36)`) removes letterboxing on `i.ytimg.com` 4:3 thumbnails.

## Motion & Micro-interaction

Motion follows **60fps compositor-first, interruptible CSS transitions** tuned to `--ease: cubic-bezier(0.22, 1, 0.36, 1)` with zero animated `filter` or `backdrop-filter`.

- **Desktop Right Panel & Sidebar:** `.right-panel-shell` declares `overflow: hidden; contain: layout paint;` (`220ms` open / `170ms` close) with fixed-width `.right-panel-inner`. Stacked `.desktop-panel-layer` panels slide in `translate3d(24px, 0, 0) → 0` (`240ms var(--ease)`), push underlying layers to `translate3d(-14px, 0, 0) scale(0.965)` (`opacity: 0.36`), and slide out `translate3d(20px, 0, 0)` (`200ms`) on pop. Sidebar drag sets `data-resizing="true"` (`transition: none !important`) and updates `--sidebar-w` via `requestAnimationFrame`.
- **Mobile Layered Sheet Stack (`data-stack-depth`):** Entering sheets slide `translate3d(0, 100%, 0) → 0` (`280ms var(--ease)`); exiting sheets slide back down (`220ms`) before unmounting. Underlying sheets shift cleanly to `depth=1` (`scale(0.955) translate3d(0, 8px, 0)`) and `depth=2+` (`scale(0.92) translate3d(0, 16px, 0)`).
- **Tactile Press & Editorial Hover:** Circular Play buttons scale `1.05` on hover and `0.94` on `:active` (`120ms var(--ease)`); Heart toggles bounce `1 → 1.22 → 1` (`260ms`). Track rows and Compact Editorial Tracklist rows swap `#` / `.sw-eq-bars` `↔ ▶` without shifting text. `16:10` Editorial Feature Cards, Album cards, and Daily Mix cards reveal their `#ffffff` circular Play CTA smoothly on hover/focus-within.
- **60fps Playback Telemetry:** SeekBar & Volume rest in `#ffffff` with hidden thumb (`scale(0.4)`) and shift to Ice Cyan `#22d3ee` with a `12px` pop-in thumb (`140ms var(--ease)`) on hover/focus/scrub. `CrossfadeArtwork` fades covers (`220ms ease-out`). `MarqueeText` measures overflow via `ResizeObserver`. Top-level routes cross-fade via `180ms` `.route-stage-enter`. Synchronized 4-bar `.sw-eq-bars` animate `scaleY` when playing and freeze on Pause.
- **Shimmer Skeletons (Zero-CLS Loading):** `.sw-skeleton` runs a smooth GPU `translate3d` shimmer sweep during route chunk loading, session hydration, and async fetches.
- **Reduced Motion Integrity:** Under `@media (prefers-reduced-motion: reduce)`, all `translate`, `scale`, marquee, equalizer bounce, shimmer, and keyframe animations are disabled, and static `backdrop-filter` on Floating Glass Dock and `StickyScrollHeader` falls back to solid dark surfaces.

## Voice & Content Strategy

- **Language & Tone:** Natural, concise editorial Vietnamese (`vi`); calm, knowledgeable, and direct — avoid hype clichés or fake placeholder lyrics.
- **Capitalization:** Sentence case across buttons, menus, forms, and empty states; uppercase strictly for editorial eyebrows (`TIÊU ĐIỂM HÔM NAY`, `ĐANG NGHE`, `BỘ SƯU TẬP CHỌN LỌC`), `DANH SÁCH PHÁT`, `SW MIX`, and table headers (`TIÊU ĐỀ`, `NGHỆ SĨ`, `THỜI LƯỢNG`).
- **Canonical Terminology:** `Khám phá`, `Album`, `Nghe chung`, `Sân khấu`, `Karaoke`, `Thư viện`, `Danh sách phát`, `Hàng đợi`, `Lời bài hát`, `Yêu thích`, `Hoàn tác`.
- **Action Labels:** Outcome-oriented verb phrases (`Nghe ngay`, `Tạm dừng`, `Phát tất cả`, `Xem album`, `Đổi gợi ý`, `Thêm bài`, `Lưu`, `Hủy`, `Xóa danh sách phát`, `Đăng nhập ngay`).
- **Feedback States:** Light-theme single-line Toast (`#f4f4f5` on `#09090b`) floated at `bottom: 104px` confirms playlist edits/additions and provides a `6000ms` `Hoàn tác` action on deletion.

## Components

- **Hairline Topbar & Top Mode Switcher** → `@apps/web/src/App.tsx`, `@apps/web/src/styles.css` — `56px` Desktop bar with segmented 5-mode pill switcher (`Khám phá · Album · Nghe chung · Sân khấu · Karaoke`) beside `TopbarSearch`; `52px + safe-top` Mobile bar.
- **Architectural "Thư viện" Sidebar & Mobile Library** → `@apps/web/src/App.tsx`, `@apps/web/src/components/PlaylistArtwork.tsx` — Desktop `#0c0c10` `1px`-divided rail (`76px` / `284–420px` / `expanded` grid) with `112px` dock clearance; Mobile `#09090b` full-height tab view with pinned `Bài hát yêu thích`, `Thư viện cục bộ`, and `Karaoke Studio` entries.
- **Editorial Home (Spotlight Hero, `16:10` Feature Cards & Compact Tracklist)** → `@apps/web/src/components/DiscoveryView.tsx`, `@apps/web/src/components/discovery.css` — 3-tier magazine home replacing Spotify's `4×2` Quick-Pick grid.
- **Editorial Daily Mix Poster Cards** → `@apps/web/src/components/DailyMixesSection.tsx`, `@apps/web/src/components/dailyMixes.css` — 4-column Desktop / 2-column Mobile posters with `SW MIX` badge, `01–04` color bar, dynamic artist line, and Play/Pause state.
- **Floating Glass Dock & Mobile Mini-Player** → `@apps/web/src/components/PlayerBar.tsx`, `@apps/web/src/components/SeekBar.tsx`, `@apps/web/src/components/NowPlayingSheet.tsx` — Desktop `18px`-rounded frosted dock (`blur(14px) saturate(140%)`, `bottom: 12px`); Mobile `60px` Floating Mini-Player + `100dvh` `NowPlayingSheet`.
- **Adaptive Artwork Color & Sticky Scroll Header** → `@apps/web/src/player/artworkColor.ts`, `@apps/web/src/components/StickyScrollHeader.tsx` — CORS-safe canvas sampler with 8-tone Obsidian fallback dissolving into `#09090b` and `IntersectionObserver` `64px` sticky header.
- **Desktop Now Playing View & Micro-Interaction Primitives** → `@apps/web/src/components/NowPlayingPanel.tsx`, `@apps/web/src/components/CrossfadeArtwork.tsx`, `@apps/web/src/components/MarqueeText.tsx`, `@apps/web/src/components/EqualizerBars.tsx` — LIFO `Đang phát` panel, `220ms` artwork crossfade, `ResizeObserver` marquee, and Play/Pause-synced 4-bar Equalizer.
- **Unified Right Panel & Mobile Bottom Sheets** → `@apps/web/src/components/QueuePanel.tsx`, `@apps/web/src/components/AddToPlaylistPanel.tsx`, `@apps/web/src/components/SyncedLyricsView.tsx` — Desktop `#0c0c10` hairline-divided LIFO panel; Mobile `86dvh` LIFO stacked bottom sheets.
- **`PlaylistEditDialog`** → `@apps/web/src/components/PlaylistEditDialog.tsx` — `524px` 2-column Desktop card; Mobile Bottom Sheet (`Hủy` / `Lưu` + `Xóa danh sách phát`).
- **Shimmer Skeletons** → `@apps/web/src/components/PageSkeletons.tsx`, `@apps/web/src/styles.css` — Geometry-matched `.sw-skeleton` placeholders (`CLS = 0`).
- **Dual Search Architecture** → `@apps/web/src/components/TopbarSearch.tsx`, `@apps/web/src/components/CommandPaletteSearch.tsx` — Persistent recent history in `TopbarSearch`; zero-history quick lookup in `Ctrl+K`.
- **Artist Hub (`/artist/:slug`)** → `@apps/web/src/components/ArtistPage.tsx`, `@apps/web/src/components/artist.css`, `@apps/web/src/player/artistDirectory.ts` — Lazy-loaded artist profile with adaptive top Hero wash, `StickyScrollHeader`, Top 5 expandable tracks, discography, and related artists.
- **Fullscreen Cinema Stage (`F`) & Document PiP** → `@apps/web/src/components/CinemaStage.tsx`, `@apps/web/src/components/cinemaStage.css`, `@apps/web/src/components/DocumentPipPlayer.tsx` — Lazy-loaded 2-column Hi-Fi stage and synchronous-gesture floating `360×184` Document Picture-in-Picture window.
- **SW Live Jam (`JamPanel` & `/jam/:code`)** → `@apps/web/src/components/JamPanel.tsx`, `@apps/web/src/components/jam.css`, `@apps/web/src/player/jamClient.ts` — Lazy-loaded multi-device listening room over Fastify SSE with Top Mode Switcher telemetry dot.
- **Lyric Card Studio (`ShareStudioModal`)** → `@apps/web/src/components/ShareStudioModal.tsx`, `@apps/web/src/components/shareStudio.css`, `@apps/api/src/artworkProxy.ts` — Lazy-loaded `<dialog>` exporting CORS-clean `1080×1350` PNG lyric/spotlight posters.
- **Karaoke Studio (`/karaoke`)** → `@apps/web/src/components/KaraokeStudioView.tsx`, `@apps/web/src/components/karaokeStudio.css`, `@apps/web/src/player/karaokeAudioEngine.ts`, `@apps/web/public/worklets/karaoke-pitch-processor.js` — Lazy-loaded 2-mode Karaoke workspace pairing a user-gesture-deferred Web Audio `AudioWorklet` pitch-shifting (`-6..+6` semitones, tempo-preserving) & stereo vocal-cut studio with LRC offset calibration (`-2.0s..+2.0s`) and a public YouTube Video Karaoke stage with two-way `postMessage` playback pause isolation, surfaced via the Desktop Top Mode Switcher and a pinned entry in Mobile Library.

## Do's and Don'ts

### Do:
- **Do** validate any `DESIGN.md` edits with `npx -y -p @google/design.md designmd lint DESIGN.md`.
- **Do** enforce strict bundle budgets: Main CSS **`<= 113.00 kB` raw (`< 24.20 kB` gzip)** and Main JS **`< 500 kB`**; replace obsolete Bento/Quick-Pick CSS rules in place rather than layering overrides, and run `npm run reports:audit`.
- **Do** maintain `108px–116px` `padding-bottom` on Desktop scrollports (`#main`, `.sidebar-playlists`, Right Panel scroll containers) so the Floating Glass Dock never obscures the last row.
- **Do** replace spinners and empty flash states with geometry-matched `.sw-skeleton` shimmer placeholders (`CLS = 0`).
- **Do** ensure mobile touch targets are `>= 44px` and mobile form inputs use `font-size: 16px` to prevent iOS Safari auto-zoom.
- **Do** keep `PlayerBar` mounted outside `<Routes>` and hidden via `.app-auth-screen` on `/login` and `/register` so audio playback never drops.
- **Do** keep scrollbars globally hidden (`scrollbar-width: none`, `*::-webkit-scrollbar { display: none }`) without `scrollbar-gutter: stable`.

### Don't:
- **Don't** reintroduce `#000000` `8px` Bento gutters, floating `#121216` outer stage boxes, or Spotify's `4×2` Quick-Pick grid.
- **Don't** bleed adaptive artwork washes into `.sidebar`, `.right-panel-shell`, or `.topbar`, never use Spotify green (`#1ed760`), and never apply cyan (`#22d3ee`) borders/bars to navigation tabs or text inputs.
- **Don't** animate `backdrop-filter` or `filter: blur(...)` on panels, sheets, or the Floating Glass Dock, and always drop glass blur to solid dark surfaces under `prefers-reduced-motion: reduce`.
- **Don't** render full-screen spinners, dead/placeholder feature buttons, or fake placeholder lyrics.
- **Don't** modify `apps/web/src/player/engine.ts` or `apps/web/src/data/openCatalogData.ts`, or change `analytics_allowed: false` / `streamable: false` for YouTube sources.
