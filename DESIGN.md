---
version: alpha
name: SW Music — Obsidian Glass
description: Dark-first Obsidian Glass music streaming workspace with Ice Cyan telemetry accents, Be Vietnam Pro typography, and fluid directional choreography.
colors:
  primary: "#ffffff"
  on-primary: "#09090b"
  secondary: "#22d3ee"
  on-secondary: "#09090b"
  tertiary: "#34d399"
  on-tertiary: "#09090b"
  surface: "#111116"
  surface-base: "#000000"
  surface-recessed: "#111116"
  surface-panel: "#111116"
  surface-card: "#17171e"
  surface-elevated: "#20202a"
  surface-dialog: "#242429"
  surface-input: "#33333a"
  surface-light: "#f4f4f5"
  on-surface: "#f4f4f5"
  on-surface-secondary: "#a1a1aa"
  on-surface-muted: "#9494a0"
  on-light: "#09090b"
  danger: "#f87171"
  on-danger: "#09090b"
  control-surface: "#1c1c21"
typography:
  display-hero:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 40px
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: -0.028em
  headline-lg:
    fontFamily: "Be Vietnam Pro, -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 32px
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: -0.025em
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
  sidebar-default: 280px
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
    width: 280px
  right-panel-shell:
    backgroundColor: "{colors.surface-panel}"
    textColor: "{colors.on-surface}"
    width: 430px
  topbar-account-trigger:
    backgroundColor: "{colors.control-surface}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.full}"
    height: 36px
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

SW Music is a dark-first music listening workspace built around **content-first darkness**: near-black obsidian surfaces step back so album artwork, playlist mosaics, and synced lyrics hold visual priority. Inspired by Spotify's tactile pill-and-circle geometry and Linear's crisp hairline structure, the UI pairs high-contrast monochrome white CTAs with restrained Ice Cyan indicators for active playback state.

Every listening route preserves uninterrupted spatial anchoring: a resizable left library rail, a focused center canvas, a unified right utility rail (`Queue`, `Lyrics`, `Add to Playlist`), and a persistent bottom `PlayerBar`.

**Key Characteristics:**
- Near-black obsidian canvas (`surface-base`) with stepped tonal containers (`surface-recessed`, `surface`, `surface-panel`, `surface-elevated`)
- High-contrast white pill CTAs (`primary` on `on-primary`) so album art and playback indicators carry color
- Ice Cyan (`secondary`) reserved strictly for active playback indicators, active nav bars, and focus dots — never decorative gradients or text-input borders
- Vietnamese-first typography set in `Be Vietnam Pro` with `tabular-nums` alignment for all durations and metrics
- Tactile pill (`999px`) controls paired with soft `8px–12px` card and thumbnail geometry

## Colors

The palette relies on deep carbon neutrals with surgical cyan, emerald, and coral semantic highlights.

- **Primary (`#ffffff` / `on-primary: #09090b`):** Pure crisp white used for primary pill CTAs (`Phát tất cả`, `Bắt đầu phát`, `Lưu`, `Đăng nhập ngay`) to maximize contrast without neon glare.
- **Secondary (`#22d3ee`):** Ice Cyan active telemetry accent — used only for the active sidebar indicator bar, active Shuffle/Repeat dots, active progress hover fill, and subtle top radial tint in `QueuePanel`.
- **Tertiary (`#34d399`):** Emerald confirmation accent used sparingly for added/synced states and positive status indicators.
- **Danger (`#f87171`):** Soft coral reserved for destructive menu items (`Xóa danh sách phát`, `Xóa khỏi danh sách`) and form validation errors.
- **Neutral Surfaces (`#000000` → `#111116` → `#17171e` → `#20202a` → `#242429`):** True black `#000000` Bento frame gutter (`8px`) separating three `12px`-rounded `#111116` floating cards (`.sidebar`, `.main-stage`, `.right-panel-shell`), `#17171e` resting cards lifting to `#20202a` on hover, and `#242429` modal cards with `#33333a` inputs.
- **Accessible Muted Labels (`#9494a0` on `#111116`):** Guarantees `>= 4.5:1` WCAG AA contrast for artist subtitles, timestamps, and table column headers.
- **Light Notification Surface (`#f4f4f5` / `on-light: #09090b`):** Inverted crisp pill surface for Toast notifications centered above the `PlayerBar`, ensuring immediate visibility without blocking playback.

**The Ice Cyan Restraint Rule.** Keep `secondary` (`#22d3ee`) under 5% of screen area. Never apply cyan focus borders to text inputs, search bars, or textarea fields; input focus uses crisp translucent white (`rgba(255, 255, 255, 0.28–0.36)`).

