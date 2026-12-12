import express, { type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { dbService, getTodayISTStr } from '../services/dbService.ts';
import { authService } from '../services/authService.ts';
import { requireAdmin, verifyRequestAuth } from '../middleware/authMiddleware.ts';
import { userDeletionService } from '../services/userDeletionService.ts';
import { platformConfigService } from '../services/platformConfigService.ts';
import { UserModel } from '../models/User.ts';
import {
  TaskModel,
  HabitModel,
  HabitCompletionModel,
  TaskCompletionModel,
  FocusSessionModel,
} from '../models/HabitData.ts';
import { AuditLogModel } from '../models/AuditLog.ts';
import { isMongoConnected } from '../services/mongoService.ts';
import {
  classifyMongoPersistenceError,
  DatabasePersistenceError,
  ensureAuthoritativeMongoReady,
  sendMongoPersistenceError,
} from '../utils/mongoPersistence.ts';
import type { AdminUserListItem, SystemMetrics, SystemAuditLog } from '../../src/types.ts';

export const adminRouter = express.Router();

// Prevent caching of sensitive administrator API responses across browsers/CDNs
adminRouter.use((_req: Request, res: Response, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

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
    const useMongo = await ensureAuthoritativeMongoReady('GET /api/admin/metrics');

    if (useMongo) {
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
        throw classifyMongoPersistenceError(mongoErr, 'GET /api/admin/metrics');
      }
    }

    // Local non-Vercel development fallback (when MONGODB_URI is not configured)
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
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /metrics error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to fetch system metrics' });
  }
});

// 2. GET /api/admin/users - Comprehensive User Directory & RBAC
adminRouter.get('/users', async (req: Request, res: Response) => {
  try {
    const { search, role, status, page, limit, sortBy, sortOrder } = req.query;
    const useMongo = await ensureAuthoritativeMongoReady('GET /api/admin/users');

    let userList: AdminUserListItem[] = [];

    if (useMongo) {
      try {
        const mongoUsers = await UserModel.find()
          .select('-passwordHash -dailyNotes -dailyPriorities -streakProtection -dailyStudyTargets')
          .sort({ createdAt: -1 })
          .lean();
        const userIds = mongoUsers.map((u) => u._id.toString());
        const userEmails = mongoUsers.map((u) => u.email.toLowerCase());

        const userMatchValues = Array.from(new Set([...userIds, ...userEmails]));

        // Aggregate per-user KPIs directly inside MongoDB instead of streaming full collections into Node RAM
        const [taskStatsAgg, habitStatsAgg, focusStatsAgg] =
          userMatchValues.length > 0
            ? await Promise.all([
                TaskModel.aggregate([
                  { $match: { userId: { $in: userMatchValues } } },
                  {
                    $group: {
                      _id: '$userId',
                      tasksCount: { $sum: 1 },
                      mockTestsCount: {
                        $sum: {
                          $cond: [
                            {
                              $and: [
                                { $eq: ['$isStudySession', true] },
                                { $gt: [{ $ifNull: ['$questionsAttempted', 0] }, 0] },
                              ],
                            },
                            1,
                            0,
                          ],
                        },
                      },
                      maxUpdatedAt: { $max: '$updatedAt' },
                      maxCreatedAt: { $max: '$createdAt' },
                    },
                  },
                ]),
                HabitModel.aggregate([
                  { $match: { userId: { $in: userMatchValues } } },
                  {
                    $group: {
                      _id: '$userId',
                      habitsCount: { $sum: 1 },
                    },
                  },
                ]),
                FocusSessionModel.aggregate([
                  { $match: { userId: { $in: userMatchValues } } },
                  {
                    $group: {
                      _id: '$userId',
                      totalFocusSecs: {
                        $sum: { $ifNull: ['$actualSecondsSpent', { $ifNull: ['$durationSeconds', 0] }] },
                      },
                      maxStartedAt: { $max: '$startedAt' },
                      maxDate: { $max: '$date' },
                    },
                  },
                ]),
              ])
            : [[], [], []];

        const taskStatsByKey = new Map<string, any>(taskStatsAgg.map((row: any) => [String(row._id), row]));
        const habitStatsByKey = new Map<string, any>(habitStatsAgg.map((row: any) => [String(row._id), row]));
        const focusStatsByKey = new Map<string, any>(focusStatsAgg.map((row: any) => [String(row._id), row]));

        userList = mongoUsers.map((u: any) => {
          const uId = u._id.toString();
          const uEmail = (u.email || '').toLowerCase();

          const tById = taskStatsByKey.get(uId);
          const tByEmail = uEmail !== uId ? taskStatsByKey.get(uEmail) : undefined;
          const hById = habitStatsByKey.get(uId);
          const hByEmail = uEmail !== uId ? habitStatsByKey.get(uEmail) : undefined;
          const fById = focusStatsByKey.get(uId);
          const fByEmail = uEmail !== uId ? focusStatsByKey.get(uEmail) : undefined;

          const tasksCount = (tById?.tasksCount || 0) + (tByEmail?.tasksCount || 0);
          const habitsCount = (hById?.habitsCount || 0) + (hByEmail?.habitsCount || 0);
          const totalFocusSecs = (fById?.totalFocusSecs || 0) + (fByEmail?.totalFocusSecs || 0);
          const mockTestsCount = (tById?.mockTestsCount || 0) + (tByEmail?.mockTestsCount || 0);

          let lastActive = u.lastLoginAt
            ? new Date(u.lastLoginAt).toISOString()
            : u.createdAt
              ? new Date(u.createdAt).toISOString()
              : new Date().toISOString();

          for (const candidate of [
            tById?.maxUpdatedAt,
            tById?.maxCreatedAt,
            tByEmail?.maxUpdatedAt,
            tByEmail?.maxCreatedAt,
            fById?.maxStartedAt,
            fById?.maxDate,
            fByEmail?.maxStartedAt,
            fByEmail?.maxDate,
          ]) {
            if (typeof candidate === 'string' && candidate > lastActive) {
              lastActive = candidate;
            }
          }

          return {
            id: uId,
            email: u.email,
            name: u.name || 'User',
            role: (u.role as 'user' | 'admin') || 'user',
            createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString(),
            isDeactivated: Boolean(u.isDeactivated),
            deactivatedAt: u.deactivatedAt ? new Date(u.deactivatedAt).toISOString() : null,
            tasksCount,
            habitsCount,
            focusMinutesTotal: Math.round(totalFocusSecs / 60),
            mockTestsCount,
            lastActive,
          };
        });
      } catch (mongoErr: any) {
        throw classifyMongoPersistenceError(mongoErr, 'GET /api/admin/users');
      }
    } else {
      userList = dbService.getAdminUserList();
    }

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
      allUsers: userList,
      total: totalCount,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /users error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to list users' });
  }
});

