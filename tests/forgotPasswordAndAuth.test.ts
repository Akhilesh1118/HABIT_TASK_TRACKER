import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import mongoose from 'mongoose';
import { renderToStaticMarkup } from 'react-dom/server';
import { LoginPage } from '../src/components/LoginPage';
import { Header } from '../src/components/Header';
import { authService } from '../server/services/authService';
import { dbService } from '../server/services/dbService';

describe('Forgot Password, Login Brand Logo & Removal of Reset Demo Data', () => {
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

  it('LoginPage renders the brand logo header and does NOT show the "Forgot password?" option', () => {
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

    // Verify "Forgot password?" option is cleanly removed from the login form
    assert.strictEqual(
      html.includes('Forgot password?'),
      false,
      'Must NOT render "Forgot password?" link on the login form'
    );
    assert.strictEqual(
      html.includes('id="forgot-password-link"'),
      false,
      'Must NOT render id="forgot-password-link" on the login form'
    );
  });

  it('authService: full end-to-end forgot password code generation and password reset', async () => {
    // 1. Register a test user
    const testEmail = `reset_test_${Date.now()}@example.com`;
    const initialPassword = 'InitialSecretPass123!';
    const regResult = await authService.register(testEmail, initialPassword, 'Reset Tester', '127.0.0.1');
    assert.ok(regResult.success, 'Registration should succeed');

    // 2. Request password reset
    const requestResult = await authService.requestPasswordReset(testEmail);
    assert.ok(requestResult.success, 'Password reset request should succeed');
    assert.ok(requestResult.resetCodePreview, 'Should return reset code preview for client');
    assert.match(requestResult.resetCodePreview!, /^\d{6}$/, 'Reset code should be 6 digits');

    const validCode = requestResult.resetCodePreview!;

    // 3. Reject reset with invalid code
    const wrongCodeResult = await authService.resetPasswordWithCode(
      testEmail,
      '999999',
      'BrandNewPassword2026!'
    );
    assert.strictEqual(wrongCodeResult.success, false, 'Should fail with incorrect verification code');

    // 4. Reject reset with too short password
    const shortPassResult = await authService.resetPasswordWithCode(
      testEmail,
      validCode,
      '123'
    );
    assert.strictEqual(shortPassResult.success, false, 'Should reject password under 6 chars');

    // 5. Successful reset with valid code and valid new password
    const newPassword = 'BrandNewPassword2026!';
    const successResetResult = await authService.resetPasswordWithCode(
      testEmail,
      validCode,
      newPassword
    );
    assert.ok(successResetResult.success, 'Reset password should succeed with valid code and password');

    // 6. Verify that old password no longer works
    const oldLoginResult = await authService.login(testEmail, initialPassword, '127.0.0.1');
    assert.strictEqual(oldLoginResult.success, false, 'Old password should no longer authenticate');

    // 7. Verify that new password authenticates successfully
    const newLoginResult = await authService.login(testEmail, newPassword, '127.0.0.1');
    assert.ok(newLoginResult.success, 'New password should authenticate successfully');
    assert.strictEqual(newLoginResult.user?.email, testEmail.toLowerCase());
  });

  it('authService: requestPasswordReset gracefully rejects non-existent email', async () => {
    const nonExistentEmail = `ghost_user_${Date.now()}@nonexistent.domain`;
    const result = await authService.requestPasswordReset(nonExistentEmail);
    assert.strictEqual(result.success, false, 'Should reject unknown emails');
    assert.ok(result.error?.includes('No account was found'), 'Should provide helpful error message');
  });

  after(async () => {
    try {
      await mongoose.disconnect();
    } catch {
      // ignore
    }
  });
});

