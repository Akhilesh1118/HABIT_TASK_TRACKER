import test from 'node:test';
import assert from 'node:assert/strict';

// Mock localStorage and window in Node.js test runner environment
const createMockLocalStorage = () => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
};

const localStorageMock = createMockLocalStorage();
(global as any).localStorage = localStorageMock;
(global as any).window = {
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};
(global as any).CustomEvent = class CustomEvent {
  detail: any;
  constructor(name: string, opt?: any) {
    this.detail = opt?.detail;
  }
};
(global as any).fetch = async () => ({ ok: true, json: async () => ({ success: true }) });

import { storageService } from '../src/services/storageService.ts';
import { calculateSyllabusStats } from '../src/utils/syllabusUtils.ts';
import { cloneTemplateForUser, SYLLABUS_TEMPLATES } from '../src/utils/syllabusTemplates.ts';
import type { SyllabusPlan, User } from '../src/types.ts';

test('Zero-State Initialization: New user has 0 plans and 0-value dashboard metrics', () => {
  localStorageMock.clear();

  // Simulate new user B login
  const newUser: User = {
    id: 'user_b_new',
    name: 'User B',
    email: 'userb@test.com',
    createdAt: new Date().toISOString(),
  };
  storageService.setCurrentUser(newUser);

  // Should have NO plans initialized automatically
  const plans = storageService.getSyllabusPlans();
  assert.equal(plans.length, 0, 'New user should start with 0 plans');

  const activePlan = storageService.getActiveSyllabusPlan();
  assert.equal(activePlan, null, 'Active plan should be null for new user');

  // Verify dashboard stats calculate to 0 for null plan
  const stats = calculateSyllabusStats(null);
  assert.equal(stats.totalSubjects, 0, 'Total Subjects must be 0');
  assert.equal(stats.totalChapters, 0, 'Total Chapters must be 0');
  assert.equal(stats.totalTopics, 0, 'Total Topics must be 0');
  assert.equal(stats.completedTopics, 0, 'Completed Topics must be 0');
  assert.equal(stats.pendingTopics, 0, 'Pending Topics must be 0');
  assert.equal(stats.completionPercentage, 0, 'Overall Mastery % must be 0');
  assert.equal(stats.r1CompletedCount, 0, 'Revision R1 must be 0');
  assert.equal(stats.r2CompletedCount, 0, 'Revision R2 must be 0');
  assert.equal(stats.r3CompletedCount, 0, 'Revision R3 must be 0');
  assert.equal(stats.totalStudyMinutes, 0, 'Focus Study Logged must be 0');
});

test('Template Cloning Guarantee: Cloned templates are fresh, isolated, and have 0 progress', () => {
  const userId = 'user_b_fresh';
  for (const template of SYLLABUS_TEMPLATES) {
    const cloned = cloneTemplateForUser(template, userId, `My Custom ${template.title}`);
    assert.ok(cloned, `Template ${template.id} should clone successfully`);
    assert.equal(cloned.userId, userId);
    assert.equal(cloned.ownerUserId, userId);
    assert.equal(cloned.title, `My Custom ${template.title}`);
    assert.ok(cloned.subjects.length > 0, `Template ${template.id} should have subjects`);

    // Verify all topics across all chapters are not_started with 0 minutes and no revisions
    let totalTopics = 0;
    for (const sub of cloned.subjects) {
      assert.ok(sub.id.startsWith('subj_'));
      for (const chap of sub.chapters) {
        assert.ok(chap.id.startsWith('chap_'));
        for (const top of chap.topics) {
          totalTopics++;
          assert.ok(top.id.startsWith('top_'));
          assert.equal(top.status, 'not_started', `Topic ${top.name} must be not_started`);
          assert.equal(top.studyTimeMinutes, 0, `Topic ${top.name} must have 0 study minutes`);
          assert.equal(top.revision1.completed, false);
          assert.equal(top.revision2.completed, false);
          assert.equal(top.revision3.completed, false);
          assert.equal(top.notes, '');
        }
      }
    }
    assert.ok(totalTopics > 0);

    // Verify calculated stats for the fresh cloned plan
    const stats = calculateSyllabusStats(cloned);
    assert.equal(stats.completedTopics, 0);
    assert.equal(stats.completionPercentage, 0);
    assert.equal(stats.r1CompletedCount, 0);
    assert.equal(stats.r2CompletedCount, 0);
    assert.equal(stats.r3CompletedCount, 0);
    assert.equal(stats.totalStudyMinutes, 0);
  }
});

