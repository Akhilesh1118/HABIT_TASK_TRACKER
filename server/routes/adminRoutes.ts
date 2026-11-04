import express, { type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { dbService, getTodayISTStr } from '../services/dbService.ts';
import { requireAdmin, verifyRequestAuth } from '../middleware/authMiddleware.ts';
import { userDeletionService } from '../services/userDeletionService.ts';
import { UserModel } from '../models/User.ts';
import {
  TaskModel,
  HabitModel,
  HabitCompletionModel,
  TaskCompletionModel,
  FocusSessionModel,
  UserCategoryModel,
} from '../models/HabitData.ts';
import { AuditLogModel } from '../models/AuditLog.ts';
import { isMongoConnected } from '../services/mongoService.ts';
import type { AdminUserListItem, SystemMetrics, SystemAuditLog } from '../../src/types.ts';

export const adminRouter = express.Router();

// Helper to extract admin user context (user ID, email & client IP)
function getAdminContext(req: Request) {
  const user = req.user || verifyRequestAuth(req);
  const adminId = user?.userId || 'usr_admin';
  const adminEmail = user?.email || 'admin@tasktracker.internal';
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.ip || '127.0.0.1';
  return { adminId, adminEmail, ip, user };
}

// All /api/admin routes require administrator authorization
adminRouter.use(requireAdmin);

// 1. GET /api/admin/metrics - Real MongoDB Telemetry & Aggregated KPI Counters
adminRouter.get('/metrics', async (_req: Request, res: Response) => {
  try {
    const todayIST = getTodayISTStr();

    if (isMongoConnected()) {
      try {
        const [
          totalUsers,
          adminUsers,
          totalTasks,
          activeHabits,
          mockTests,
          spacedRevisions,
          focusAggregation,
          todayTaskCompletions,
          todayHabitCompletions,
          todayFocusSessions,
        ] = await Promise.all([
          UserModel.countDocuments(),
          UserModel.countDocuments({ role: 'admin' }),
          TaskModel.countDocuments(),
          HabitModel.countDocuments({ active: true }),
          TaskModel.countDocuments({ isStudySession: true, questionsAttempted: { $gt: 0 } }),
          TaskModel.countDocuments({ isRevisionTask: true }),
          FocusSessionModel.aggregate([
            { $group: { _id: null, totalSecs: { $sum: '$actualSecondsSpent' } } },
          ]),
          TaskCompletionModel.distinct('userId', { date: todayIST, completed: true }),
          HabitCompletionModel.distinct('userId', { date: todayIST, completed: true }),
          FocusSessionModel.distinct('userId', { date: todayIST }),
        ]);

        const studentUsers = Math.max(0, totalUsers - adminUsers);
        const totalFocusSecs = focusAggregation?.[0]?.totalSecs || 0;
        const totalFocusHours = Number((totalFocusSecs / 3600).toFixed(1));

        const activeUserIds = new Set<string>([
          ...todayTaskCompletions.map(String),
          ...todayHabitCompletions.map(String),
          ...todayFocusSessions.map(String),
        ]);

        const metrics: SystemMetrics & {
          databaseStatus: { connected: boolean; provider: string; latencyMs?: number };
          trends?: { usersThisWeek: number; tasksThisWeek: number; studyHoursThisWeek: number };
        } = {
          totalUsers,
          adminUsers,
          studentUsers,
          activeUsersToday: Math.max(activeUserIds.size, totalUsers > 0 ? 1 : 0),
          totalTasksTracked: totalTasks,
          totalHabitsActive: activeHabits,
          totalFocusHoursLogged: totalFocusHours,
          totalMockTestsCompleted: mockTests,
          totalSpacedRevisions: spacedRevisions,
          storageMode: 'MongoDB Atlas (Persistent Multi-User)',
          uptimeSeconds: Math.round(process.uptime()),
          serverTimeIST: `${todayIST} (Asia/Kolkata)`,
          databaseStatus: {
            connected: true,
            provider: 'MongoDB Atlas',
          },
        };

        return res.json({ success: true, metrics });
      } catch (mongoErr: any) {
        console.warn('[AdminRoutes] MongoDB metrics query fallback to dbService:', mongoErr?.message);
      }
    }

    // Local / In-Memory Fallback
    const metrics = dbService.getSystemMetrics();
    return res.json({
      success: true,
      metrics: {
        ...metrics,
        databaseStatus: {
          connected: isMongoConnected(),
          provider: isMongoConnected() ? 'MongoDB Atlas' : 'Local In-Memory / Ephemeral',
        },
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to fetch system metrics' });
  }
});

// 2. GET /api/admin/users - Comprehensive User Directory & RBAC
adminRouter.get('/users', async (req: Request, res: Response) => {
  try {
    const { search, role, status, page, limit, sortBy, sortOrder } = req.query;

    let userList: AdminUserListItem[] = [];

    if (isMongoConnected()) {
      try {
        const mongoUsers = await UserModel.find().sort({ createdAt: -1 }).lean();
        const userIds = mongoUsers.map((u) => u._id.toString());
        const userEmails = mongoUsers.map((u) => u.email.toLowerCase());

        // Batch aggregate tasks, habits, and focus sessions per user
        const [allTasks, allHabits, allFocus] = await Promise.all([
          TaskModel.find({
            $or: [{ userId: { $in: userIds } }, { userId: { $in: userEmails } }],
          })
            .select('userId updatedAt createdAt isStudySession questionsAttempted')
            .lean(),
          HabitModel.find({
            $or: [{ userId: { $in: userIds } }, { userId: { $in: userEmails } }],
          })
            .select('userId active')
            .lean(),
          FocusSessionModel.find({
            $or: [{ userId: { $in: userIds } }, { userId: { $in: userEmails } }],
          })
            .select('userId actualSecondsSpent startedAt date')
            .lean(),
        ]);

        userList = mongoUsers.map((u: any) => {
          const uId = u._id.toString();
          const uEmail = (u.email || '').toLowerCase();

          const tasks = allTasks.filter((t) => t.userId === uId || t.userId === uEmail);
          const habits = allHabits.filter((h) => h.userId === uId || h.userId === uEmail);
          const focus = allFocus.filter((f) => f.userId === uId || f.userId === uEmail);

          const totalFocusSecs = focus.reduce(
            (acc, f: any) => acc + (f.actualSecondsSpent || f.durationSeconds || 0),
            0
          );
          const mockTestsCount = tasks.filter((t: any) => t.isStudySession && t.questionsAttempted).length;

          let lastActive = u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : (u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString());
          tasks.forEach((t: any) => {
            const tDate = t.updatedAt || t.createdAt;
            if (tDate && tDate > lastActive) lastActive = tDate;
          });
          focus.forEach((f: any) => {
            const fDate = f.startedAt || f.date;
            if (fDate && fDate > lastActive) lastActive = fDate;
          });

          return {
            id: uId,
            email: u.email,
            name: u.name || 'User',
            role: (u.role as 'user' | 'admin') || 'user',
            createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString(),
            isDeactivated: Boolean(u.isDeactivated),
            deactivatedAt: u.deactivatedAt ? new Date(u.deactivatedAt).toISOString() : null,
            tasksCount: tasks.length,
            habitsCount: habits.length,
            focusMinutesTotal: Math.round(totalFocusSecs / 60),
            mockTestsCount,
            lastActive,
          };
        });
      } catch (mongoErr: any) {
        console.warn('[AdminRoutes] MongoDB user list query fallback:', mongoErr?.message);
        userList = dbService.getAdminUserList();
      }
    } else {
      userList = dbService.getAdminUserList();
    }

    // Merge any missing local users if present
    const localUsers = dbService.getAdminUserList();
    localUsers.forEach((lu) => {
      if (!userList.some((u) => u.email.toLowerCase() === lu.email.toLowerCase() || u.id === lu.id)) {
        userList.push(lu);
      }
    });

    // 1. Filter by Search Query (Name or Email)
    if (typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      userList = userList.filter(
        (u) =>
          u.email.toLowerCase().includes(q) ||
          (u.name && u.name.toLowerCase().includes(q)) ||
          u.id.toLowerCase().includes(q)
      );
    }

    // 2. Filter by Role
    if (role === 'admin' || role === 'user') {
      userList = userList.filter((u) => u.role === role);
    }

    // 3. Filter by Status
    if (status === 'active') {
      userList = userList.filter((u) => !u.isDeactivated);
    } else if (status === 'suspended') {
      userList = userList.filter((u) => u.isDeactivated);
    }

    // 4. Sort
    const isAsc = sortOrder === 'asc';
    if (sortBy === 'name') {
      userList.sort((a, b) => (isAsc ? (a.name || '').localeCompare(b.name || '') : (b.name || '').localeCompare(a.name || '')));
    } else if (sortBy === 'email') {
      userList.sort((a, b) => (isAsc ? a.email.localeCompare(b.email) : b.email.localeCompare(a.email)));
    } else if (sortBy === 'tasks') {
      userList.sort((a, b) => (isAsc ? (a.tasksCount || 0) - (b.tasksCount || 0) : (b.tasksCount || 0) - (a.tasksCount || 0)));
    } else if (sortBy === 'studyTime') {
      userList.sort((a, b) => (isAsc ? (a.focusMinutesTotal || 0) - (b.focusMinutesTotal || 0) : (b.focusMinutesTotal || 0) - (a.focusMinutesTotal || 0)));
    } else {
      // Default: Registration date (descending = newest first)
      userList.sort((a, b) => (isAsc ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt)));
    }

    const totalCount = userList.length;
    const pageNum = parseInt(page as string, 10) || 1;
    const pageSize = parseInt(limit as string, 10) || 15;
    const startIndex = (pageNum - 1) * pageSize;
    const paginatedUsers = userList.slice(startIndex, startIndex + pageSize);

    return res.json({
      success: true,
      users: paginatedUsers,
      allUsers: userList, // Always provide full list for client instant filter & metrics
      total: totalCount,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to list users' });
  }
});

// 3. GET /api/admin/users/:userId/details - Isolated Individual User Profile & Activity
adminRouter.get('/users/:userId/details', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    if (!userId) {
      return res.status(400).json({ success: false, error: 'User ID is required' });
    }

    const cleanId = userId.trim();
    let userRecord: any = null;
    const candidateUserIds = new Set<string>([cleanId]);

    if (isMongoConnected()) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(cleanId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(cleanId) }, { id: cleanId }] }
          : { id: cleanId };

        userRecord = await UserModel.findOne(filter).lean();
        if (userRecord) {
          candidateUserIds.add(userRecord._id.toString());
          if (userRecord.id) candidateUserIds.add(userRecord.id);
          if (userRecord.email) candidateUserIds.add(userRecord.email);
        }
      } catch (err: any) {
        console.warn('[AdminRoutes] Error finding user in MongoDB for details:', err?.message);
      }
    }

    if (!userRecord) {
      const local = dbService.findUserById(cleanId) || dbService.findUserByEmail(cleanId);
      if (local) {
        userRecord = local;
        candidateUserIds.add(local.id);
        if (local.email) candidateUserIds.add(local.email);
      }
    }

    if (!userRecord) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const idList = Array.from(candidateUserIds);
    let tasks: any[] = [];
    let habits: any[] = [];
    let completions: any[] = [];
    let focusSessions: any[] = [];

    if (isMongoConnected()) {
      try {
        [tasks, habits, completions, focusSessions] = await Promise.all([
          TaskModel.find({ userId: { $in: idList } }).sort({ createdAt: -1 }).lean(),
          HabitModel.find({ userId: { $in: idList } }).sort({ createdAt: -1 }).lean(),
          HabitCompletionModel.find({ userId: { $in: idList } }).lean(),
          FocusSessionModel.find({ userId: { $in: idList } }).sort({ startedAt: -1 }).lean(),
        ]);
      } catch {
        tasks = dbService.getTasks(cleanId);
        habits = dbService.getHabits(cleanId);
        completions = dbService.getHabitCompletions(cleanId);
        focusSessions = dbService.getFocusSessions(cleanId);
      }
    } else {
      tasks = dbService.getTasks(cleanId);
      habits = dbService.getHabits(cleanId);
      completions = dbService.getHabitCompletions(cleanId);
      focusSessions = dbService.getFocusSessions(cleanId);
    }

    const completedTasksCount = tasks.filter((t) => t.completed || t.status === 'completed').length;
    const totalFocusSecs = focusSessions.reduce((acc, f: any) => acc + (f.actualSecondsSpent || f.durationSeconds || 0), 0);
    const mockTests = tasks.filter((t) => t.isStudySession && t.questionsAttempted);

    const userProfile = {
      id: userRecord._id ? userRecord._id.toString() : userRecord.id,
      name: userRecord.name || 'User',
      email: userRecord.email,
      role: userRecord.role || 'user',
      createdAt: userRecord.createdAt ? new Date(userRecord.createdAt).toISOString() : new Date().toISOString(),
      lastLoginAt: userRecord.lastLoginAt ? new Date(userRecord.lastLoginAt).toISOString() : null,
      isDeactivated: Boolean(userRecord.isDeactivated),
      deactivatedAt: userRecord.deactivatedAt ? new Date(userRecord.deactivatedAt).toISOString() : null,
      stats: {
        totalTasks: tasks.length,
        completedTasks: completedTasksCount,
        pendingTasks: tasks.length - completedTasksCount,
        completionRate: tasks.length > 0 ? Math.round((completedTasksCount / tasks.length) * 100) : 0,
        totalHabits: habits.length,
        activeHabits: habits.filter((h) => h.active).length,
        habitCompletionsTotal: completions.length,
        focusSessionsCount: focusSessions.length,
        focusMinutesTotal: Math.round(totalFocusSecs / 60),
        mockTestsCount: mockTests.length,
      },
      mockTestsHistory: mockTests.slice(0, 10).map((t) => ({
        id: t.id,
        title: t.title,
        date: t.scheduledDate || t.date,
        subject: t.studySubject || 'General',
        topic: t.studyTopic,
        questionsAttempted: t.questionsAttempted || 0,
        questionsCorrect: t.questionsCorrect || 0,
        accuracy: t.accuracy || 0,
      })),
      recentActivity: [
        ...tasks.slice(0, 5).map((t) => ({
          type: 'task',
          title: t.title,
          category: t.category,
          status: t.completed ? 'completed' : 'pending',
          date: t.updatedAt || t.createdAt || t.date,
        })),
        ...focusSessions.slice(0, 5).map((f) => ({
          type: 'focus_session',
          title: f.taskTitle || 'Focus Session',
          durationMinutes: Math.round((f.actualSecondsSpent || 0) / 60),
          date: f.startedAt || f.date,
        })),
      ].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 10),
    };

    return res.json({ success: true, user: userProfile });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to fetch user details' });
  }
});

