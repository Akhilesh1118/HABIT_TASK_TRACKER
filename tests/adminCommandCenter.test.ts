import test from 'node:test';
import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { dbService } from '../server/services/dbService.ts';
import { Header } from '../src/components/Header.tsx';
import { AdminPortal } from '../src/components/AdminPortal.tsx';
import { AnnouncementBanner } from '../src/components/AnnouncementBanner.tsx';

test('Admin Command Center & Project Flow Governance', async (t) => {
  await t.test('DbService provides flow settings with feature toggles and academic cycle', () => {
    const flow = dbService.getSystemFlowSettings();
    assert.ok(flow, 'Flow settings should exist');
    assert.ok(flow.featureToggles, 'Feature toggles must be present');
    assert.strictEqual(typeof flow.featureToggles.focusMode, 'boolean');
    assert.strictEqual(typeof flow.featureToggles.spacedRevision, 'boolean');
    assert.strictEqual(typeof flow.featureToggles.mockTests, 'boolean');
    assert.strictEqual(typeof flow.featureToggles.aiCoach, 'boolean');
    assert.strictEqual(typeof flow.featureToggles.maintenanceMode, 'boolean');
    assert.ok(flow.defaultStudyTargetHours >= 1, 'Default study target hours must be at least 1h');
  });

  await t.test('DbService allows updating flow settings and records audit logs', () => {
    const updated = dbService.updateSystemFlowSettings(
      {
        featureToggles: {
          focusMode: true,
          spacedRevision: true,
          mockTests: true,
          aiCoach: true,
          streakProtection: true,
          quickNotes: true,
          publicRegistration: true,
          maintenanceMode: false,
        },
        defaultStudyTargetHours: 5,
        activeAcademicCycle: 'SSC CGL 2026 Tier 1 Drill',
      },
      'admin@test.local'
    );

    assert.strictEqual(updated.defaultStudyTargetHours, 5);
    assert.strictEqual(updated.activeAcademicCycle, 'SSC CGL 2026 Tier 1 Drill');

    const logs = dbService.getAuditLogs();
    assert.ok(logs.length > 0, 'Audit log should record the flow settings change');
    assert.strictEqual(logs[0].action, 'UPDATE_FLOW_SETTINGS');
  });

  await t.test('DbService manages global announcements and broadcasts', () => {
    const created = dbService.createAnnouncement(
      {
        title: 'Exam Alert 2026',
        message: 'SSC CGL dates announced. Please ensure spaced revision schedules are up to date.',
        type: 'warning',
        pinned: true,
        active: true,
        authorName: 'Master Admin',
      },
      'admin@test.local'
    );

    assert.ok(created.id, 'Announcement should have an ID');
    assert.strictEqual(created.title, 'Exam Alert 2026');

    const all = dbService.getAnnouncements(false);
    assert.ok(all.some((a) => a.id === created.id), 'Announcement should be in list');

    const okUpdate = dbService.updateAnnouncement(created.id, { pinned: false }, 'admin@test.local');
    assert.strictEqual(okUpdate, true);

    const okDel = dbService.deleteAnnouncement(created.id, 'admin@test.local');
    assert.strictEqual(okDel, true);
  });

  await t.test('DbService computes aggregated system metrics', () => {
    const metrics = dbService.getSystemMetrics();
    assert.ok(metrics, 'System metrics must be computed');
    assert.strictEqual(typeof metrics.totalUsers, 'number');
    assert.strictEqual(typeof metrics.adminUsers, 'number');
    assert.strictEqual(typeof metrics.totalFocusHoursLogged, 'number');
    assert.ok(metrics.serverTimeIST.includes('Asia/Kolkata'), 'Server time must be in IST');
  });

  await t.test('Header renders Admin Portal button when user has admin role or isAdmin is true', () => {
    const mockUser = {
      id: 'usr_admin_1',
      name: 'Master Admin',
      email: 'admin@system.internal',
      createdAt: new Date().toISOString(),
    };

    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: mockUser,
        authUser: { userId: 'usr_admin_1', email: 'admin@system.internal', name: 'Master Admin', role: 'admin' },
        isAdmin: true,
        currentStreak: 12,
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
        onOpenAdminPortal: () => {},
      })
    );

    assert.ok(html.includes('admin-portal-header-btn'), 'Header should render the prominent admin portal button');
    assert.ok(html.includes('Admin'), 'Button label should indicate Admin mode');
  });

  await t.test('AdminPortal component renders with command center tabs and master badge', () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminPortal, {
        currentUser: { userId: 'usr_admin', email: 'admin@domain.com', name: 'Admin', role: 'admin' },
        onBackToStudentView: () => {},
      })
    );

    assert.ok(html.includes('Platform Admin Command Center'), 'Should render Command Center title');
    assert.ok(html.includes('MASTER CONTROL'), 'Should render Master Control badge');
    assert.ok(html.includes('admin-switch-to-user-interface-btn'), 'Should render switch to user interface button');
    assert.ok(html.includes('admin-theme-toggle-btn'), 'Should render theme toggle button in admin panel');
    assert.ok(html.includes('Switch to User Interface'), 'Button label should clearly say Switch to User Interface');
    assert.ok(html.includes('Project Flow &amp; Switches'), 'Should render Flow switches tab');
    assert.ok(html.includes('Analytics &amp; Charts'), 'Should render Analytics & Charts tab');
    assert.ok(html.includes('Smart Suggestions &amp; Feedback'), 'Should render Suggestions tab');
  });

  await t.test('DbService provides multi-day admin analytics and subject distribution', () => {
    const report = dbService.getAdminAnalytics(7);
    assert.ok(report, 'Analytics report must be generated');
    assert.ok(Array.isArray(report.trend), 'trend must be an array');
    assert.strictEqual(report.trend.length, 7, 'Must have 7 days of trend data');
    assert.ok(Array.isArray(report.subjectDistribution), 'subjectDistribution must be an array');
    assert.ok(typeof report.summary.avgDailyFocusHours === 'number');
    assert.ok(typeof report.summary.completionRate === 'number');
    assert.ok(typeof report.summary.activeUsersTrailing7 === 'number');
  });

  await t.test('DbService provides smart AI platform suggestions with 1-click actions', () => {
    const suggestions = dbService.getAdminSmartSuggestions();
    assert.ok(Array.isArray(suggestions), 'Suggestions must be an array');
    assert.ok(suggestions.length > 0, 'Should provide at least one smart recommendation');
    const first = suggestions[0];
    assert.ok(first.id && first.title && first.insight && first.recommendation);
    assert.ok(['broadcast', 'adjust_target', 'curriculum_push'].includes(first.actionType));
  });

  await t.test('DbService manages student suggestions lifecycle (create, upvote, update status)', () => {
    const newSug = dbService.addStudentSuggestion({
      title: 'Dark mode contrast tweak for code blocks',
      description: 'Make dark mode syntax colors slightly brighter for readability.',
      category: 'ui_ux',
      userName: 'Aky Student',
      userEmail: 'aky@example.com',
    });

    assert.ok(newSug.id, 'Created suggestion must have an id');
    assert.strictEqual(newSug.status, 'pending');
    assert.strictEqual(newSug.upvotes, 1);

    const upvotedOk = dbService.upvoteStudentSuggestion(newSug.id);
    assert.strictEqual(upvotedOk, true, 'Upvoting should succeed');
    const reloaded = dbService.getStudentSuggestions().find((s) => s.id === newSug.id);
    assert.strictEqual(reloaded?.upvotes, 2, 'Upvote count must increment to 2');

    const updateOk = dbService.updateStudentSuggestion(
      newSug.id,
      { status: 'planned', adminReply: 'Good catch! Scheduled for next sprint.' },
      'admin@test.local'
    );
    assert.strictEqual(updateOk, true, 'Updating suggestion should succeed');
    const reloadedUpdated = dbService.getStudentSuggestions().find((s) => s.id === newSug.id);
    assert.strictEqual(reloadedUpdated?.status, 'planned');
    assert.strictEqual(reloadedUpdated?.adminReply, 'Good catch! Scheduled for next sprint.');
  });
});