// 3. GET /api/admin/users/:userId/details - Isolated Individual User Profile & Activity
adminRouter.get('/users/:userId/details', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    if (!userId) {
      return res.status(400).json({ success: false, error: 'User ID is required' });
    }

    const useMongo = await ensureAuthoritativeMongoReady('GET /api/admin/users/:userId/details');
    const cleanId = userId.trim();
    let userRecord: any = null;
    const candidateUserIds = new Set<string>([cleanId]);

    if (useMongo) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(cleanId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(cleanId) }, { id: cleanId }] }
          : { id: cleanId };

        userRecord = await UserModel.findOne(filter)
          .select('-passwordHash -dailyNotes -dailyPriorities -streakProtection -dailyStudyTargets')
          .lean();
        if (userRecord) {
          candidateUserIds.add(userRecord._id.toString());
          if (userRecord.id) candidateUserIds.add(userRecord.id);
          if (userRecord.email) candidateUserIds.add(userRecord.email);
        }
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'GET /api/admin/users/:userId/details');
      }
    } else {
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
    let habitCompletionsTotal = 0;
    let focusSessions: any[] = [];

    if (useMongo) {
      try {
        [tasks, habits, habitCompletionsTotal, focusSessions] = await Promise.all([
          TaskModel.find({ userId: { $in: idList } })
            .select(
              'id title category date scheduledDate completed status createdAt updatedAt isStudySession studySubject studyTopic questionsAttempted questionsCorrect accuracy'
            )
            .sort({ createdAt: -1 })
            .lean(),
          HabitModel.find({ userId: { $in: idList } })
            .select('id active createdAt')
            .sort({ createdAt: -1 })
            .lean(),
          HabitCompletionModel.countDocuments({ userId: { $in: idList } }),
          FocusSessionModel.find({ userId: { $in: idList } })
            .select('taskTitle actualSecondsSpent durationSeconds startedAt date')
            .sort({ startedAt: -1 })
            .lean(),
        ]);
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'GET /api/admin/users/:userId/details');
      }
    } else {
      tasks = dbService.getTasks(cleanId);
      habits = dbService.getHabits(cleanId);
      habitCompletionsTotal = dbService.getHabitCompletions(cleanId).length;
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
        habitCompletionsTotal,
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
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /users/:id error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to fetch user details' });
  }
});