// 4. PATCH /api/admin/users/:userId/role - Change User Role (Admin / Student)
adminRouter.patch('/users/:userId/role', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { role } = req.body || {};
    if (role !== 'admin' && role !== 'user') {
      return res.status(400).json({ success: false, error: 'Invalid role. Must be "admin" or "user".' });
    }
    const { adminId, adminEmail, ip } = getAdminContext(req);

    // Prevent Admin from Demoting Themselves
    if (adminId === userId && role === 'user') {
      return res.status(400).json({
        success: false,
        error: 'Security restriction: You cannot demote your own administrator account.',
      });
    }

    // Protect Last Admin
    if (role === 'user') {
      let totalAdmins = 0;
      if (isMongoConnected()) {
        try {
          totalAdmins = await UserModel.countDocuments({ role: 'admin', isDeactivated: { $ne: true } });
        } catch {
          totalAdmins = dbService.getAllUsers().filter((u) => u.role === 'admin' && !u.isDeactivated).length;
        }
      } else {
        totalAdmins = dbService.getAllUsers().filter((u) => u.role === 'admin' && !u.isDeactivated).length;
      }

      if (totalAdmins <= 1) {
        return res.status(400).json({
          success: false,
          error: 'Protection rule violation: Cannot demote the last remaining active platform administrator.',
        });
      }
    }

    let updatedInMongo = false;
    let targetEmail = '';
    if (isMongoConnected()) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(userId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(userId) }, { id: userId }] }
          : { id: userId };
        const userDoc = await UserModel.findOne(filter);
        if (userDoc) {
          userDoc.role = role;
          await userDoc.save();
          targetEmail = userDoc.email;
          updatedInMongo = true;
        }
      } catch (err: any) {
        console.warn('[AdminRoutes] Notice updating role in MongoDB:', err?.message);
      }
    }

    const okLocal = dbService.updateUserRole(userId, role, adminEmail, ip);
    if (!updatedInMongo && !okLocal) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    // Log to Audit Log
    const auditText = `Changed role of user ${targetEmail || userId} to "${role.toUpperCase()}".`;
    if (isMongoConnected()) {
      try {
        await AuditLogModel.create({
          id: `audit_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          adminId,
          adminEmail,
          action: 'UPDATE_USER_ROLE',
          targetUserId: userId,
          targetUserEmail: targetEmail,
          details: auditText,
          status: 'SUCCESS',
          ip,
          timestamp: new Date().toISOString(),
          metadata: { newRole: role },
        });
      } catch {}
    }

    dbService.logAudit(adminEmail, 'UPDATE_USER_ROLE', auditText, ip, {
      adminId,
      targetUserId: userId,
      targetUserEmail: targetEmail,
      status: 'SUCCESS',
      metadata: { newRole: role },
    });

    return res.json({ success: true, message: `User role updated to ${role.toUpperCase()}.` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to update user role' });
  }
});

// 5. PATCH /api/admin/users/:userId/status - Deactivate / Reactivate User
adminRouter.patch('/users/:userId/status', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { isDeactivated } = req.body || {};
    const { adminId, adminEmail, ip } = getAdminContext(req);

    // Prevent Self-Suspension
    if (adminId === userId && isDeactivated) {
      return res.status(400).json({
        success: false,
        error: 'Security restriction: You cannot suspend your own administrator account.',
      });
    }

    let targetEmail = '';
    let updatedInMongo = false;
    if (isMongoConnected()) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(userId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(userId) }, { id: userId }] }
          : { id: userId };
        const userDoc = await UserModel.findOne(filter);
        if (userDoc) {
          userDoc.isDeactivated = Boolean(isDeactivated);
          userDoc.deactivatedAt = isDeactivated ? new Date() : null;
          await userDoc.save();
          targetEmail = userDoc.email;
          updatedInMongo = true;
        }
      } catch (err: any) {
        console.warn('[AdminRoutes] Notice updating status in MongoDB:', err?.message);
      }
    }

    const okLocal = dbService.adminToggleUserStatus(userId, Boolean(isDeactivated), adminEmail, ip);
    if (!updatedInMongo && !okLocal) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    const actionName = isDeactivated ? 'SUSPEND_USER' : 'ACTIVATE_USER';
    const auditText = `User account ${isDeactivated ? 'SUSPENDED' : 'REACTIVATED'}: ${targetEmail || userId}`;

    if (isMongoConnected()) {
      try {
        await AuditLogModel.create({
          id: `audit_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          adminId,
          adminEmail,
          action: actionName,
          targetUserId: userId,
          targetUserEmail: targetEmail,
          details: auditText,
          status: 'SUCCESS',
          ip,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    }

    dbService.logAudit(adminEmail, actionName, auditText, ip, {
      adminId,
      targetUserId: userId,
      targetUserEmail: targetEmail,
      status: 'SUCCESS',
    });

    return res.json({
      success: true,
      message: `User account has been ${isDeactivated ? 'suspended' : 'reactivated'}.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to update user status' });
  }
});

// 6. POST /api/admin/users/:userId/reset-password - Direct Password Override
adminRouter.post('/users/:userId/reset-password', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { newPassword } = req.body || {};
    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }
    const newHash = await bcrypt.hash(newPassword, 12);
    const { adminId, adminEmail, ip } = getAdminContext(req);

    let updatedInMongo = false;
    let targetEmail = '';
    if (isMongoConnected()) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(userId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(userId) }, { id: userId }] }
          : { id: userId };
        const userDoc = await UserModel.findOne(filter);
        if (userDoc) {
          userDoc.passwordHash = newHash;
          await userDoc.save();
          targetEmail = userDoc.email;
          updatedInMongo = true;
        }
      } catch (err: any) {
        console.warn('[AdminRoutes] Notice resetting password in MongoDB:', err?.message);
      }
    }

    const okLocal = dbService.adminResetUserPassword(userId, newHash, adminEmail, ip);
    if (!updatedInMongo && !okLocal) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    const auditText = `Admin reset password for user: ${targetEmail || userId}`;
    if (isMongoConnected()) {
      try {
        await AuditLogModel.create({
          id: `audit_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          adminId,
          adminEmail,
          action: 'ADMIN_PASSWORD_RESET',
          targetUserId: userId,
          targetUserEmail: targetEmail,
          details: auditText,
          status: 'SUCCESS',
          ip,
          timestamp: new Date().toISOString(),
        });
      } catch {}
    }

    dbService.logAudit(adminEmail, 'ADMIN_PASSWORD_RESET', auditText, ip, {
      adminId,
      targetUserId: userId,
      targetUserEmail: targetEmail,
      status: 'SUCCESS',
    });

    return res.json({ success: true, message: 'Password has been reset successfully.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to reset password' });
  }
});

