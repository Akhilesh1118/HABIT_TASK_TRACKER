import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

(global as any).localStorage = localStorageMock;
(global as any).window = {
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
};
(global as any).CustomEvent = class CustomEvent {
  detail: any;
  constructor(name: string, opt?: any) {
    this.detail = opt?.detail;
  }
};
(global as any).fetch = async () => ({ ok: true, json: async () => ({ success: true }) });

import { SpacedRevisionModal } from '../src/components/SpacedRevisionModal.tsx';
import { storageService } from '../src/services/storageService.ts';

const INVALID_TAILWIND_REGEX = /\b(?:stone-850|stone-750|stone-150|emerald-850)\b|py-0\.2\b/;
const RAW_EMOJI_REGEX = /[🧠✨🎯🏆🏷️🎉]/;

describe('Spaced Revision Modal Polish & Accessibility Suite', () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it('renders accessible dialog shell, tablist semantics, clean Add Topic label, zero invalid classes, and zero raw emojis', () => {
    const html = renderToStaticMarkup(
      React.createElement(SpacedRevisionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-12-29',
        initialTab: 'due_today',
      })
    );

    assert.ok(html.includes('id="spaced-revision-modal"'));
    assert.ok(html.includes('role="dialog"'));
    assert.ok(html.includes('aria-modal="true"'));
    assert.ok(html.includes('aria-labelledby="spaced-revision-modal-title"'));
    assert.ok(html.includes('aria-label="Close Spaced Revision modal"'));
    assert.ok(html.includes('role="tablist"'));
    assert.ok(html.includes('role="tab"'));
    assert.ok(html.includes('role="tabpanel"'));
    assert.ok(html.includes('aria-controls="revision-panel-due_today"'));
    assert.ok(html.includes('0 revisions due today'));
    assert.equal(html.includes('+ Add Topic'), false, 'Tab label must not duplicate the Plus icon');
    assert.equal(INVALID_TAILWIND_REGEX.test(html), false, 'Must have no invalid Tailwind classes');
    assert.equal(RAW_EMOJI_REGEX.test(html), false, 'Must use Lucide icons instead of raw emojis');
  });

  it('uses accurate singular/plural grammar and renders populated Due Today & All Schedules cards with aria-current="step"', () => {
    storageService.createTopicRevision({
      subject: 'GK',
      topic: 'Fundamental Rights',
      learnedDate: '2026-12-28',
      customIntervals: [0, 1, 3, 7],
    });

    const dueHtml = renderToStaticMarkup(
      React.createElement(SpacedRevisionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-12-29',
        initialTab: 'due_today',
      })
    );

    assert.ok(dueHtml.includes('1 revision due today'), 'Should use singular "revision" for count of 1');
    assert.ok(dueHtml.includes('aria-current="step"'), 'Current step in pipeline must set aria-current="step"');
    assert.ok(dueHtml.includes('aria-label="Adjust schedule for Fundamental Rights"'));
    assert.equal(INVALID_TAILWIND_REGEX.test(dueHtml), false);
    assert.equal(RAW_EMOJI_REGEX.test(dueHtml), false);

    const allHtml = renderToStaticMarkup(
      React.createElement(SpacedRevisionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-12-29',
        initialTab: 'all_topics',
      })
    );

    assert.ok(allHtml.includes('Fundamental Rights'));
    assert.ok(allHtml.includes('aria-current="step"'));
    assert.ok(allHtml.includes('aria-label="Delete schedule for Fundamental Rights"'));
    assert.ok(allHtml.includes('aria-label="Complete Day 1 (Tomorrow) for Fundamental Rights"') || allHtml.includes('Complete Day 1'));
    assert.equal(INVALID_TAILWIND_REGEX.test(allHtml), false);
    assert.equal(RAW_EMOJI_REGEX.test(allHtml), false);
  });

  it('renders clean empty states for All Schedules and History tabs', () => {
    const allEmptyHtml = renderToStaticMarkup(
      React.createElement(SpacedRevisionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-12-29',
        initialTab: 'all_topics',
      })
    );

    assert.ok(allEmptyHtml.includes('No Revision Schedules Yet'));
    assert.ok(allEmptyHtml.includes('Add First Topic'));
    assert.equal(INVALID_TAILWIND_REGEX.test(allEmptyHtml), false);

    const historyEmptyHtml = renderToStaticMarkup(
      React.createElement(SpacedRevisionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-12-29',
        initialTab: 'history',
      })
    );

    assert.ok(historyEmptyHtml.includes('No completed revisions in history yet.'));
    assert.equal(INVALID_TAILWIND_REGEX.test(historyEmptyHtml), false);
  });

  it('associates all Add Topic labels with inputs via htmlFor/id and omits legacy Initial Practice Questions', () => {
    const addHtml = renderToStaticMarkup(
      React.createElement(SpacedRevisionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-12-29',
        initialTab: 'add_new',
      })
    );

    const pairs = [
      'revision-subject-select',
      'revision-learned-date-input',
      'revision-topic-name-input',
      'revision-intervals-input',
      'revision-study-notes-input',
    ];
    for (const id of pairs) {
      assert.ok(addHtml.includes(`for="${id}"`), `Missing label htmlFor="${id}"`);
      assert.ok(addHtml.includes(`id="${id}"`), `Missing input id="${id}"`);
    }

    assert.ok(addHtml.includes('Add / Manage Subjects'));
    assert.equal(addHtml.includes('Initial Practice Questions'), false);
    assert.equal(INVALID_TAILWIND_REGEX.test(addHtml), false);
    assert.equal(RAW_EMOJI_REGEX.test(addHtml), false);
  });
});
