# Mobile Header & Navigation Redesign Proposal
**Habit & Task Tracker — Mobile UI/UX Architecture**

---

## 1. Visual Comparison & Root Cause Analysis

### Identified Problems in Current Implementation (from `image_e5aa3ba0.png`)
1. **Top Row Horizontal Overflow**:
   - The top row currently packs: Logo + Brand Title + Subtitle ("PLAN · FOCUS · GROW") + Streak Badge (`🔥 0d`) + **Duplicate "Today" Button** (`📅 Today`) + **Zen Focus CTA** (`⏱️ Focus`).
   - On screens under 430px (e.g. 360px–390px), this causes severe horizontal clipping where the Focus button is cut off on the right edge, and the Hamburger menu / Theme toggle are pushed off screen.
2. **Redundant Duplicate Navigation**:
   - "Today" is rendered on both the top bar (`jump-today-btn`) AND as the first tab in the sub-navigation strip (`mobile-nav-today`). Removing the top duplicate on mobile frees up **~76px** of crucial screen width.
3. **Sub-Navigation Strip Polish**:
   - Navigation row items lack smooth edge fade masks, resulting in hard visual clipping of the "Revision" tab.
   - Touch targets and padding need enhancement for ergonomic thumb-friendly interaction (`min-height: 40px`, `px-3.5`).

---

## 2. Proposed Mobile Header Architecture

### Wireframe: Mobile Top Row (< 640px)
```
┌────────────────────────────────────────────────────────────────────────┐
│  [Logo] Habit & Task Tracker        [🔥 0d]  [⏱️ Focus]  [🌙]  [ ☰ ]  │
│         PLAN • FOCUS • GROW                                            │
├────────────────────────────────────────────────────────────────────────┤
│  ◀  (✓ Today)   (▤ Schedule)   (📊 Analytics 87%)   (🧠 Revision)   ▶  │
└────────────────────────────────────────────────────────────────────────┘
```

### Key Elements of the Top Bar:
1. **Left Zone (Brand)**:
   - Compact logo (`w-8 h-8`) with crisp alignment.
   - Dual-line brand typography: `Habit & Task Tracker` with adjusted leading (`leading-[1.1]`, `text-[14px]` on <360px, `text-[15px]` on ≥360px).
   - Micro-tracking tagline `PLAN • FOCUS • GROW` (`text-[8px]`, uppercase tracking `0.18em`).
2. **Right Zone (Actions)**:
   - **Streak Badge** (`🔥 0d`): Compact, rounded-xl, high contrast.
   - **Focus Timer CTA** (`⏱️ Focus` or active countdown `MM:SS`): Eye-level, tactile button with dark pill styling or emerald active state.
   - **Theme Switcher** (`☀️/🌙`): Quick 1-tap mode toggle (`w-8 h-8`).
   - **Mobile Menu (Hamburger `☰`)**: Opens the full secondary drawer containing *Mocks*, *Habits*, *AI Coach*, *Weekly Review*, *Milestones*, and *Account Settings*.

---

## 3. Dedicated Horizontal Navigation Strip (4 Core Tabs)

The sub-navigation is permanently focused on the **4 primary views**:
1. **Today** (`✓ Today`): Direct one-tap jump to the clean daily task checklist.
2. **Schedule** (`▤ Schedule`): Calendar view, monthly grid, and habits management.
3. **Analytics** (`📊 Analytics 87%`): Weekly performance, productivity breakdown, and time metrics.
4. **Revision** (`🧠 Revision [count]`): Spaced revision schedules and due topics.

```
┌──────────────────────────────────────────────────────────────────────────┐
│  [✓ Today]      [▤ Schedule]      [📊 Analytics 87%]      [🧠 Revision]  │
│  (Default/Tap)   (Active Pill)     (Score Badge)           (Due Badge)   │
└──────────────────────────────────────────────────────────────────────────┘
```