// 4. PATCH /api/admin/users/:userId/role - Change User Role (Admin / Student) + Invalidate Old Sessions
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

    const useMongo = await ensureAuthoritativeMongoReady('PATCH /api/admin/users/:userId/role');

    // Protect Last Admin
    if (role === 'user') {
      let totalAdmins = 0;
      if (useMongo) {
        try {
          totalAdmins = await UserModel.countDocuments({ role: 'admin', isDeactivated: { $ne: true } });
        } catch (mongoErr: any) {
          throw classifyMongoPersistenceError(mongoErr, 'PATCH /api/admin/users/:userId/role');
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
    const affectedIds = new Set<string>([userId]);
    let newTokenVersion: number | undefined;

    if (useMongo) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(userId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(userId) }, { id: userId }] }
          : { id: userId };
        const userDoc = await UserModel.findOne(filter);
        if (userDoc) {
          const resolvedId = userDoc._id.toString();
          if (resolvedId === adminId && role === 'user') {
            return res.status(400).json({
              success: false,
              error: 'Security restriction: You cannot demote your own administrator account.',
            });
          }
          userDoc.role = role;
          userDoc.tokenVersion = (typeof userDoc.tokenVersion === 'number' ? userDoc.tokenVersion : 0) + 1;
          await userDoc.save();
          newTokenVersion = userDoc.tokenVersion;
          targetEmail = userDoc.email;
          affectedIds.add(resolvedId);
          updatedInMongo = true;
        }
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'PATCH /api/admin/users/:userId/role');
      }
    }

    const okLocal = useMongo ? false : dbService.updateUserRole(userId, role, adminEmail, ip);
    if (useMongo && updatedInMongo) {
      // Keep local mirror aligned if present
      dbService.updateUserRole(userId, role, adminEmail, ip);
    }

    if (!updatedInMongo && !okLocal) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    // Immediately invalidate prior sessions for this user across instances (tokenVersion bump)
    const localRecord = dbService.findUserById(userId) as any;
    const minTokenVersion =
      typeof newTokenVersion === 'number'
        ? newTokenVersion
        : typeof localRecord?.tokenVersion === 'number'
          ? localRecord.tokenVersion
          : undefined;
    authService.invalidateUserSessions(Array.from(affectedIds), { minTokenVersion });

    // Log to Audit Log
    const auditText = `Changed role of user ${targetEmail || userId} to "${role.toUpperCase()}".`;
    if (useMongo) {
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
          metadata: { newRole: role, sessionsInvalidated: true },
        });
      } catch {}
    }

    dbService.logAudit(adminEmail, 'UPDATE_USER_ROLE', auditText, ip, {
      adminId,
      targetUserId: userId,
      targetUserEmail: targetEmail,
      status: 'SUCCESS',
      metadata: { newRole: role, sessionsInvalidated: true },
    });

    return res.json({
      success: true,
      message: `User role updated to ${role.toUpperCase()}. Existing sessions have been invalidated.`,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] PATCH /users/:id/role error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to update user role' });
  }
});

