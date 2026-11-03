import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Header } from '../src/components/Header';
import { AccountSettingsModal } from '../src/components/AccountSettingsModal';
import { authService } from '../server/services/authService';
import { dbService } from '../server/services/dbService';

describe('Account & Security Settings Modal & Endpoints', () => {
  const dummyUser = {
    id: 'usr_settings_test',
    name: 'Alex Rivera',
    email: 'alex@example.com',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  it('Header provides user-profile-menu-btn that wires onOpenAccountSettings', () => {
    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        authUser: { userId: dummyUser.id, email: dummyUser.email, name: dummyUser.name },
        currentStreak: 7,
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
        onOpenAccountSettings: () => {},
      })
    );

    assert.ok(html.includes('id="user-profile-menu-btn"'), 'Must render user-profile-menu-btn');
    assert.ok(html.includes('Account &amp; Settings'), 'Must have accessible title for account settings');
  });

  it('AccountSettingsModal renders with proper title, profile fields, password inputs, and danger zone', () => {
    const html = renderToStaticMarkup(
      React.createElement(AccountSettingsModal, {
        isOpen: true,
        onClose: () => {},
        user: dummyUser,
        authUser: { userId: dummyUser.id, email: dummyUser.email, name: dummyUser.name },
        currentStreak: 12,
        totalCompletedCount: 45,
        activeHabitsCount: 4,
      })
    );

    // Title
    assert.ok(html.includes('Account &amp; Security Settings'), 'Must display Account & Security Settings title');
    // Display name
    assert.ok(html.includes('Alex Rivera'), 'Must show current user name');
    // Email
    assert.ok(html.includes('alex@example.com'), 'Must show user email');
    // Tabs
    assert.ok(html.includes('Profile &amp; Info'), 'Must have Profile tab');
    assert.ok(html.includes('Update Password'), 'Must have Password tab');
    assert.ok(html.includes('Account Management'), 'Must have Account Management tab');
    // Stats
    assert.ok(html.includes('12d'), 'Must show current streak stats');
    assert.ok(html.includes('45'), 'Must show completed items count');
  });

  it('authService supports updateProfile, changePassword, deactivateAccount, and deleteAccount', async () => {
    const testEmail = `settings_${Date.now()}@test.com`;
    const signupRes = await authService.register(testEmail, 'Password123!', 'Alex Original');
    assert.strictEqual(signupRes.success, true);
    const userId = signupRes.user!.userId;

    // 1. Update Profile Name
    const updateRes = await authService.updateProfile(userId, { name: 'Alex Updated' });
    assert.strictEqual(updateRes.success, true);
    assert.strictEqual(updateRes.user?.name, 'Alex Updated');

    // 2. Change Password
    const changePassRes = await authService.changePassword(userId, 'Password123!', 'NewPassword456!');
    assert.strictEqual(changePassRes.success, true);

    // Verify login with new password works
    const loginRes = await authService.login(testEmail, 'NewPassword456!');
    assert.strictEqual(loginRes.success, true);

    // 3. Deactivate Account
    const deactRes = await authService.deactivateAccount(userId);
    assert.strictEqual(deactRes.success, true);

    // Deactivated user can reactivate upon login
    const reactivateLogin = await authService.login(testEmail, 'NewPassword456!');
    assert.strictEqual(reactivateLogin.success, true);

    // 4. Delete Account
    // Seed a task for this user
    dbService.syncData(
      {
        tasks: [
          {
            id: `task_${Date.now()}`,
            userId,
            title: 'Temporary Task to be pruned',
            date: '2026-11-01',
            category: 'study',
            completed: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      },
      userId
    );

    const deleteRes = await authService.deleteAccount(userId, 'NewPassword456!');
    assert.strictEqual(deleteRes.success, true);

    // Verify login fails after deletion
    const loginAfterDelete = await authService.login(testEmail, 'NewPassword456!');
    assert.strictEqual(loginAfterDelete.success, false);

    // Verify user tasks are deleted
    const userTasks = dbService.getTasks(userId);
    assert.strictEqual(userTasks.length, 0);
  });
});
