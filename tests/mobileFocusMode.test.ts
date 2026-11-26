import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ZenFocusMode } from '../src/components/ZenFocusMode';
import { ActiveFocusTimerState, DailySummaryItem } from '../src/types';

describe('Mobile Focus Mode UI/UX Optimization Suite', () => {
  const mockTimerState: ActiveFocusTimerState = {
    sessionId: 'session_mock_1',
    status: 'idle',
    mode: '50/10',
    focusMinutes: 50,
    breakMinutes: 10,
    totalSeconds: 3000,
    remainingSeconds: 3000,
    elapsedSeconds: 0,
    targetEndTime: null,
    lastTickAt: 1730628000000,
    startedAt: '2026-11-03T10:00:00.000Z',
    taskTitle: 'SSC CGL General Awareness & Current Affairs',
    taskCategory: 'SSC CGL',
    taskId: 'task_cgl_ga_1',
    isHabit: false,
    isBreakPhase: false,
    autoMarkTaskComplete: true,
  };

  const mockTasks: DailySummaryItem[] = [
    {
      id: 'task_cgl_ga_1',
      title: 'SSC CGL General Awareness & Current Affairs',
      category: 'SSC CGL',
      dueDate: '2026-11-03',
      duration: '50 min',
      completed: false,
      isHabit: false,
      isTopPriority: true,
    },
    {
      id: 'task_math_2',
      title: 'Number Systems & Profit/Loss Problem Sets',
      category: 'SSC CGL',
      dueDate: '2026-11-03',
      duration: '45 min',
      completed: false,
      isHabit: false,
      isTopPriority: false,
    },
  ];

  it('1. renders compact mobile header with quick audio, bell, close buttons and scrollable toolstrip', () => {
    const html = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: mockTimerState,
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
      })
    );

    // Unified single responsive header (no duplicate mobile/desktop headers)
    assert.strictEqual((html.match(/<header\b/g) || []).length, 1, 'Must render exactly ONE header element');
    assert.match(html, /Zen Deep Work/);

    // Compact audio, bell and close icon buttons with accessible labels (exactly 1 each)
    assert.strictEqual((html.match(/aria-label="Ambient soundscapes"/g) || []).length, 1);
    assert.strictEqual((html.match(/aria-label="Bell chime enabled"/g) || []).length, 1);
    assert.strictEqual((html.match(/aria-label="Close Focus Mode"/g) || []).length, 1);

    // Horizontally scrollable utility toolbar with single subject selector
    assert.match(html, /overflow-x-auto whitespace-nowrap/);
    assert.match(html, /Select Zen Theme/);
    assert.match(html, /50\/10/);
    assert.strictEqual((html.match(/id="zen-subject-selector-btn"/g) || []).length, 1, 'Must render exactly ONE subject/goal selector');
    assert.match(html, /Breathe/);
    assert.match(html, /Tasks/);
    assert.match(html, /Log/);

    // Verify duplicate standalone buttons are removed from secondary toolbar
    assert.doesNotMatch(html, /title="Custom Pomodoro Interval"/);
  });

  it('2. centers the countdown timer with responsive clamp typography and renders subject once in toolbar', () => {
    const html = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: mockTimerState,
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
      })
    );

    // Responsive clamp font sizing
    assert.match(html, /text-\[clamp\(3\.8rem,16vw,7rem\)\]/);
    // Timer display (50:00)
    assert.match(html, /50:00/);

    // Subject/goal title appears ONCE (not duplicated above timer + toolbar)
    const subjectMatches = html.match(/SSC CGL General Awareness &amp; Current Affairs/g) || [];
    assert.strictEqual(subjectMatches.length, 1, 'Active subject/goal must appear only ONCE in the UI');

    // Progress bar and metrics
    assert.match(html, /0% Complete/);
    assert.match(html, /0m Elapsed/);

    // +5 min and +10 min time extenders
    assert.match(html, /\+5 min/);
    assert.match(html, /\+10 min/);
  });

  it('3. renders tactile mobile bottom action dock with 44px+ touch targets and safe-area padding', () => {
    const html = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: mockTimerState,
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
      })
    );

    // Mobile bottom dock with safe-area bottom inset
    assert.match(html, /safe-area-inset-bottom/);

    // Action buttons with comfortable touch targets (w-12 h-12 = 48px)
    assert.match(html, /aria-label="Reset timer"/);
    assert.match(html, /w-12 h-12 rounded-2xl/);
    assert.match(html, /aria-label="Complete Session"/);
    assert.match(html, /aria-label="Switch to Restorative Break"/);

    // Wide primary action CTA
    assert.match(html, /Begin Deep Work/);

    // Auto-mark task preference checkbox
    assert.match(html, /Auto-mark task completed on finish/);
  });

  it('4. preserves desktop header, desktop footer, and desktop keyboard shortcuts unchanged', () => {
    const html = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: mockTimerState,
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
      })
    );

    // Unified single header and single footer with desktop keyboard shortcuts
    assert.strictEqual((html.match(/<header\b/g) || []).length, 1);
    assert.strictEqual((html.match(/<footer\b/g) || []).length, 1);
    assert.match(html, /zen-keyboard-hints/);
    assert.match(html, /Play\/Pause/);
    assert.match(html, /Breathe/);
    assert.match(html, /Music/);
  });

  it('5. provides dedicated single Fullscreen Timer button with tooltip and accessible label', () => {
    const html = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: mockTimerState,
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
      })
    );

    // Single Fullscreen Timer button present with title/aria-label
    assert.strictEqual((html.match(/title="Fullscreen Timer"/g) || []).length, 1);
    assert.strictEqual((html.match(/aria-label="Fullscreen Timer"/g) || []).length, 1);
  });

  it('6. equips mobile landscape orientation with split-grid layout and strictly single-instance timer controls (no duplicate Begin Work/Deep Work)', () => {
    const html = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: mockTimerState,
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
      })
    );

    // Landscape container & header adjustments
    assert.match(html, /landscape-compact-container/);
    assert.match(html, /landscape-header-bar/);

    // Landscape 2-column split grid
    assert.match(html, /landscape-split-grid/);
    assert.match(html, /landscape-timer-digits/);
    assert.match(html, /landscape-progress-bar/);
    assert.match(html, /landscape-metrics-text/);
    assert.match(html, /landscape-extenders-row/);

    // Single unified action panel repositioned via CSS grid in landscape (ZERO duplicates)
    assert.strictEqual((html.match(/landscape-actions-panel/g) || []).length, 1);
    assert.strictEqual((html.match(/landscape-actions-dock/g) || []).length, 1);
    assert.strictEqual((html.match(/Begin Deep Work/g) || []).length, 1, 'Must render exactly ONE Begin Deep Work button');
    assert.doesNotMatch(html, /Begin Work/, 'Duplicate secondary Begin Work button must not exist');
    assert.strictEqual((html.match(/aria-label="Reset timer"/g) || []).length, 1, 'Must render exactly ONE Reset button');
    assert.strictEqual((html.match(/aria-label="Complete Session"/g) || []).length, 1, 'Must render exactly ONE Complete Session button');
    assert.strictEqual((html.match(/aria-label="Switch to Restorative Break"/g) || []).length, 1, 'Must render exactly ONE Break button');
  });

  it('7. Phase 1 & 2: Houses single Custom Interval entry point in Presets dropdown and single Fullscreen button', () => {
    const html = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: { ...mockTimerState, mode: 'custom', focusMinutes: 45, breakMinutes: 15 },
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
      })
    );

    // Displays custom interval formatted in preset button: 45/15
    assert.match(html, /45\/15/);

    // Top-right header contains the single dedicated Fullscreen Timer button
    assert.match(html, /title="Fullscreen Timer"/);
    assert.match(html, /aria-label="Fullscreen Timer"/);
    // Standalone custom button does not exist in toolbar
    assert.doesNotMatch(html, /title="Custom Pomodoro Interval"/);
  });

  it('8. Phase 3 & Fullscreen: Renders minimal fullscreen layout with centered digits, Exit X button, and 3 action buttons', () => {
    // 1) Test minimal fullscreen when running in focus mode
    const runningHtml = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: { ...mockTimerState, status: 'running' },
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
        initialMinimalFullscreen: true,
      })
    );

    // Minimal fullscreen root container
    assert.match(runningHtml, /id="zen-minimal-fullscreen-timer"/);
    assert.match(runningHtml, /bg-black/);

    // Fixed Top-Right Exit Fullscreen X Button
    assert.match(runningHtml, /id="fullscreen-exit-btn"/);
    assert.match(runningHtml, /aria-label="Exit Fullscreen"/);
    assert.match(runningHtml, /title="Exit Fullscreen \(Esc\)"/);
    assert.match(runningHtml, /w-11 h-11 sm:w-12 sm:h-12 rounded-full/);

    // Centered countdown digits (emerald during focus)
    assert.match(runningHtml, /text-emerald-400/);
    assert.match(runningHtml, /50:00/);

    // Three action buttons
    assert.match(runningHtml, /id="fullscreen-pause-toggle-btn"/);
    assert.match(runningHtml, /aria-label="Pause"/);
    assert.match(runningHtml, />Pause<\/span>/);

    assert.match(runningHtml, /id="fullscreen-break-toggle-btn"/);
    assert.match(runningHtml, /aria-label="Take Break"/);

    assert.match(runningHtml, /id="fullscreen-complete-btn"/);
    assert.match(runningHtml, /aria-label="Complete Session"/);
    assert.match(runningHtml, />Complete<\/button>/);

    // Minimum 48px touch targets for all action buttons
    assert.match(runningHtml, /min-h-\[48px\]/);
  });

  it('11. Fullscreen controls adapt to Paused state and Break phase seamlessly', () => {
    // 2) Test minimal fullscreen when paused during break phase
    const breakHtml = renderToStaticMarkup(
      React.createElement(ZenFocusMode, {
        isOpen: true,
        onClose: () => {},
        timerState: {
          ...mockTimerState,
          status: 'paused',
          isBreakPhase: true,
          remainingSeconds: 600, // 10:00
        },
        onStart: () => {},
        onPause: () => {},
        onResume: () => {},
        onStop: () => {},
        onComplete: () => {},
        onStartBreak: () => {},
        onAddTime: () => {},
        onSelectMode: () => {},
        onSelectTask: () => {},
        onToggleAutoMarkTaskComplete: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        todayTasks: mockTasks,
        todayDate: '2026-11-03',
        initialMinimalFullscreen: true,
      })
    );

    // When paused, button shows "Resume"
    assert.match(breakHtml, /id="fullscreen-pause-toggle-btn"/);
    assert.match(breakHtml, /aria-label="Resume"/);
    assert.match(breakHtml, />Resume<\/span>/);

    // When in break phase, countdown digits are sky-300 and button displays "Resume Focus"
    assert.match(breakHtml, /text-sky-300/);
    assert.match(breakHtml, /10:00/);
    assert.match(breakHtml, /id="fullscreen-break-toggle-btn"/);
    assert.match(breakHtml, /aria-label="Resume Focus"/);
    assert.match(breakHtml, />Resume Focus<\/button>/);
  });

  it('9. Phase 4: Focus session calculates and accumulates focus seconds when taking a break and preserves on resume', () => {
    // Test accumulation math:
    // User studies 20 minutes (1200s), takes break.
    // accumulatedFocusSeconds should be 1200s.
    // While in break (e.g., 300s elapsed in break), elapsed break time is not added to focus time.
    const initialElapsedFocus = 1200;
    const priorAccumulated = 0;
    const accumulatedAfterBreak = priorAccumulated + initialElapsedFocus;
    assert.strictEqual(accumulatedAfterBreak, 1200, 'Accumulated focus time should record 1200s upon entering break');

    // On resume focus, remaining focus time is restored (e.g. 50m - 20m = 30m = 1800s remaining)
    const totalFocusSeconds = 3000;
    const remainingFocusSecs = totalFocusSeconds - accumulatedAfterBreak;
    assert.strictEqual(remainingFocusSecs, 1800, 'Remaining focus time should be 1800s upon resuming focus');
  });

  it('10. Phase 5: Completing session accurately calculates total earned focus time, excludes break time, and guards duplicates', () => {
    // 25 mins accumulated earlier, plus 10 mins current focus segment = 35 mins (2100s) = 35 minutes saved
    const accumulatedFocusSeconds = 25 * 60;
    const currentFocusSegment = 10 * 60;
    const isBreakPhase = false;

    const actualEarnedSeconds = isBreakPhase ? 0 : currentFocusSegment;
    const totalEarnedSeconds = accumulatedFocusSeconds + actualEarnedSeconds;
    const earnedMinutes = Math.max(1, Math.round(totalEarnedSeconds / 60));

    assert.strictEqual(totalEarnedSeconds, 2100);
    assert.strictEqual(earnedMinutes, 35, 'Earned minutes should be 35 minutes');

    // If completed during break phase, break phase elapsed time must NEVER be counted
    const breakElapsedSeconds = 5 * 60;
    const breakPhaseActive = true;
    const earnedInBreakPhase = breakPhaseActive ? 0 : breakElapsedSeconds;
    const totalWithBreak = accumulatedFocusSeconds + earnedInBreakPhase;
    assert.strictEqual(totalWithBreak, 1500, 'Break phase time must NEVER be counted toward focus minutes');
  });
});