// 5. PATCH /api/admin/users/:userId/status - Deactivate / Reactivate User + Session Invalidation
adminRouter.patch('/users/:userId/status', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { isDeactivated } = req.body || {};
    const deactivate = Boolean(isDeactivated);
    const { adminId, adminEmail, ip } = getAdminContext(req);

    // Prevent Self-Suspension
    if (adminId === userId && deactivate) {
      return res.status(400).json({
        success: false,
        error: 'Security restriction: You cannot suspend your own administrator account.',
      });
    }

    const useMongo = await ensureAuthoritativeMongoReady('PATCH /api/admin/users/:userId/status');

    let targetEmail = '';
    let updatedInMongo = false;
    const affectedIds = new Set<string>([userId]);
    let newTokenVersion: number | undefined;

    if (useMongo) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(userId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(userId) }, { id: userId }] }
          : { id: userId };
        const userDoc = await UserModel.findOne(filter);
        if (userDoc) {
          const resolvedId = userDoc._id.toString();
          if (resolvedId === adminId && deactivate) {
            return res.status(400).json({
              success: false,
              error: 'Security restriction: You cannot suspend your own administrator account.',
            });
          }
          userDoc.isDeactivated = deactivate;
          userDoc.deactivatedAt = deactivate ? new Date() : null;
          if (deactivate) {
            userDoc.tokenVersion = (typeof userDoc.tokenVersion === 'number' ? userDoc.tokenVersion : 0) + 1;
            newTokenVersion = userDoc.tokenVersion;
          }
          await userDoc.save();
          targetEmail = userDoc.email;
          affectedIds.add(resolvedId);
          updatedInMongo = true;
        }
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'PATCH /api/admin/users/:userId/status');
      }
    }

    const okLocal = useMongo ? false : dbService.adminToggleUserStatus(userId, deactivate, adminEmail, ip);
    if (useMongo && updatedInMongo) {
      dbService.adminToggleUserStatus(userId, deactivate, adminEmail, ip);
    }

    if (!updatedInMongo && !okLocal) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    if (deactivate) {
      const localRecord = dbService.findUserById(userId) as any;
      const minTokenVersion =
        typeof newTokenVersion === 'number'
          ? newTokenVersion
          : typeof localRecord?.tokenVersion === 'number'
            ? localRecord.tokenVersion
            : undefined;
      authService.invalidateUserSessions(Array.from(affectedIds), {
        isDeactivated: true,
        minTokenVersion,
      });
    } else {
      authService.markUserReactivated(Array.from(affectedIds));
    }

    const actionName = deactivate ? 'SUSPEND_USER' : 'ACTIVATE_USER';
    const auditText = `User account ${deactivate ? 'SUSPENDED' : 'REACTIVATED'}: ${targetEmail || userId}`;

    if (useMongo) {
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
      message: `User account has been ${deactivate ? 'suspended' : 'reactivated'}.`,
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] PATCH /users/:id/status error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to update user status' });
  }
});

// 6. POST /api/admin/users/:userId/reset-password - Direct Password Override + Session Invalidation
adminRouter.post('/users/:userId/reset-password', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { newPassword } = req.body || {};
    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }
    if (Buffer.byteLength(newPassword, 'utf8') > 72) {
      return res.status(400).json({ success: false, error: 'New password must be 72 characters or fewer.' });
    }

    const useMongo = await ensureAuthoritativeMongoReady('POST /api/admin/users/:userId/reset-password');
    const newHash = await bcrypt.hash(newPassword, 12);
    const { adminId, adminEmail, ip } = getAdminContext(req);

    let updatedInMongo = false;
    let targetEmail = '';
    const affectedIds = new Set<string>([userId]);
    let newTokenVersion: number | undefined;

    if (useMongo) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(userId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(userId) }, { id: userId }] }
          : { id: userId };
        const userDoc = await UserModel.findOne(filter);
        if (userDoc) {
          userDoc.passwordHash = newHash;
          userDoc.tokenVersion = (typeof userDoc.tokenVersion === 'number' ? userDoc.tokenVersion : 0) + 1;
          await userDoc.save();
          newTokenVersion = userDoc.tokenVersion;
          targetEmail = userDoc.email;
          affectedIds.add(userDoc._id.toString());
          updatedInMongo = true;
        }
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'POST /api/admin/users/:userId/reset-password');
      }
    }

    const okLocal = useMongo ? false : dbService.adminResetUserPassword(userId, newHash, adminEmail, ip);
    if (useMongo && updatedInMongo) {
      dbService.adminResetUserPassword(userId, newHash, adminEmail, ip);
    }

    if (!updatedInMongo && !okLocal) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    // Immediately invalidate all existing sessions for the target user
    const localRecord = dbService.findUserById(userId) as any;
    const minTokenVersion =
      typeof newTokenVersion === 'number'
        ? newTokenVersion
        : typeof localRecord?.tokenVersion === 'number'
          ? localRecord.tokenVersion
          : undefined;
    authService.invalidateUserSessions(Array.from(affectedIds), { minTokenVersion });

    const auditText = `Admin reset password for user: ${targetEmail || userId}`;
    if (useMongo) {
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
          metadata: { sessionsInvalidated: true },
        });
      } catch {}
    }

    dbService.logAudit(adminEmail, 'ADMIN_PASSWORD_RESET', auditText, ip, {
      adminId,
      targetUserId: userId,
      targetUserEmail: targetEmail,
      status: 'SUCCESS',
      metadata: { sessionsInvalidated: true },
    });

    return res.json({
      success: true,
      message: 'Password has been reset successfully. Existing user sessions have been invalidated.',
    });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] POST /users/:id/reset-password error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to reset password' });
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
    console.error('[AdminRoutes] Cascade user deletion error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Server error occurred during user cascade deletion.',
    });
  }
});