test('Multi-User Data Isolation: User A, User B, and User C never share syllabus data or progress', () => {
  localStorageMock.clear();

  // User A setup: SSC CGL syllabus with progress
  const userA: User = { id: 'user_a_id', name: 'Alice', email: 'alice@test.com', createdAt: new Date().toISOString() };
  storageService.setCurrentUser(userA);

  // User A clones SSC CGL template
  const planA = storageService.cloneTemplateIntoPlan('tpl_ssc_cgl', 'Alice SSC CGL 2026');
  assert.ok(planA, 'User A should clone SSC CGL plan successfully');
  assert.equal(planA.userId, 'user_a_id');
  assert.equal(planA.ownerUserId, 'user_a_id');

  // User A completes topic and logs study time
  const subA = planA.subjects[0];
  const chapA = subA.chapters[0];
  const topA = chapA.topics[0];
  storageService.updateTopic(planA.id, subA.id, chapA.id, topA.id, {
    status: 'completed',
    studyTimeMinutes: 90,
  });
  storageService.toggleTopicRevision(planA.id, topA.id, 1);

  // Check User A stats
  const activeA = storageService.getActiveSyllabusPlan();
  assert.ok(activeA);
  const statsA = calculateSyllabusStats(activeA);
  assert.equal(statsA.completedTopics, 1);
  assert.ok(statsA.completionPercentage > 0);
  assert.equal(statsA.r1CompletedCount, 1);
  assert.equal(statsA.totalStudyMinutes, 90);

  // Switch to User B (Bob)
  const userB: User = { id: 'user_b_id', name: 'Bob', email: 'bob@test.com', createdAt: new Date().toISOString() };
  storageService.setCurrentUser(userB);

  // User B has NO plans
  const plansB = storageService.getSyllabusPlans();
  assert.equal(plansB.length, 0, "User B must have 0 plans initially and not see User A's plan");
  assert.equal(storageService.getActiveSyllabusPlan(), null);

  // User B clones University Degree template
  const planB = storageService.cloneTemplateIntoPlan('tpl_university_semester', 'Bob Computer Science');
  assert.ok(planB, 'User B should clone CS Degree plan successfully');
  assert.equal(planB.userId, 'user_b_id');
  assert.equal(planB.ownerUserId, 'user_b_id');

  const statsB = calculateSyllabusStats(planB);
  assert.equal(statsB.completedTopics, 0);
  assert.equal(statsB.completionPercentage, 0);
  assert.equal(statsB.totalStudyMinutes, 0);
  assert.equal(statsB.r1CompletedCount, 0);

  // Switch to User C (Charlie)
  const userC: User = { id: 'user_c_id', name: 'Charlie', email: 'charlie@test.com', createdAt: new Date().toISOString() };
  storageService.setCurrentUser(userC);

  // User C imports a custom plan
  const importedC = storageService.importSyllabusPlan({
    title: 'Charlie UPSC CSE Plan',
    targetExam: 'UPSC CSE',
    subjects: [
      {
        id: 'temp_s1',
        name: 'Indian Polity',
        description: 'Constitution & Governance',
        icon: '⚖️',
        color: '#f59e0b',
        order: 1,
        chapters: [
          {
            id: 'temp_c1',
            name: 'Preamble & Fundamental Rights',
            order: 1,
            topics: [
              { name: 'Article 14-18', difficulty: 'hard' } as any,
              { name: 'Article 19-22', difficulty: 'hard' } as any,
            ],
          },
        ],
      },
    ],
  });
  assert.ok(importedC, 'User C should import plan successfully');
  assert.equal(importedC.userId, 'user_c_id');
  assert.equal(importedC.ownerUserId, 'user_c_id');
  assert.equal(importedC.title, 'Charlie UPSC CSE Plan');

  // Verify that each user gets only their own plans
  // Check User C
  const plansC = storageService.getSyllabusPlans();
  assert.equal(plansC.length, 1);
  assert.equal(plansC[0].title, 'Charlie UPSC CSE Plan');

  // Check User B
  storageService.setCurrentUser(userB);
  const retrievedPlansB = storageService.getSyllabusPlans();
  assert.equal(retrievedPlansB.length, 1);
  assert.equal(retrievedPlansB[0].title, 'Bob Computer Science');
  const statsRetrievedB = calculateSyllabusStats(retrievedPlansB[0]);
  assert.equal(statsRetrievedB.completedTopics, 0);
  assert.equal(statsRetrievedB.totalStudyMinutes, 0);

  // Check User A
  storageService.setCurrentUser(userA);
  const retrievedPlansA = storageService.getSyllabusPlans();
  assert.equal(retrievedPlansA.length, 1);
  assert.equal(retrievedPlansA[0].title, 'Alice SSC CGL 2026');
  const statsRetrievedA = calculateSyllabusStats(retrievedPlansA[0]);
  assert.equal(statsRetrievedA.completedTopics, 1);
  assert.equal(statsRetrievedA.totalStudyMinutes, 90);
  assert.equal(statsRetrievedA.r1CompletedCount, 1);
});

test('Cross-User Mutation Protection: User cannot mutate or delete another user plan', () => {
  localStorageMock.clear();

  // Create Plan for User A
  const userA: User = { id: 'user_a_id', name: 'Alice', email: 'alice@test.com', createdAt: new Date().toISOString() };
  storageService.setCurrentUser(userA);
  const planA = storageService.cloneTemplateIntoPlan('tpl_ssc_cgl', 'Alice Protected Plan');
  assert.ok(planA);

  // Switch to User B
  const userB: User = { id: 'user_b_id', name: 'Bob', email: 'bob@test.com', createdAt: new Date().toISOString() };
  storageService.setCurrentUser(userB);

  // User B attempts to delete User A's plan
  const deleteResult = storageService.deleteSyllabusPlan(planA.id);
  assert.equal(deleteResult, false, "Deleting another user's plan must return false");

  // Switch back to User A and verify plan is completely intact
  storageService.setCurrentUser(userA);
  const retrievedA = storageService.getActiveSyllabusPlan();
  assert.ok(retrievedA, "User A's plan must remain intact");
  assert.equal(retrievedA.id, planA.id);
  assert.equal(retrievedA.title, 'Alice Protected Plan');
});
