# Design Preview: Focus Mode Landscape Optimization & Minimal Fullscreen Timer
**Habit & Task Tracker — Zen Deep Work Focus Mode**

---

## 1. Problem Statement & Root Cause

### 1. Landscape Rotation Collision
When rotating mobile devices into landscape orientation (e.g. 667×375px, 844×390px, 896×414px):
- Viewport height shrinks dramatically down to **320px–420px**.
- The vertically stacked portrait layout (Header $\rightarrow$ Toolbar $\rightarrow$ Goal pill $\rightarrow$ Timer $\rightarrow$ Progress bar $\rightarrow$ Extenders $\rightarrow$ Bottom dock) totals **~550px+** in height.
- This creates severe vertical compression, overlapping controls, and pushes critical play/pause actions partially or completely off-screen.

### 2. Distraction-Free Pure Fullscreen Timer
Users during deep work study sessions require an absolute zero-distraction view displaying **only live countdown numbers** on a pure dark canvas, without headers, buttons, labels, progress bars, or system UI.

---

## 2. Proposed Architecture & Wireframes

### A. Dedicated Mobile Landscape Layout (`landscape:`, `@media (max-height: 500px) and (orientation: landscape)`)

Instead of stacking elements vertically, the landscape layout distributes content intelligently across the wide horizontal screen space:

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ [● Zen Focus]  [⏱️ 50/10]  [🎯 Goal: SSC CGL Quant]          [🎧] [⛶ Fullscreen] [🔔] [✕] │ <-- Ultra-Compact Top Bar
├───────────────────────────────────────────┬─────────────────────────────────────────────┤
│                                           │                                             │
│                                           │                [ ▶ Resume Focus ]           │
│                 50:00                     │                   (Primary CTA)             │
│        Large Emerald Digits               │                                             │
│       text-[clamp(3rem,14vh,5.2rem)]      │       (↺ Reset)   (✓ Done)   (☕ Break)     │
│                                           │                                             │
│         ━━━━━━━━━━●━━━━━━━━━              │      [✓] Auto-mark completed on finish      │
│        42% Complete · 21m Elapsed         │                                             │
│           [ +5 min ]   [ +10 min ]        │                                             │
│                                           │                                             │
└───────────────────────────────────────────┴─────────────────────────────────────────────┘
  ◀ ── Left Column: Centered Timer Area ── ▶   ◀ ── Right Column: Ergonomic Action Dock ── ▶
```

#### Key Landscape Optimizations:
1. **Side-by-Side Spatial Distribution**:
   - Left side: Large countdown timer centered horizontally and vertically, progress bar, completion %, and `+5m` / `+10m` extenders.
   - Right side: Action dock with wide primary action button, compact circular secondary buttons (Reset, Complete, Break), and auto-mark checkbox.
2. **Ultra-Compact Single Top Bar**:
   - Merges the mobile header and toolbar into a single 36px-high strip containing logo, mode, goal badge, audio toggle, fullscreen trigger, chime toggle, and close button.
3. **Safe-Area Clearance**:
   - `pl-[max(0.75rem,env(safe-area-inset-left))]` and `pr-[max(0.75rem,env(safe-area-inset-right))]` prevents notch and camera island clipping on iPhones and Android flagships.
4. **Zero Overflow**:
   - Fits cleanly within 320px–420px height viewports with no vertical clipping.

---

### B. Minimal Distraction-Free Fullscreen Timer

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│                                                                                         │
│                                                                                         │
│                                                                                         │
│                                                                                         │
│                                                                                         │
│                                         50:00                                           │
│                              (Pure Emerald Countdown)                                   │
│                           text-[clamp(4.5rem,22vw,14rem)]                               │
│                                                                                         │
│                                                                                         │
│                                                                                         │
│                                                                                         │
│                                                                                         │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Fullscreen Specifications:
1. **Interface Elements**:
   - Exactly **one** element: Centered countdown digits (`50:00`).
   - Zero headers, zero toolbars, zero progress bars, zero labels, zero buttons.
2. **Styling**:
   - True pure black/obsidian background (`#000000` / `bg-black`).
   - Emerald digits (`text-emerald-400` or theme timer color), font-mono, tabular-nums.
   - Dynamic fluid scaling: `text-[clamp(4.5rem,22vw,14rem)]` perfectly centered with flexbox.
3. **Behavior & Controls**:
   - **Activation**: Click/tap dedicated `Fullscreen Timer` button (`Maximize` icon) in toolbar or press keyboard shortcut (`F`).
   - **Full Engine Synchronization**: Uses the active timer instance without creating duplicates, re-renders, pauses, or resets.
   - **Exit Handling**:
     - Press `Escape` key.
     - Native swipe/pinch fullscreen gesture.
     - Gentle tap anywhere on the minimal screen.
     - Full Focus Mode interface is restored instantly with timer running uninterrupted.
   - **Fallback**: Automatically falls back to CSS fixed immersive overlay if browser Fullscreen API is unavailable or denied.

---

## 3. Implementation Steps

1. Add `isMinimalFullscreen` state to `ZenFocusMode.tsx`.
2. Implement `handleEnterMinimalFullscreen` and `handleExitMinimalFullscreen` supporting both Fullscreen API (`requestFullscreen`) and immersive CSS fallback.
3. Add `Fullscreen Timer` button with tooltip and accessible label to mobile toolbar and desktop header.
4. Implement the standalone Minimal Fullscreen Timer view when `isMinimalFullscreen` is active.
5. Implement the dedicated landscape layout using Tailwind's `landscape:` modifier and `@media (orientation: landscape) and (max-height: 500px)`.
6. Add unit tests in `tests/mobileFocusMode.test.ts` to verify landscape classes, minimal fullscreen toggle, and timer continuity.
7. Run test suite and build verification.