// 8. GET & POST /api/admin/flow-settings - Project Flow & Feature Switches (Persistent MongoDB)
adminRouter.get('/flow-settings', async (_req: Request, res: Response) => {
  try {
    const flowSettings = await platformConfigService.getSystemFlowSettings();
    return res.json({ success: true, flowSettings });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /flow-settings error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to fetch flow settings' });
  }
});

adminRouter.post('/flow-settings', async (req: Request, res: Response) => {
  try {
    const { adminId, adminEmail, ip } = getAdminContext(req);
    const updated = await platformConfigService.updateSystemFlowSettings(req.body || {}, {
      adminId,
      adminEmail,
      ip,
    });
    return res.json({ success: true, flowSettings: updated });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] POST /flow-settings error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to update flow settings' });
  }
});

// 9. Announcements API (Persistent MongoDB)
adminRouter.get('/announcements', async (_req: Request, res: Response) => {
  try {
    const announcements = await platformConfigService.getAnnouncements(false);
    return res.json({ success: true, announcements });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /announcements error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to get announcements' });
  }
});

adminRouter.post('/announcements', async (req: Request, res: Response) => {
  try {
    const { title, message, type = 'info', pinned = false, active = true } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ success: false, error: 'Title and message are required.' });
    }
    const { adminId, adminEmail, ip } = getAdminContext(req);
    const created = await platformConfigService.createAnnouncement(
      {
        title: title.trim(),
        message: message.trim(),
        type,
        pinned: Boolean(pinned),
        active: Boolean(active),
        authorName: (req.user?.name || adminEmail.split('@')[0]) + ' (Admin)',
      },
      { adminId, adminEmail, ip }
    );
    return res.status(201).json({ success: true, announcement: created });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] POST /announcements error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to create announcement' });
  }
});

adminRouter.patch('/announcements/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminId, adminEmail, ip } = getAdminContext(req);
    const ok = await platformConfigService.updateAnnouncement(id, req.body || {}, {
      adminId,
      adminEmail,
      ip,
    });
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Announcement not found.' });
    }
    return res.json({ success: true, message: 'Announcement updated.' });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] PATCH /announcements/:id error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to update announcement' });
  }
});

adminRouter.delete('/announcements/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminId, adminEmail, ip } = getAdminContext(req);
    const ok = await platformConfigService.deleteAnnouncement(id, { adminId, adminEmail, ip });
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Announcement not found.' });
    }
    return res.json({ success: true, message: 'Announcement deleted.' });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] DELETE /announcements/:id error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to delete announcement' });
  }
});

// 10. Curated Study Templates API (Persistent MongoDB)
adminRouter.get('/templates', async (_req: Request, res: Response) => {
  try {
    const templates = await platformConfigService.getCuratedTemplates(false);
    return res.json({ success: true, templates });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /templates error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to get templates' });
  }
});