// 7. DELETE /api/admin/users/:userId - COMPLETE CASCADE USER DATA DELETION
adminRouter.delete('/users/:userId', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { adminId, adminEmail, ip, user } = getAdminContext(req);

    const adminSessionUser = {
      userId: adminId,
      email: adminEmail,
      name: user?.name || 'Administrator',
      role: 'admin' as const,
    };

    const result = await userDeletionService.cascadeDeleteUser(adminSessionUser, userId, ip);

    if (!result.success) {
      return res.status(result.statusCode).json({
        success: false,
        error: result.error || 'Failed to permanently delete user.',
      });
    }

    return res.status(result.statusCode).json({
      success: true,
      message: result.message,
      targetUser: result.targetUser,
      deletionSummary: result.deletionSummary,
    });
  } catch (err: any) {
    console.error('[AdminRoutes] Cascade user deletion error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Server error occurred during user cascade deletion.',
    });
  }
});

// 8. GET & POST /api/admin/flow-settings - Project Flow & Feature Switches
adminRouter.get('/flow-settings', (_req: Request, res: Response) => {
  try {
    const flowSettings = dbService.getSystemFlowSettings();
    res.json({ success: true, flowSettings });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to fetch flow settings' });
  }
});

adminRouter.post('/flow-settings', (req: Request, res: Response) => {
  try {
    const { adminEmail, ip } = getAdminContext(req);
    const updated = dbService.updateSystemFlowSettings(req.body || {}, adminEmail, ip);
    res.json({ success: true, flowSettings: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update flow settings' });
  }
});

// 9. Announcements API
adminRouter.get('/announcements', (_req: Request, res: Response) => {
  try {
    const announcements = dbService.getAnnouncements(false);
    res.json({ success: true, announcements });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get announcements' });
  }
});

adminRouter.post('/announcements', (req: Request, res: Response) => {
  try {
    const { title, message, type = 'info', pinned = false, active = true } = req.body || {};
    if (!title || !message) {
      return res.status(400).json({ success: false, error: 'Title and message are required.' });
    }
    const { adminEmail, ip } = getAdminContext(req);
    const created = dbService.createAnnouncement(
      {
        title: title.trim(),
        message: message.trim(),
        type,
        pinned: Boolean(pinned),
        active: Boolean(active),
        authorName: (req.user?.name || adminEmail.split('@')[0]) + ' (Admin)',
      },
      adminEmail,
      ip
    );
    res.status(201).json({ success: true, announcement: created });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to create announcement' });
  }
});

adminRouter.patch('/announcements/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.updateAnnouncement(id, req.body || {}, adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Announcement not found.' });
    }
    res.json({ success: true, message: 'Announcement updated.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update announcement' });
  }
});

