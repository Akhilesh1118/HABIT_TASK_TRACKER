import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ZenFocusMode } from '../src/components/ZenFocusMode';
import {
  FloatingZenTimerContent,
  formatFloatingTime,
  getFloatingSessionStatus,
} from '../src/components/FloatingZenTimer';
import {
  FLOATING_PIP_WINDOW_DIMENSIONS,
  isDocumentPictureInPictureSupported,
  getFloatingFallbackMessage,
  copyDocumentStylesToPipWindow,
} from '../src/hooks/useFloatingFocusWindow';
import type { ActiveFocusTimerState } from '../src/types';

function createTimerState(overrides: Partial<ActiveFocusTimerState> = {}): ActiveFocusTimerState {
  return {
    sessionId: 'foc_floating_test_1',
    taskId: 'task_quant_1',
    taskTitle: 'Quantitative Aptitude Practice',
    taskCategory: 'SSC CGL',
    isHabit: false,
    autoMarkTaskComplete: true,
    mode: '50/10',
    focusMinutes: 50,
    breakMinutes: 10,
    isBreakPhase: false,
    totalSeconds: 3000,
    remainingSeconds: 1800,
    targetEndTime: Date.now() + 1800 * 1000,
    status: 'running',
    lastTickAt: Date.now(),
    elapsedSeconds: 1200,
    startedAt: new Date().toISOString(),
    accumulatedFocusSeconds: 0,
    ...overrides,
  };
}

test('Full Zen Mode renders Open Floating Timer button and friendly fallback notice when unsupported', () => {
  const notice = getFloatingFallbackMessage('unsupported');
  const html = renderToStaticMarkup(
    React.createElement(ZenFocusMode, {
      isOpen: true,
      onClose: () => {},
      timerState: createTimerState({ status: 'idle', remainingSeconds: 3000, elapsedSeconds: 0 }),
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
      todayTasks: [],
      todayDate: '2026-04-12',
      onOpenFloatingTimer: () => {},
      isFloatingTimerOpen: false,
      floatingFallbackNotice: notice,
      onDismissFloatingNotice: () => {},
      onOpenCompactFallback: () => {},
    })
  );

  // Open Floating Timer trigger with required tooltip & accessible label
  assert.match(html, /id="zen-floating-timer-btn"/);
  assert.match(html, /title="Open Floating Timer"/);
  assert.match(html, /aria-label="Open Floating Timer"/);

  // Friendly fallback notice & one-click In-App Compact Mode offer
  assert.match(html, /id="zen-floating-fallback-notice"/);
  assert.match(html, /id="zen-open-compact-fallback-btn"/);
  assert.match(html, /Use In-App Compact Mode/);
  assert.match(html, /not above other desktop apps/i);

  // Core existing toolbar & controls remain intact
  assert.match(html, /id="zen-fullscreen-toggle-btn"/);
  assert.match(html, /id="zen-close-btn"/);
  assert.match(html, /Begin Deep Work/);
  assert.match(html, /\+5 min/);
  assert.match(html, /\+10 min/);
});

test('Document Picture-in-Picture feature detection handles supported and unsupported environments', () => {
  assert.equal(isDocumentPictureInPictureSupported(null), false);
  assert.equal(isDocumentPictureInPictureSupported({} as Window), false);
  assert.equal(
    isDocumentPictureInPictureSupported({ documentPictureInPicture: {} } as unknown as Window),
    false
  );
  assert.equal(
    isDocumentPictureInPictureSupported({
      documentPictureInPicture: {
        requestWindow: async () => ({} as Window),
      },
    } as unknown as Window),
    true
  );
});

test('Fallback messages are honest and never claim in-app mode floats above desktop applications', () => {
  for (const reason of ['unsupported', 'blocked', 'failed'] as const) {
    const msg = getFloatingFallbackMessage(reason);
    assert.match(msg, /In-App Compact Mode/i);
    assert.match(msg, /inside this app tab/i);
    assert.match(msg, /not above other desktop apps/i);
  }
});

