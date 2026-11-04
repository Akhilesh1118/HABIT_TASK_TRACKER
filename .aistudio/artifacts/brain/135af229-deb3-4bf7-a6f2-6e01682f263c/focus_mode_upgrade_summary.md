# Zen Focus Mode – Fullscreen Pause/Resume & Exit Controls

## 1. Fullscreen Interface Layout

```text
                                                       [ X ]

                         50:00

       [ Pause ]   [ Take Break ]   [ Complete ]
```

### Displayed Elements:
1. **Large Centered Countdown**:
   - Focus Phase: Emerald numbers (`text-emerald-400`, `text-[clamp(4.5rem,22vw,14rem)]`)
   - Break Phase: Sky-blue numbers (`text-sky-300`)
2. **Pause / Resume Button**:
   - Running: Displays `[ Pause ]` with `<Pause />` icon. Immediately pauses active countdown without losing focus seconds.
   - Paused / Idle: Displays `[ Resume ]` with `<Play />` icon. Resumes countdown smoothly from exact remaining time.
   - Neutral dark styling (`bg-stone-900/90 text-stone-200 border-stone-700/80`) with comfortable touch target (`min-h-[48px]`).
   - Works consistently during both Focus and Break phases.
3. **Take Break / Resume Focus Button**:
   - Focus Phase: Displays `[ Take Break ]` (amber styling). Records elapsed focus seconds into `accumulatedFocusSeconds` and starts break countdown.
   - Break Phase: Displays `[ Resume Focus ]` (sky-blue styling). Restores remaining focus countdown time while keeping accumulated focus seconds intact.
4. **Complete Button**:
   - Emerald styling (`bg-emerald-500 text-stone-950`).
   - Calculates earned focus time (excluding break time), updates user statistics and streaks, auto-marks task completed, and triggers toast confirmation.
   - Guarded against duplicate submissions.
5. **Top-Right Exit Fullscreen X Button**:
   - Fixed at top-right corner with safe-area insets (`top: max(1rem, env(safe-area-inset-top, 1rem))`, `right: max(1rem, env(safe-area-inset-right, 1rem))`).
   - Subtle dark circular button (`w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-stone-900/80 text-stone-400 hover:text-white border border-stone-800`).
   - Touch target: 44–48px.
   - When clicked: Calls `document.exitFullscreen()` and smoothly restores the standard Focus Mode interface while preserving timer state.
   - Also supported via <kbd>Esc</kbd> key or tapping the background area.