**The Autofill Integrity Rule.** Always preserve `-webkit-autofill` shadow/text overrides on dark inputs so browser credential autofill never paints jarring light-blue or yellow rectangles over dark surfaces.

## Typography

- **Display & UI Font:** `Be Vietnam Pro`, falling back to `-apple-system, BlinkMacSystemFont, sans-serif`.
- **Character:** Clean geometric neo-grotesque with native Vietnamese diacritic clarity at compact `12px–14px` densities and strong `800` weight presence for playlist and album heroes.

### Hierarchy
- **Display Hero (`800`, `40px` / `clamp(26px, 3.6vw, 44px)`, line-height `1.08`, tracking `-0.028em`):** Playlist Hero title and greeting headers.
- **Headline Large (`800`, `32px`, line-height `1.15`, tracking `-0.025em`):** Page section headers (`/albums`, `/favorites`, `/search`).
- **Headline Medium (`700`, `22px`, line-height `1.25`, tracking `-0.02em`):** Shelf headings, dialog headers (`Sửa thông tin chi tiết`).
- **Title Medium (`700`, `15px`, line-height `1.3`):** Album card titles, track row titles, queue section headings.
- **Body Medium (`400`, `14px`, line-height `1.55`):** Descriptions, empty states, lyrics lines.
- **Label Caps (`700`, `11.5px`, letter-spacing `0.05em`, uppercase):** Table headers (`TIÊU ĐỀ`, `NGHỆ SĨ`, `THỜI LƯỢNG`), `DANH SÁCH PHÁT` eyebrow, and queue subsection headers.

**The Tabular Timing Rule.** Every track duration, scrubber timestamp, playlist track count, and analytics KPI must declare `font-variant-numeric: tabular-nums` so counters never jitter horizontally during playback.

## Layout

SW Music uses a **Floating Obsidian Bento AppShell** on desktop (`>= 769px`): a `#000000` outer canvas (`padding: 8px 8px 0; row-gap: 8px;`) hosting a full-width `56px` Topbar row, three `12px`-rounded `#111116` floating cards (`.sidebar`, `.main-stage`, `.right-panel-shell`) in Row 2, and a persistent `82px` `PlayerBar` in Row 3.

- **Full-Width Topbar (Row 1, `56px`):** Brand mark + compact history back/forward buttons on the left, pill `TopbarSearch` centered, and Settings + `.account-trigger` pill on the right.
- **Left Sidebar Card (Column 1, Row 2):** `12px` radius `#111116` floating card supporting 3 persisted modes (`sw_sidebar_state_v1`):
  - `collapsed`: `76px` icon-only rail with `48px × 48px` square playlist covers.
  - `default`: `280px` default width, freely drag-resizable between `240px` and `420px` (dragging below `160px` snaps to `collapsed`; double-clicking resets to `280px`).
  - `expanded` (`>= 1024px`): `580px` (`max-width: 46vw`) converting top navigation into a horizontal pill chip strip (`flex-wrap: wrap; gap: 6px;`) and personal playlists into a responsive cover grid with 2-line titles. On viewports `< 1600px`, expanding the sidebar automatically closes the right panel (and opening the right panel collapses an expanded sidebar to `default`) to protect center stage legibility.
- **Center Main Stage Card (Column 2, Row 2):** `12px` radius `#111116` floating card (`contain: layout style;`) with `24px 28px` stage padding, `32px` shelf rhythm, and an atmospheric top-edge gradient wash on `Discovery`, `Album Detail`, `Favorites`, and `Playlists`.
- **Unified Right Panel Card (Column 3, Row 2):** Single mutually-exclusive `12px` radius `#111116` floating card (`RightPanelMode = 'none' | 'queue' | 'lyrics' | 'playlist-add'`) at `--right-panel-width` (`clamp(370px, 28vw, 430px)` on `>= 1200px`, `350px` on `900px–1199px`). Below `900px`, converts to a right-edge slide-over drawer (`min(400px, 92vw)`, `100vw` on `<= 480px`) with subtle backdrop scrim.
- **Authentication Routes (`/login`, `/register`):** Full-screen centered layout (`.app-auth-screen`) hiding chrome and `PlayerBar` via CSS while keeping the audio engine mounted so playback continues seamlessly.
- **Mobile (`<= 768px`):** Single-column layout with `56px` topbar, `64px` compact mini-player, and fixed `58px` bottom navigation bar.

## Elevation & Depth

Depth is expressed through **true-black `#000000` Bento separation, `#111116` floating cards, and hairline glass borders** rather than heavy drop shadows on every card.