test('copyDocumentStylesToPipWindow copies inline rules, handles cross-origin SecurityError, and sets dark surface', () => {
  const appended: Array<{ tag: string; textContent?: string; rel?: string; href?: string }> = [];
  const classListAdded: string[] = [];

  const mockSourceDoc = {
    styleSheets: [
      {
        cssRules: [{ cssText: 'body { color: #fff; }' }],
        href: null,
      },
      {
        get cssRules() {
          throw new DOMException('Cross-origin stylesheet blocked', 'SecurityError');
        },
        href: 'https://fonts.googleapis.com/css2?family=JetBrains+Mono',
      },
    ],
    querySelectorAll: () => [],
  } as unknown as Document;

  const mockTargetDoc = {
    head: {
      appendChild: (node: { tag: string; textContent?: string; rel?: string; href?: string }) => {
        appended.push(node);
      },
    },
    documentElement: {
      classList: {
        add: (cls: string) => classListAdded.push(cls),
      },
      style: {} as CSSStyleDeclaration,
    },
    body: {
      style: {} as CSSStyleDeclaration,
    },
    createElement: (tag: string) => ({ tag }),
  } as unknown as Document;

  copyDocumentStylesToPipWindow(mockSourceDoc, mockTargetDoc);

  assert.equal(appended.length, 2);
  assert.equal(appended[0].tag, 'style');
  assert.equal(appended[0].textContent, 'body { color: #fff; }');
  assert.equal(appended[1].tag, 'link');
  assert.equal(appended[1].rel, 'stylesheet');
  assert.equal(appended[1].href, 'https://fonts.googleapis.com/css2?family=JetBrains+Mono');
  assert.ok(classListAdded.includes('dark'));
  assert.equal(mockTargetDoc.body.style.backgroundColor, '#0e1012');
});

test('Document PiP requested dimensions stay within compact Chrome Focus Period bounds (150-180px x 105-140px)', () => {
  assert.ok(
    FLOATING_PIP_WINDOW_DIMENSIONS.width >= 150 && FLOATING_PIP_WINDOW_DIMENSIONS.width <= 180,
    `Expected PiP width in [150, 180], got ${FLOATING_PIP_WINDOW_DIMENSIONS.width}`
  );
  assert.ok(
    FLOATING_PIP_WINDOW_DIMENSIONS.height >= 105 && FLOATING_PIP_WINDOW_DIMENSIONS.height <= 140,
    `Expected PiP height in [105, 140], got ${FLOATING_PIP_WINDOW_DIMENSIONS.height}`
  );
});