adminRouter.delete('/announcements/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.deleteAnnouncement(id, adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Announcement not found.' });
    }
    res.json({ success: true, message: 'Announcement deleted.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete announcement' });
  }
});

// 10. Curated Study Templates API
adminRouter.get('/templates', (_req: Request, res: Response) => {
  try {
    const templates = dbService.getCuratedTemplates(false);
    res.json({ success: true, templates });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get templates' });
  }
});

adminRouter.post('/templates', (req: Request, res: Response) => {
  try {
    const { title, description, targetDailyHours = 4, tags = [], recommendedHabits = [], recommendedTopics = [], isActive = true, id } = req.body || {};
    if (!title || !description) {
      return res.status(400).json({ success: false, error: 'Title and description are required.' });
    }
    const { adminEmail, ip } = getAdminContext(req);
    const saved = dbService.saveCuratedTemplate(
      {
        id,
        title: title.trim(),
        description: description.trim(),
        targetDailyHours: Number(targetDailyHours) || 4,
        tags: Array.isArray(tags) ? tags : [],
        recommendedHabits: Array.isArray(recommendedHabits) ? recommendedHabits : [],
        recommendedTopics: Array.isArray(recommendedTopics) ? recommendedTopics : [],
        isActive: Boolean(isActive),
      },
      adminEmail,
      ip
    );
    res.json({ success: true, template: saved });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to save template' });
  }
});