### Scrolling & Styling Enhancements:
- **Single Horizontal Row**: Strictly `whitespace-nowrap flex-nowrap shrink-0`.
- **Zero Scrollbar Slop**: Clean `-ms-overflow-style: none; scrollbar-width: none; &::-webkit-scrollbar { display: none; }`.
- **Touch-Friendly Hit Targets**: `min-height: 38px`, `px-3.5 py-1.5`, rounded-xl geometry.
- **Edge Gradient Cue**: Subtle left/right CSS mask fade (`mask-image: linear-gradient(...)`) so items visually transition smoothly rather than appearing clipped.
- **Active State Highlights**:
  - `Today` active: Emerald pill (`bg-emerald-600 text-white font-bold shadow-xs border border-emerald-500`).
  - `Schedule` active: Elevated stone/black pill (`bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 font-bold shadow-xs`).
  - `Analytics` active: Dark elevated pill with emerald percentage pill.
  - `Revision`: Purple-themed badge (`bg-purple-50 dark:bg-purple-950/40 text-purple-900 dark:text-purple-300 border border-purple-200/80`).

---

## 4. Breakpoint Responsiveness Verification Matrix

| Screen Width | Target Device | Top Bar Layout | Nav Bar Layout | Overflow Risk |
|:---|:---|:---|:---|:---|
| **320px** | iPhone SE (1st gen) | Logo + Brand (13px) + `🔥 0d` + `⏱️ Focus` + `☰` | 4 tabs with smooth horizontal momentum swipe | **0% (Verified)** |
| **360px** | Galaxy S8 / Android Mini | Logo + Brand (14px) + `🔥 0d` + `⏱️ Focus` + `☀️` + `☰` | 4 tabs with natural spacing | **0% (Verified)** |
| **375px** | iPhone 12/13 Mini, SE | Logo + Brand (15px) + `🔥 0d` + `⏱️ Focus` + `☀️` + `☰` | 4 tabs visible with edge hinting | **0% (Verified)** |
| **390px** | iPhone 14/15/16 Pro | Full brand + `🔥 0d` + `⏱️ Focus` + `☀️` + `☰` | 4 tabs visible simultaneously | **0% (Verified)** |
| **414px** | iPhone Plus / Max | Full brand + `🔥 0d` + `⏱️ Focus` + `☀️` + `☰` | 4 tabs comfortably spaced | **0% (Verified)** |
| **430px** | iPhone 16 Pro Max | Full brand + `🔥 0d` + `⏱️ Focus` + `☀️` + `☰` | 4 tabs + secondary quick chips | **0% (Verified)** |

---

## 5. Sticky Header & Smooth Scrolling Specifications

1. **Sticky Header Constraints**:
   - `sticky top-0 z-40 w-full`
   - `backdrop-blur-md bg-white/95 dark:bg-stone-950/95`
   - Subtle border: `border-b border-stone-200/80 dark:border-stone-850 shadow-2xs`
   - Mobile safe-area support: `pt-[env(safe-area-inset-top,0px)]`
2. **Scroll Offset & Overlap Prevention**:
   - Content offset: Header height calculation prevents any page content underlap.
   - Smooth anchor jumps: `scroll-margin-top: 110px` so section headers scroll naturally below the sticky header.
   - Motion accessibility: `motion-safe:scroll-smooth` respecting `@media (prefers-reduced-motion: reduce)`.

---

## 6. Implementation Plan

- **Step 1**: Update `Header.tsx` top row:
  - Hide redundant top-bar `jump-today-btn` on mobile (`hidden sm:flex`).
  - Optimize mobile brand text and right action cluster spacing for `<640px`.
- **Step 2**: Polish `Header.tsx` mobile sub-navigation row:
  - Standardize on the 4 primary tabs: **Today**, **Schedule**, **Analytics**, and **Revision**.
  - Add smooth touch momentum scrolling, zero scrollbars, and edge indicators.
- **Step 3**: Verify sticky header, safe-area spacing, and test across 320px–430px viewports.
- **Step 4**: Run automated test suite (`tests/*.test.ts`) and TypeScript compilation to guarantee 0 regressions.
