# Project Hub Page Overrides (`page_hub.html`)

> **PROJECT:** BIM Room Clash Planner  
> **Page Type:** Executive Multi-Project Hub + AI Clash Copilot Summary  
> **Inherits:** `../MASTER.md` (**Soft UI Evolution + AI-Native UI**, Default: Light Soft UI)

---

## Page-Specific Rules

### 1. Layout & Controls
- **Sticky Soft Navbar (`.su-navbar`):** Left: Soft Blue→Mint gradient BIM emblem + `Project Hub — โครงการทั้งหมด` + `v3.2.0` capsule badge. Right: Compact `Light Soft / Dark Slate` toggle (`btnThemeToggle`), Lock/Unlock Passcode badge (`btnEditorAuth`), `เปิด Sheet` (`btnHubOpenSheet`), `+ สร้างโครงการใหม่` (`.su-btn-primary`).
- **AI-Native Clash Copilot Context Strip (`.su-ai-context-card`):**
  - Left accent rail (`--su-ai: #6366F1`), AI sparkle icon, live digest of cross-project Hold blockers & cleared ratio, quick action button to filter Hold projects or launch **AI Plan Detection Studio Preview**.
- **Search & Filter Soft Bar (`.su-soft-card`):** Live search (`#hubSearchInput`), status pills (`ทั้งหมด`, `Active`, `Completed`, `Archived`), Hold-only chip (`#hubOnlyHoldCheck`), 3-color legend (`Cleared / In Progress / Hold`), and count badge.
- **5 Executive KPI Soft Cards (`#hubKpiGrid`):** `grid-cols-2 md:grid-cols-5 gap-3`, `tabular-nums`, tinted SVG icon badges.
- **Project Cards Grid (`#hubProjectGrid`):** `grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4`, `.su-feature-card` (`border-radius: 20px`), monospace codes, clickable building pills, 3-segment Progress Bar (Mint `#00C9A7` / Soft Blue `#4F8CFF` / Rose `#F43F5E`), secondary SVG links (`แก้ไข`, `Viewer`, `แผนงาน`, `รายงาน`), and primary `เปิด Workspace →`.