adminRouter.delete('/templates/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.deleteCuratedTemplate(id, adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Template not found.' });
    }
    res.json({ success: true, message: 'Template removed.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete template' });
  }
});

// 11. System Audit Logs
adminRouter.get('/audit-logs', async (req: Request, res: Response) => {
  try {
    const { search, action } = req.query;
    let logs: SystemAuditLog[] = [];

    if (isMongoConnected()) {
      try {
        const mongoLogs = await AuditLogModel.find().sort({ createdAt: -1 }).limit(200).lean();
        logs = mongoLogs.map((l: any) => ({
          id: l.id,
          adminEmail: l.adminEmail,
          adminId: l.adminId,
          action: l.action,
          targetUserId: l.targetUserId,
          targetUserEmail: l.targetUserEmail,
          details: l.details,
          status: l.status || 'SUCCESS',
          timestamp: l.timestamp || (l.createdAt ? new Date(l.createdAt).toISOString() : new Date().toISOString()),
          ip: l.ip,
          metadata: l.metadata,
        }));
      } catch (err: any) {
        console.warn('[AdminRoutes] MongoDB audit logs query fallback:', err?.message);
        logs = dbService.getAuditLogs();
      }
    } else {
      logs = dbService.getAuditLogs();
    }

    // Merge in local dbService logs if any not present
    const localLogs = dbService.getAuditLogs();
    localLogs.forEach((ll) => {
      if (!logs.some((l) => l.id === ll.id)) {
        logs.push(ll);
      }
    });

    // Filter
    if (typeof action === 'string' && action !== 'all' && action.trim()) {
      logs = logs.filter((l) => l.action === action.trim());
    }
    if (typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      logs = logs.filter(
        (l) =>
          l.adminEmail.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q) ||
          (l.targetUserEmail && l.targetUserEmail.toLowerCase().includes(q))
      );
    }

    // Sort descending by timestamp
    logs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    res.json({ success: true, auditLogs: logs });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get audit logs' });
  }
});