adminRouter.post('/templates', async (req: Request, res: Response) => {
  try {
    const {
      title,
      description,
      targetDailyHours = 4,
      tags = [],
      recommendedHabits = [],
      recommendedTopics = [],
      isActive = true,
      id,
    } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({ success: false, error: 'Title and description are required.' });
    }
    const { adminId, adminEmail, ip } = getAdminContext(req);
    const saved = await platformConfigService.saveCuratedTemplate(
      {
        id: typeof id === 'string' ? id : undefined,
        title: title.trim(),
        description: description.trim(),
        targetDailyHours: Number(targetDailyHours) || 4,
        tags: Array.isArray(tags) ? tags : [],
        recommendedHabits: Array.isArray(recommendedHabits) ? recommendedHabits : [],
        recommendedTopics: Array.isArray(recommendedTopics) ? recommendedTopics : [],
        isActive: Boolean(isActive),
      },
      { adminId, adminEmail, ip }
    );
    return res.json({ success: true, template: saved });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] POST /templates error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to save template' });
  }
});

adminRouter.delete('/templates/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminId, adminEmail, ip } = getAdminContext(req);
    const ok = await platformConfigService.deleteCuratedTemplate(id, { adminId, adminEmail, ip });
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Template not found.' });
    }
    return res.json({ success: true, message: 'Template removed.' });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] DELETE /templates/:id error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to delete template' });
  }
});

// 11. System Audit Logs
adminRouter.get('/audit-logs', async (req: Request, res: Response) => {
  try {
    const { search, action } = req.query;
    const useMongo = await ensureAuthoritativeMongoReady('GET /api/admin/audit-logs');
    let logs: SystemAuditLog[] = [];

    if (useMongo) {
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
        throw classifyMongoPersistenceError(err, 'GET /api/admin/audit-logs');
      }
    } else {
      logs = dbService.getAuditLogs();
    }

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

    return res.json({ success: true, auditLogs: logs });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /audit-logs error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to get audit logs' });
  }
});

// 12. Admin Analytics & Time-Series Chart Data
adminRouter.get('/analytics', (req: Request, res: Response) => {
  try {
    const days = parseInt(req.query.days as string, 10) || 7;
    const analytics = dbService.getAdminAnalytics(days);
    return res.json({ success: true, analytics });
  } catch (err: any) {
    console.error('[AdminRoutes] GET /analytics error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to generate analytics' });
  }
});

// 13. Smart AI & Heuristic Flow Suggestions for Admin (Persistent Dismissals)
adminRouter.get('/smart-suggestions', async (_req: Request, res: Response) => {
  try {
    const dismissedIds = new Set(await platformConfigService.getDismissedSmartSuggestionIds());
    const suggestions = dbService.getAdminSmartSuggestions().filter((s) => !dismissedIds.has(s.id));
    return res.json({ success: true, suggestions });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /smart-suggestions error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to generate suggestions' });
  }
});

adminRouter.post('/smart-suggestions/:id/dismiss', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminId, adminEmail, ip } = getAdminContext(req);
    await platformConfigService.dismissSmartSuggestion(id, { adminId, adminEmail, ip });
    return res.json({ success: true, message: 'Suggestion dismissed' });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] POST /smart-suggestions/:id/dismiss error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to dismiss suggestion' });
  }
});

// 14. Student Feedback & Suggestions Review (Persistent MongoDB)
adminRouter.get('/student-suggestions', async (_req: Request, res: Response) => {
  try {
    const suggestions = await platformConfigService.getStudentSuggestions();
    return res.json({ success: true, suggestions });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] GET /student-suggestions error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to get student suggestions' });
  }
});

adminRouter.patch('/student-suggestions/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminId, adminEmail, ip } = getAdminContext(req);
    const ok = await platformConfigService.updateStudentSuggestion(id, req.body || {}, {
      adminId,
      adminEmail,
      ip,
    });
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Suggestion not found' });
    }
    return res.json({ success: true, message: 'Suggestion updated' });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] PATCH /student-suggestions/:id error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to update suggestion' });
  }
});

adminRouter.delete('/student-suggestions/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminId, adminEmail, ip } = getAdminContext(req);
    const ok = await platformConfigService.deleteStudentSuggestion(id, {
      adminId,
      adminEmail,
      ip,
    });
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Suggestion not found' });
    }
    return res.json({ success: true, message: 'Suggestion deleted' });
  } catch (err: any) {
    if (err instanceof DatabasePersistenceError) {
      return sendMongoPersistenceError(res, err);
    }
    console.error('[AdminRoutes] DELETE /student-suggestions/:id error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to delete suggestion' });
  }
});