test('FloatingZenTimerContent omits task title/category, centers enlarged countdown, and places Expand (top-left), Close (top-right), Up Next, and bottom Pause/Resume', () => {
  const runningHtml = renderToStaticMarkup(
    React.createElement(FloatingZenTimerContent, {
      timerState: createTimerState({
        status: 'running',
        taskTitle: 'CGL General Awareness',
        taskCategory: 'SSC CGL',
        remainingSeconds: 1800,
        elapsedSeconds: 1200,
        breakMinutes: 10,
      }),
      mode: 'pip',
      onStart: () => {},
      onPause: () => {},
      onResume: () => {},
      onReturnToFullZen: () => {},
      onCloseFloating: () => {},
    })
  );

  // 1. Task title and category name/container must be completely absent
  assert.doesNotMatch(runningHtml, /floating-timer-task/);
  assert.doesNotMatch(runningHtml, /CGL General Awareness/);
  assert.doesNotMatch(runningHtml, /SSC CGL/);
  // 2. Compact status indicator + label, large centered remaining countdown, real Up Next break cue
  assert.match(runningHtml, /id="floating-timer-status-dot"/);
  assert.match(runningHtml, /id="floating-timer-status"[^>]*>Running</);
  assert.match(runningHtml, /id="floating-timer-digits"[^>]*text-\[2\.25rem\][^>]*>30:00</);
  assert.match(runningHtml, /id="floating-timer-upnext"[^>]*>Up next: 10m break</);
  // 3. Layout order: Top-left Expand -> Top-right Close -> Center Countdown -> Bottom Pause/Resume
  const expandIdx = runningHtml.indexOf('id="floating-timer-return-btn"');
  const closeIdx = runningHtml.indexOf('id="floating-timer-close-btn"');
  const digitsIdx = runningHtml.indexOf('id="floating-timer-digits"');
  const toggleIdx = runningHtml.indexOf('id="floating-timer-toggle-btn"');
  assert.ok(
    expandIdx !== -1 && closeIdx !== -1 && digitsIdx !== -1 && toggleIdx !== -1,
    'Expand, Close, Countdown, and Pause/Resume must all render'
  );
  assert.ok(
    expandIdx < closeIdx && closeIdx < digitsIdx && digitsIdx < toggleIdx,
    'Expected order: Expand (top-left) -> Close (top-right) -> Countdown (center) -> Pause/Resume (bottom)'
  );
  // 4. Elapsed time, completion percentage, progress bar, +5m, Restart, and Chrome branding completely absent
  assert.doesNotMatch(runningHtml, /floating-timer-meta/);
  assert.doesNotMatch(runningHtml, /floating-timer-progress/);
  assert.doesNotMatch(runningHtml, /role="progressbar"/);
  assert.doesNotMatch(runningHtml, /20m/);
  assert.doesNotMatch(runningHtml, /40%/);
  assert.doesNotMatch(runningHtml, /floating-timer-add5-btn/);
  assert.doesNotMatch(runningHtml, /Add 5 minutes/);
  assert.doesNotMatch(runningHtml, />5m</);
  assert.doesNotMatch(runningHtml, />Restart</);
  assert.doesNotMatch(runningHtml, /Chrome/i);
  // 5. Running state shows Pause icon & accessible Pause tooltip/label
  assert.match(runningHtml, /id="floating-timer-toggle-btn"[^>]*title="Pause session"/);
  assert.match(runningHtml, /id="floating-timer-toggle-btn"[^>]*aria-label="Pause session"/);
  assert.match(runningHtml, /lucide-pause/);
  // 6. Expand & Close tooltips and ARIA labels
  assert.match(runningHtml, /id="floating-timer-return-btn"[^>]*title="Expand to Full Zen Mode"/);
  assert.match(runningHtml, /id="floating-timer-return-btn"[^>]*aria-label="Expand to Full Zen Mode"/);
  assert.match(runningHtml, /id="floating-timer-close-btn"[^>]*aria-label="Close Pop Mode"/);
  // PiP mode should NOT show the in-app fallback footer
  assert.doesNotMatch(runningHtml, /floating-timer-fallback-note/);

  // No break configured -> must NOT invent fake break info
  const noBreakHtml = renderToStaticMarkup(
    React.createElement(FloatingZenTimerContent, {
      timerState: createTimerState({ status: 'running', remainingSeconds: 1800, breakMinutes: 0 }),
      mode: 'pip',
      onStart: () => {},
      onPause: () => {},
      onResume: () => {},
      onReturnToFullZen: () => {},
      onCloseFloating: () => {},
    })
  );
  assert.doesNotMatch(noBreakHtml, /floating-timer-upnext/);
  assert.doesNotMatch(noBreakHtml, /Up next:/);

  // Break phase shows Break status and omits Up next line
  const breakHtml = renderToStaticMarkup(
    React.createElement(FloatingZenTimerContent, {
      timerState: createTimerState({ status: 'running', isBreakPhase: true, remainingSeconds: 600, breakMinutes: 10 }),
      mode: 'pip',
      onStart: () => {},
      onPause: () => {},
      onResume: () => {},
      onReturnToFullZen: () => {},
      onCloseFloating: () => {},
    })
  );
  assert.match(breakHtml, /id="floating-timer-status"[^>]*>Break</);
  assert.doesNotMatch(breakHtml, /floating-timer-upnext/);

  // Paused state in in-app fallback mode uses compact 176px width, rounded-xl, Play icon & honest fallback note
  const pausedFallbackHtml = renderToStaticMarkup(
    React.createElement(FloatingZenTimerContent, {
      timerState: createTimerState({ status: 'paused', remainingSeconds: 1500, elapsedSeconds: 1500 }),
      mode: 'in-app-fallback',
      onStart: () => {},
      onPause: () => {},
      onResume: () => {},
      onReturnToFullZen: () => {},
      onCloseFloating: () => {},
    })
  );
  assert.match(pausedFallbackHtml, /w-\[176px\]/);
  assert.match(pausedFallbackHtml, /rounded-xl/);
  assert.match(pausedFallbackHtml, /id="floating-timer-status"[^>]*>Paused</);
  assert.match(pausedFallbackHtml, /id="floating-timer-toggle-btn"[^>]*title="Resume session"/);
  assert.match(pausedFallbackHtml, /id="floating-timer-toggle-btn"[^>]*aria-label="Resume session"/);
  assert.match(pausedFallbackHtml, /lucide-play/);
  assert.match(pausedFallbackHtml, /id="floating-timer-fallback-note"/);
  assert.match(pausedFallbackHtml, /In-app mode · This tab only/);
  assert.doesNotMatch(pausedFallbackHtml, /floating-timer-task/);

  // Completed state must NOT render an oversized Restart button or Up next line
  const completedHtml = renderToStaticMarkup(
    React.createElement(FloatingZenTimerContent, {
      timerState: createTimerState({ status: 'completed', remainingSeconds: 0, elapsedSeconds: 3000 }),
      mode: 'pip',
      onStart: () => {},
      onPause: () => {},
      onResume: () => {},
      onReturnToFullZen: () => {},
      onCloseFloating: () => {},
    })
  );
  assert.doesNotMatch(completedHtml, />Restart</);
  assert.doesNotMatch(completedHtml, /floating-timer-upnext/);
  assert.match(completedHtml, /id="floating-timer-status"[^>]*>Completed</);

  // Break, Ready, Completed status helpers & hour formatting
  assert.equal(getFloatingSessionStatus(createTimerState({ isBreakPhase: true, status: 'running' })).label, 'Break');
  assert.equal(getFloatingSessionStatus(createTimerState({ status: 'idle' })).label, 'Ready');
  assert.equal(getFloatingSessionStatus(createTimerState({ status: 'completed' })).label, 'Completed');
  assert.equal(formatFloatingTime(3665), '1:01:05');
  assert.equal(formatFloatingTime(0), '00:00');
});

