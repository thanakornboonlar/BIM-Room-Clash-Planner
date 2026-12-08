# Design System Master File

> **LOGIC:** When building a specific page, first check `design-system/bim-room-clash-planner/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> Otherwise, strictly follow the rules below.

---

**Project:** BIM Room Clash Planner  
**Theme Direction:** **Soft UI Evolution + AI-Native UI** (Dual Mode — Default: **Light Soft UI** inspired by `uupm.cc/demo/telemedicine`, Toggleable: **Dark Slate Soft UI** `#1E222B`)  
**Shared CSS Source (Phases 1–3):** `tools/ui-theme.css` synced into all 5 GAS HTML files via `tools/sync-room-core.cjs` (`<!-- UI_THEME_START --> ... <!-- UI_THEME_END -->`)

---

## Global Design Tokens

### 1. Dual-Mode Surface & Color Matrix

| Token | Light Mode (Default — `telemedicine` Soft UI) | Dark Slate Mode (`#1E222B`) | Usage |
| :--- | :--- | :--- | :--- |
| `--su-bg` | `#F8FAFC` | `#1E222B` | Page canvas background |
| `--su-bg-alt` | `#EEF4FF` | `#252A36` | Secondary strips, subtle sub-panels |
| `--su-surface` | `#FFFFFF` | `#272C37` | Soft cards (`.su-soft-card`, `.su-feature-card`), modals |
| `--su-text` | `#1E293B` | `#F1F5F9` | Primary headings & body text (contrast >= 4.5:1) |
| `--su-muted` | `#64748B` | `#94A3B8` | Labels, metadata, helper copy |
| `--su-border` | `#E2E8F0` | `rgba(255, 255, 255, 0.10)` | Crisp `1px` card & control borders |
| `--su-primary` | `#4F8CFF` (gradient `→ #6BA3FF`) | `#5B97FF` (gradient `→ #4F8CFF`) | Primary CTA, active filter pills, focus ring |
| `--su-secondary` | `#00C9A7` (gradient `→ #00E0B8`) | `#14D8B8` (gradient `→ #00C9A7`) | Cleared / Verified badges & Mint accents |
| `--su-ai` | `#6366F1` (bg `#EEF2FF`) | `#818CF8` (bg `rgba(99, 102, 241, 0.16)`) | **AI-Native Accent** (AI Vision, Copilot, Auto-Schedule) |
| `--su-hold` | `#F43F5E` (bg `#FFF1F2`) | `#FB7185` (bg `rgba(244, 63, 94, 0.16)`) | Hold / Clash Issue callouts |
| `--su-warn` | `#F59E0B` (bg `#FFFBEB`) | `#FBBF24` (bg `rgba(245, 158, 11, 0.16)`) | Passcode lock, Unclear review state |
| `--su-shadow-soft` | `8px 8px 20px rgba(148, 163, 184, 0.15), -8px -8px 20px rgba(255, 255, 255, 0.80)` | `8px 8px 20px rgba(0, 0, 0, 0.38), -4px -4px 14px rgba(255, 255, 255, 0.03)` | Dual-direction Soft UI Evolution shadow |
| `--su-shadow-hover` | `0 12px 32px rgba(79, 140, 255, 0.15)` | `0 14px 36px rgba(0, 0, 0, 0.50)` | Soft card hover elevation (`200–300ms`) |
| `--su-hover` | `rgba(15, 23, 42, 0.05)` | `rgba(255, 255, 255, 0.08)` | Neutral button/row hover surface |
| `--su-hover-strong` | `rgba(15, 23, 42, 0.09)` | `rgba(255, 255, 255, 0.13)` | Stronger neutral hover surface (`slate-200`) |
| `--su-hover-accent` | `#EEF4FF` | `rgba(91, 151, 255, 0.18)` | Dropdown/popover & sortable header hover tint |
| `--su-hover-accent-text` | `#1D4ED8` | `#FFFFFF` | Foreground color on `--su-hover-accent` |
| `--su-active-text` | `#1D4ED8` | `#93C5FD` | Active sortable column header foreground |
| `--su-row-selected` | `rgba(79, 140, 255, 0.10)` | `rgba(91, 151, 255, 0.16)` | Selected table row highlight |

### 2. Core Component Classes (`tools/ui-theme.css`)

- **`.su-navbar`**: Sticky frosted Soft UI header (`backdrop-filter: blur(10px)` + `--su-border` bottom rule).
- **`.su-soft-card` & `.su-feature-card`**: `border-radius: 16px–20px`, dual soft shadows, `border: 1px solid var(--su-border)`, smooth hover border + subtle `-2px` lift.
- **`.su-btn-primary` & `.su-btn-accent` & `.su-btn-ai`**: Soft gradient pill/rounded CTA buttons (`12px–14px` radius) with subtle glow shadow (`0 4px 14px rgba(...)`).
- **`.su-input`**: Clean rounded inputs (`12px` radius) with visible focus halo (`0 0 0 4px rgba(79, 140, 255, 0.14)`).
- **`.su-ai-context-card`**: Minimal-chrome AI insight container with left semantic border (`border-left: 3px solid var(--su-ai)`), confidence badge, and inline feedback controls.
- **`.su-ai-dots`**: 3-dot pulse indicator + staged progress copy during AI plan detection instead of static blocking spinners.
- **`.su-sort-th` & `.su-sort-btn`**: Interactive table header cells using `aria-sort` (`none` / `ascending` / `descending`), inline SVG sort chevrons (`.su-sort-icon`), `--su-hover-accent` hover tint, and `--su-active-text` active indicator (`.su-sort-icon` hidden in `@media print`).

### 3. CAD Canvas & Print Safeguards

- **CAD Viewport (`index.html`, `page_viewer.html`)**: `.plan-stage` always retains `#FFFFFF` architectural canvas background and disables backdrop-blur/heavy shadows during pointer pan/zoom for 60fps interaction.
- **Executive Print (`page_report.html`)**: `@media print` forces clean white background (`#FFFFFF`) and high-contrast slate ink on A4 Landscape output regardless of active theme mode.

### 4. Typography, Iconography & Accessibility

- **Typography:** `'DM Sans'` (numbers/titles) + `'Noto Sans Thai'` (Thai UI copy), `font-mono` for codes, `tabular-nums` for KPIs/percentages/areas. Minimum UI font size `12px` (`text-xs`).
- **Icons:** 100% crisp inline SVG (`14px–16px`, `stroke-width: 1.85`) — **zero emojis as UI icons**.
- **Safety & Motion:** `cursor-pointer` on all interactive controls, visible focus states, `@media (prefers-reduced-motion: reduce)`, zero `alert()`/`confirm()`/`prompt()`, zero backticks in GAS `<script>` blocks, `localStorage` key `bim_theme_mode_v1` (default `'light'`).
