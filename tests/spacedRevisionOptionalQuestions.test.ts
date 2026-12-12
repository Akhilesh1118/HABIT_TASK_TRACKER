import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SpacedRevisionModal } from '../src/components/SpacedRevisionModal';
import { storageService } from '../src/services/storageService';

describe('Spaced Revision - Optional Questions & Mock Tests Integration', () => {
  before(() => {
    // Provide in-memory storage fallback for Node.js environment
    if (typeof (globalThis as any).localStorage === 'undefined') {
      const store = new Map<string, string>();
      (globalThis as any).localStorage = {
        getItem: (k: string) => store.get(k) || null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      };
    }
  });

  it('creates a spaced revision topic with no questions cleanly when optional questions are omitted', () => {
    const topic = storageService.createTopicRevision({
      subject: 'GK',
      topic: `Indian Polity Test ${Date.now()}`,
      learnedDate: '2026-11-02',
      customIntervals: [0, 1, 3, 7, 14, 30],
      notes: 'Reviewed articles 12 to 35 only without question solving',
    });

    assert.ok(topic.id, 'Topic schedule must be created');
    assert.strictEqual(topic.steps[0].questionsAttempted, undefined, 'Questions attempted must be undefined when omitted');
    assert.strictEqual(topic.steps[0].questionsCorrect, undefined, 'Questions correct must be undefined when omitted');
    assert.strictEqual(topic.steps[0].accuracy, undefined, 'Accuracy must be undefined when omitted');
    assert.strictEqual(topic.steps[0].completed, true, 'Day 0 step must be marked completed');
  });

  it('creates a spaced revision topic with questions and calculates accuracy when questions are provided', () => {
    const topic = storageService.createTopicRevision({
      subject: 'Quant',
      topic: `Percentage Test ${Date.now()}`,
      learnedDate: '2026-11-02',
      customIntervals: [0, 1, 3, 7, 14, 30],
      questionsAttempted: 50,
      questionsCorrect: 42,
      accuracy: 84,
    });

    assert.strictEqual(topic.steps[0].questionsAttempted, 50);
    assert.strictEqual(topic.steps[0].questionsCorrect, 42);
    assert.strictEqual(topic.steps[0].accuracy, 84);
  });

  it('SpacedRevisionModal does not render Initial Practice Questions section and provides user subject management', () => {
    const html = renderToStaticMarkup(
      React.createElement(SpacedRevisionModal, {
        isOpen: true,
        onClose: () => {},
        todayDate: '2026-11-02',
        initialTab: 'add_new',
      })
    );

    // Verify modal title
    assert.ok(html.includes('Spaced Revision System'), 'Must render Spaced Revision System modal');
    // Verify Initial Practice Questions section is completely removed
    assert.ok(!html.includes('Initial Practice Questions'), 'Initial Practice Questions must NOT be rendered');
    assert.ok(!html.includes('Initial Questions Attempted'), 'Initial Questions Attempted must NOT be rendered');
    // Verify subject management option is present
    assert.ok(html.includes('Add / Manage Subjects'), 'Must provide Add / Manage Subjects option');
  });

  it('supports user-scoped custom revision subject addition and deletion', () => {
    const initialSubjects = storageService.getRevisionSubjects();
    assert.ok(initialSubjects.length > 0, 'Must have default subjects initially');

    // Add a new subject
    const updatedWithCustom = storageService.addRevisionSubject('General Awareness');
    assert.ok(updatedWithCustom.includes('General Awareness'), 'Must include newly added subject');

    // Delete a subject
    const updatedAfterDelete = storageService.deleteRevisionSubject('Technical');
    assert.ok(!updatedAfterDelete.includes('Technical'), 'Must remove deleted subject');
    assert.ok(updatedAfterDelete.includes('General Awareness'), 'Must keep other subjects');
  });
});