- **Level 0 — Bento Gutter Void (`#000000`):** Outer application frame (`8px` gaps) and persistent `82px` `PlayerBar` ground.
- **Level 1 — Floating Stage Cards (`#111116`):** `.sidebar`, `.main-stage`, and `.right-panel-shell` with `12px` corners and `1px solid rgba(255, 255, 255, 0.06)` hairlines.
- **Level 2 — Content Cards & Interactive Surfaces (`#17171e` → `#20202a`):** Album cards, Daily Mixes, and Discovery cards resting at `#17171e` (`10px` radius) and lifting cleanly to `#1c1c24` / `#20202a` on hover with a slide-up circular Play CTA.
- **Level 3 — Floating Overlays (`#1c1c22`, `#242429`):** Context menus (`box-shadow: 0 18px 48px rgba(0, 0, 0, 0.72)`), Command Palette, and `PlaylistEditDialog` (`#242429`, `0 24px 60px rgba(0, 0, 0, 0.65)` over clean `rgba(0, 0, 0, 0.68)` backdrop without full-screen blur).

**The Clean Backdrop Rule.** Modal dialogs for playlist editing use a clean `rgba(0, 0, 0, 0.68)` dim scrim without `backdrop-filter: blur()` so the background never looks muddy or smeared.

## Shapes

- **Pills (`999px`):** Primary CTAs, secondary action buttons, `.account-trigger`, filter tabs, `.discovery-filter-pill`, Toast pills, and the `Danh sách / Thu gọn` segmented switch.
- **Circles (`50%`):** Circular play overlays, `+` / `✓` quick-add buttons (`32px × 32px`), avatar badges (`24px × 24px`), and dialog close buttons (`32px × 32px`).
- **Cards & Dialogs (`10px–16px`):** `10px` for album cards, square cover containers, and queue rows; `12px` for `PlaylistEditDialog` and discovery cards; `16px` for `CommandPalette` and large hero sections.
- **Thumbnails & Form Fields (`6px–8px`):** `8px` for `48px–52px` track artwork thumbnails; `6px` for Spotify-style dialog inputs (`#33333a`) and compact playlist rows.
- **YouTube Artwork Crop (`.is-yt-crop`):** YouTube `hqdefault.jpg` thumbnails are scaled `1.35x` (`object-fit: cover`) inside `overflow: hidden` `1:1` containers to eliminate black 4:3 letterbox bars.

## Motion & Micro-interaction

Motion follows **60fps compositor-first, interruptible CSS transitions** tuned to `cubic-bezier(0.23, 1, 0.32, 1)` with zero `filter: blur()` transitions or per-row entrance stagger on daily panels.

- **Right Panel Expand / Collapse:** `max-width`, `opacity`, and `margin-inline-start` transition `200ms cubic-bezier(0.23, 1, 0.32, 1)` open / `160ms` close while `.right-panel-inner` keeps fixed `--right-panel-width`, `contain: layout style;`, and slides purely with `translateX(14px) → 0` + `opacity` (zero blur).
- **Directional Stage Transitions:** Switching among `['queue', 'lyrics', 'playlist-add']` inside an already-open panel runs a `150ms cubic-bezier(0.23, 1, 0.32, 1)` pure-GPU slide (`translateX(±12px) → 0`, `opacity: 0 → 1`) matched to `data-direction="forward" | "backward"`.
- **Sidebar Resize & Mode Switch:** Snappy `200ms cubic-bezier(0.23, 1, 0.32, 1)` width transitions across `76px / 280px / 580px`, automatically disabled (`.is-resizing`) during active pointer dragging.
- **Tactile Press & Track Row Hover:** Interactive buttons and pills respond on `:active` with `scale(0.97)` (`100ms ease-out`). Track rows in Playlists, Albums, and Favorites lift to `rgba(255, 255, 255, 0.06)` on hover while swapping `#` index numbers to a crisp white Play `▶` trigger; Album & Daily Mix cards lift to `#1c1c24` with a `180ms` slide-up circular Play CTA (`translateY(6px) → 0`).
- **Reduced Motion Integrity:** Under `@media (prefers-reduced-motion: reduce)`, all `translate`, `scale`, and keyframe animations are disabled, leaving only subtle `120ms` opacity fades.

## Voice & Content Strategy