test('Single timer architecture: no second timer in floating modules, duplicate completion guarded, PiP hosted in App.tsx', () => {
  const focusHookSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/useFocusTimer.ts'), 'utf8');
  const floatingHookSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/hooks/useFloatingFocusWindow.ts'),
    'utf8'
  );
  const floatingCompSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/FloatingZenTimer.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

  // Floating window modules must NEVER spin up an independent timer interval
  assert.doesNotMatch(floatingHookSrc, /\bsetInterval\s*\(/);
  assert.doesNotMatch(floatingCompSrc, /\bsetInterval\s*\(/);

  // useFocusTimer guards BOTH natural completion and manual completion with isCompletingRef
  const guardMatches = focusHookSrc.match(/if\s*\(isCompletingRef\.current/g) || [];
  assert.ok(guardMatches.length >= 2, 'Expected isCompletingRef guard in both tick() and complete()');
  assert.match(focusHookSrc, /visibilitychange/);

  // Closing PiP cleans up references on pagehide and never stops/pauses the session
  assert.match(floatingHookSrc, /addEventListener\('pagehide'/);
  assert.doesNotMatch(floatingHookSrc, /onStop|stop\(/);

  // FloatingZenTimer is rendered at App.tsx level outside isFocusModalOpen so closing Full Zen Mode keeps PiP alive
  assert.match(appSrc, /useFloatingFocusWindow/);
  assert.match(appSrc, /<FloatingZenTimer/);
});