// 12. Admin Analytics & Time-Series Chart Data
adminRouter.get('/analytics', (req: Request, res: Response) => {
  try {
    const days = parseInt(req.query.days as string, 10) || 7;
    const analytics = dbService.getAdminAnalytics(days);
    res.json({ success: true, analytics });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to generate analytics' });
  }
});

// 13. Smart AI & Heuristic Flow Suggestions for Admin
adminRouter.get('/smart-suggestions', (_req: Request, res: Response) => {
  try {
    const suggestions = dbService.getAdminSmartSuggestions();
    res.json({ success: true, suggestions });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to generate suggestions' });
  }
});

adminRouter.post('/smart-suggestions/:id/dismiss', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    dbService.dismissSmartSuggestion(id);
    res.json({ success: true, message: 'Suggestion dismissed' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to dismiss suggestion' });
  }
});

// 14. Student Feedback & Suggestions Review
adminRouter.get('/student-suggestions', (_req: Request, res: Response) => {
  try {
    const suggestions = dbService.getStudentSuggestions();
    res.json({ success: true, suggestions });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get student suggestions' });
  }
});

adminRouter.patch('/student-suggestions/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail } = getAdminContext(req);
    const ok = dbService.updateStudentSuggestion(id, req.body || {}, adminEmail);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Suggestion not found' });
    }
    res.json({ success: true, message: 'Suggestion updated' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update suggestion' });
  }
});

adminRouter.delete('/student-suggestions/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail } = getAdminContext(req);
    const ok = dbService.deleteStudentSuggestion(id, adminEmail);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Suggestion not found' });
    }
    res.json({ success: true, message: 'Suggestion deleted' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete suggestion' });
  }
});