- **Language & Tone:** Natural, concise Vietnamese (`vi`); calm, clear, and direct — avoid hyperbolic marketing copy or excessive exclamation marks.
- **Capitalization:** Sentence case across buttons, menu items, form labels, and empty states; uppercase reserved strictly for `DANH SÁCH PHÁT` eyebrow and table column headers (`TIÊU ĐỀ`, `NGHỆ SĨ`, `THỜI LƯỢNG`).
- **Canonical Terminology:** Always use `Danh sách phát` (personal playlists), `Hàng đợi` (queue), `Lời bài hát` (lyrics), `Khám phá` (discovery), `Yêu thích` (favorites), and `Hoàn tác` (undo action on destructive toast).
- **Action Labels:** Outcome-oriented verb phrases (`Phát tất cả`, `Thêm bài`, `Tên & chi tiết`, `Đóng thêm bài`, `Lưu`, `Đăng nhập ngay`), never generic `"OK"` or `"Submit"`.
- **Empty & Feedback States:** Light-theme single-line Toast (`#f4f4f5` on `#09090b`) confirms playlist edits, track additions, and provides a `6000ms` `Hoàn tác` action on playlist deletion (pausing auto-dismiss on hover/focus).

## Components

- **Primary & Secondary Pill Buttons** → `@apps/web/src/styles.css` — `button-primary` (`44px` height on Discovery hero, `42px` inside `PlaylistEditDialog`), `button-secondary` (`rgba(255, 255, 255, 0.08)` translucent glass pill, `gap: 8px`, `white-space: nowrap`).
- **Album & Discovery Cards** → `@apps/web/src/components/albums.css` — `card-album` with `1:1` `.album-card-artwork` (`position: relative; overflow: hidden; border-radius: 10px`) and full-bleed `object-fit: cover` artwork.
- **Persistent PlayerBar** → `@apps/web/src/components/PlayerBar.tsx` — Fixed `82px` 3-column grid; centered `.player-center` (`max-width: 640px`) with full-width `.scrub-slider` aligned directly beneath the Play button; independent `Shuffle` and `Repeat` buttons with `4px` cyan active dot.
- **Unified Right Panel (`Queue`, `Lyrics`, `AddToPlaylistPanel`)** → `@apps/web/src/components/QueuePanel.tsx`, `@apps/web/src/components/AddToPlaylistPanel.tsx`, `@apps/web/src/components/SyncedLyricsView.tsx` — Standardized `56px` (`--topbar-height`) headers, `48px–50px` square artwork rows, and floating Obsidian context menus.
- **Spotify-Style `PlaylistEditDialog`** → `@apps/web/src/components/PlaylistEditDialog.tsx` — `524px` `#242429` card with `180px × 180px` cover mosaic, flush-aligned `#33333a` inputs (`Tên` + `Mô tả tùy chọn`), white `Lưu` pill, and safe drag-selection backdrop dismissal.
- **Dual Search Architecture** → `@apps/web/src/components/TopbarSearch.tsx`, `@apps/web/src/components/CommandPaletteSearch.tsx` — Persistent recent history in `TopbarSearch`; zero-history quick lookup in `Ctrl+K` Command Palette.

## Do's and Don'ts

### Do:
- **Do** validate any `DESIGN.md` edits with `npx -p @google/design.md designmd lint DESIGN.md`.
- **Do** keep the production CSS bundle strictly `< 95 kB` raw (`< 22 kB` gzip) and run `npm run reports:audit` after changes.
- **Do** ensure every interactive pill button uses `display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;` with explicit `gap` (`6px–8px`) so icons and Vietnamese labels never wrap or collide.
- **Do** wrap `.album-card-artwork` and YouTube thumbnails in `position: relative; aspect-ratio: 1 / 1; overflow: hidden` with `.is-yt-crop` (`scale(1.35)`) to prevent black letterbox bars.
- **Do** keep `PlayerBar` mounted on `/login` and `/register` (hidden via `.app-auth-screen`) so audio playback never drops during authentication.

### Don't:
- **Don't** apply cyan (`#22d3ee`) focus rings to text inputs, search bars, or form fields — use subtle neutral white borders (`rgba(255, 255, 255, 0.28–0.36)`).
- **Don't** reintroduce dimmed-backdrop `<dialog>` modals for authentication or inline playlist confirmation bars; `/login` and `/register` are full-screen routes and playlist deletion uses instant delete + `Hoàn tác` Toast.
- **Don't** animate `grid-template-columns` or `width: clamp(...)` directly in Chromium; animate pure `px` `width` / `max-width` with fixed-width inner containers and `overflow: hidden` to avoid layout stutter and text wrapping.
- **Don't** merge CSS selectors blindly across components if doing so drops `color`, `border-radius`, or `display` specificity.
- **Don't** modify `captureContextFor` in `apps/web/src/player/engine.ts` or change `analytics_allowed: false` for YouTube sources.
