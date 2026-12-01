import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import mongoose from 'mongoose';
import { renderToStaticMarkup } from 'react-dom/server';
import { LoginPage } from '../src/components/LoginPage';
import { Header } from '../src/components/Header';
import { authService } from '../server/services/authService';
import { dbService } from '../server/services/dbService';

describe('Login Brand Logo, Removal of Forgot Password & Update Password Flow', () => {
  it('Header does not render any "Reset Demo Data" option or button', () => {
    const dummyUser = {
      id: 'usr_test',
      name: 'Test Student',
      email: 'student@example.com',
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const dummyStreakStatus: any = {
      isAtRisk: false,
      isTodayFrozen: false,
      availableFreezes: 1,
      currentStreak: 10,
      longestStreak: 20,
      isTodayActive: true,
      riskMessage: '',
      canRecover: false,
      isBrokenStreakDetected: false,
      brokenStreakDays: 0,
      missedDateToRecover: null,
      todayCompletedCount: 1,
      requiredCompletedCount: 2,
      recoveryRequirementsMet: false,
      recoveryCooldownRemainingDays: 0,
      activeFreezeDate: null,
    };

    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 10,
        streakStatus: dummyStreakStatus,
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );

    assert.strictEqual(
      html.includes('Reset Demo Data'),
      false,
      'Must NOT contain "Reset Demo Data" anywhere in the rendered Header markup'
    );
  });

  it('LoginPage renders the brand logo header and does NOT render any Forgot Password link', () => {
    const html = renderToStaticMarkup(
      React.createElement(LoginPage, {
        onLoginSuccess: () => {},
      })
    );

    // Verify clickable logo button
    assert.ok(
      html.includes('id="login-brand-logo-btn"'),
      'Must render interactive logo button with id="login-brand-logo-btn"'
    );
    assert.ok(
      html.includes('Habit &amp; Task Tracker') || html.includes('TaskTracker'),
      'Must display brand app name'
    );
    assert.ok(
      html.includes('Deep Work, Habits &amp; Exam Prep'),
      'Must display app subtitle'
    );

    // Verify Forgot Password has been completely removed from the LoginPage (Phase 4D)
    assert.strictEqual(
      /forgot\s+password/i.test(html),
      false,
      'Must NOT render "Forgot Password?" anywhere on the login form'
    );
    assert.strictEqual(
      html.includes('id="forgot-password-link"'),
      false,
      'Must NOT render id="forgot-password-link" on the login form'
    );
    assert.ok(html.includes('Remember this session'), 'Must preserve Remember Me checkbox');
    assert.ok(html.includes('Create Account'), 'Must preserve Create Account tab');
    assert.ok(html.includes('Login'), 'Must preserve Login button');
  });

  it('authService: Account & Security Update Password (changePassword) works end-to-end and invalidates old sessions', async () => {
    const testEmail = `change_pw_test_${Date.now()}@example.com`;
    const initialPassword = 'InitialSecretPass123!';
    const newPassword = 'BrandNewPassword2026!';
    let userId = '';

    try {
      // 1. Register a test user
      const regResult = await authService.register(testEmail, initialPassword, 'Password Updater', '127.0.0.1');
      assert.ok(regResult.success, 'Registration should succeed');
      userId = regResult.user!.userId;
      const oldToken = regResult.token!;

      // 2. Reject change with wrong current password
      const wrongCurrent = await authService.changePassword(userId, 'WrongCurrent123!', newPassword, testEmail, newPassword);
      assert.strictEqual(wrongCurrent.success, false, 'Should reject incorrect current password');

      // 3. Reject change with too short password
      const shortPass = await authService.changePassword(userId, initialPassword, '123', testEmail, '123');
      assert.strictEqual(shortPass.success, false, 'Should reject password under 6 chars');

      // 4. Successful password update
      const updated = await authService.changePassword(userId, initialPassword, newPassword, testEmail, newPassword);
      assert.ok(updated.success, 'Update Password should succeed with valid current and new password');
      assert.ok(updated.token, 'Should issue a fresh session token');

      // 5. Previous JWT must be invalidated by tokenVersion increment
      assert.strictEqual(authService.verifyToken(oldToken), null, 'Old JWT must be invalidated after password update');

      // 6. Verify old password no longer authenticates
      const oldLoginResult = await authService.login(testEmail, initialPassword, '127.0.0.1');
      assert.strictEqual(oldLoginResult.success, false, 'Old password should no longer authenticate');

      // 7. Verify new password authenticates successfully
      const newLoginResult = await authService.login(testEmail, newPassword, '127.0.0.1');
      assert.ok(newLoginResult.success, 'New password should authenticate successfully');
      assert.strictEqual(newLoginResult.user?.email, testEmail.toLowerCase());
    } finally {
      if (userId) dbService.cascadePruneUserData([userId, testEmail]);
    }
  });

  after(async () => {
    try {
      await mongoose.disconnect();
    } catch {
      // ignore
    }
  });
});

