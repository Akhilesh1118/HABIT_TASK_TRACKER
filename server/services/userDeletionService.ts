import mongoose from 'mongoose';
import { UserModel } from '../models/User.ts';
import {
  TaskModel,
  HabitModel,
  HabitCompletionModel,
  TaskCompletionModel,
  FocusSessionModel,
  UserCategoryModel,
  MockTestModel,
  RevisionScheduleModel,
} from '../models/HabitData.ts';
import { SyllabusPlanModel } from '../models/Syllabus.ts';
import { AuditLogModel } from '../models/AuditLog.ts';
import { dbService } from './dbService.ts';
import { isMongoConnected } from './mongoService.ts';
import { authService, type AuthSessionUser } from './authService.ts';

export interface DeletionCounts {
  user: number;
  tasks: number;
  habits: number;
  habitCompletions: number;
  taskCompletions: number;
  focusSessions: number;
  categories: number;
  dailyPriorities: number;
  dailyNotes: number;
  syllabusPlans: number;
  mockTests: number;
  revisionSchedules: number;
}

export interface CascadeDeletionResult {
  success: boolean;
  statusCode: number;
  error?: string;
  message?: string;
  targetUser?: {
    id: string;
    email: string;
    name?: string;
    role: string;
  };
  deletionSummary?: {
    targetUserId: string;
    targetUserEmail: string;
    targetUserName?: string;
    executedBy: string;
    executedAt: string;
    storageMode: 'mongodb' | 'local_fallback' | 'dual_synced';
    deletedCounts: DeletionCounts;
  };
}

export class UserDeletionService {
  /**
   * Performs end-to-end permanent cascading user deletion across all collections
   */
  public async cascadeDeleteUser(
    adminUser: AuthSessionUser,
    targetUserId: string,
    ip?: string
  ): Promise<CascadeDeletionResult> {
    if (!targetUserId || typeof targetUserId !== 'string' || !targetUserId.trim()) {
      return {
        success: false,
        statusCode: 400,
        error: 'Invalid target user ID provided.',
      };
    }

    const cleanTargetId = targetUserId.trim();

    // 1. Resolve Target User Details from MongoDB and/or dbService
    let targetEmail: string | undefined;
    let targetName: string | undefined;
    let targetRole: string = 'user';
    let mongoUserDoc: any = null;
    const candidateUserIds = new Set<string>([cleanTargetId]);

    if (isMongoConnected()) {
      try {
        const filter = mongoose.Types.ObjectId.isValid(cleanTargetId)
          ? { $or: [{ _id: new mongoose.Types.ObjectId(cleanTargetId) }, { id: cleanTargetId }] }
          : { id: cleanTargetId };

        mongoUserDoc = await UserModel.findOne(filter).lean();
        if (mongoUserDoc) {
          targetEmail = mongoUserDoc.email;
          targetName = mongoUserDoc.name;
          targetRole = mongoUserDoc.role || 'user';
          candidateUserIds.add(mongoUserDoc._id.toString());
          if (mongoUserDoc.id) candidateUserIds.add(mongoUserDoc.id);
        }
      } catch (err: any) {
        console.warn('[UserDeletionService] Notice resolving target user in MongoDB:', err?.message);
      }
    }

    // Check dbService for local data
    const localUser = dbService.findUserById(cleanTargetId) || (targetEmail ? dbService.findUserByEmail(targetEmail) : undefined);
    if (localUser) {
      targetEmail = targetEmail || localUser.email;
      targetName = targetName || localUser.name;
      targetRole = localUser.role || targetRole;
      candidateUserIds.add(localUser.id);
      if (localUser.email) candidateUserIds.add(localUser.email);
    }

    // If user not found anywhere
    if (!mongoUserDoc && !localUser) {
      return {
        success: false,
        statusCode: 404,
        error: `User with ID "${cleanTargetId}" was not found in the platform database.`,
      };
    }

    // 2. Prevent Self-Deletion
    const adminNormalizedEmail = (adminUser.email || '').toLowerCase().trim();
    const targetNormalizedEmail = (targetEmail || '').toLowerCase().trim();

    if (
      candidateUserIds.has(adminUser.userId) ||
      (targetNormalizedEmail && adminNormalizedEmail === targetNormalizedEmail)
    ) {
      return {
        success: false,
        statusCode: 400,
        error: 'Self-deletion protection: Platform administrators cannot delete their own active account.',
      };
    }

    // 3. Protect the Last Active Administrator
    if (targetRole === 'admin') {
      let totalAdminCount = 0;

      if (isMongoConnected()) {
        try {
          totalAdminCount = await UserModel.countDocuments({
            role: 'admin',
            isDeactivated: { $ne: true },
          });
        } catch {
          totalAdminCount = dbService.getAllUsers().filter((u) => u.role === 'admin' && !u.isDeactivated).length;
        }
      } else {
        totalAdminCount = dbService.getAllUsers().filter((u) => u.role === 'admin' && !u.isDeactivated).length;
      }

      if (totalAdminCount <= 1) {
        return {
          success: false,
          statusCode: 400,
          error: 'Protection rule violation: Cannot delete the last remaining platform administrator. Promote another administrator before deleting this account.',
        };
      }
    }

    // 4. Cascade Delete Across All Collections
    const userIdsArray = Array.from(candidateUserIds);
    const deletedCounts: DeletionCounts = {
      user: 0,
      tasks: 0,
      habits: 0,
      habitCompletions: 0,
      taskCompletions: 0,
      focusSessions: 0,
      categories: 0,
      dailyPriorities: 0,
      dailyNotes: 0,
      syllabusPlans: 0,
      mockTests: 0,
      revisionSchedules: 0,
    };

    let mongoTransactionSuccessful = false;

    // MongoDB Cascade Deletion
    if (isMongoConnected()) {
      let session: mongoose.ClientSession | null = null;
      try {
        session = await mongoose.startSession();
        // Check if replica set supports transactions
        try {
          await session.withTransaction(async () => {
            const userDeleteFilter = mongoUserDoc?._id
              ? { _id: mongoUserDoc._id }
              : mongoose.Types.ObjectId.isValid(cleanTargetId)
              ? { _id: new mongoose.Types.ObjectId(cleanTargetId) }
              : { id: { $in: userIdsArray } };

            const syllabusDeleteFilter = {
              $or: [
                { userId: { $in: userIdsArray } },
                { ownerUserId: { $in: userIdsArray } },
              ],
            };

            const [uRes, tRes, hRes, hcRes, tcRes, fRes, cRes, spRes, mtRes, rsRes] = await Promise.all([
              UserModel.deleteMany(userDeleteFilter, { session }),
              TaskModel.deleteMany({ userId: { $in: userIdsArray } }, { session }),
              HabitModel.deleteMany({ userId: { $in: userIdsArray } }, { session }),
              HabitCompletionModel.deleteMany({ userId: { $in: userIdsArray } }, { session }),
              TaskCompletionModel.deleteMany({ userId: { $in: userIdsArray } }, { session }),
              FocusSessionModel.deleteMany({ userId: { $in: userIdsArray } }, { session }),
              UserCategoryModel.deleteMany({ userId: { $in: userIdsArray } }, { session }),
              SyllabusPlanModel.deleteMany(syllabusDeleteFilter, { session }),
              MockTestModel.deleteMany({ userId: { $in: userIdsArray } }, { session }),
              RevisionScheduleModel.deleteMany({ userId: { $in: userIdsArray } }, { session }),
            ]);

            deletedCounts.user += uRes.deletedCount || 0;
            deletedCounts.tasks += tRes.deletedCount || 0;
            deletedCounts.habits += hRes.deletedCount || 0;
            deletedCounts.habitCompletions += hcRes.deletedCount || 0;
            deletedCounts.taskCompletions += tcRes.deletedCount || 0;
            deletedCounts.focusSessions += fRes.deletedCount || 0;
            deletedCounts.categories += cRes.deletedCount || 0;
            deletedCounts.syllabusPlans += spRes.deletedCount || 0;
            deletedCounts.mockTests += mtRes.deletedCount || 0;
            deletedCounts.revisionSchedules += rsRes.deletedCount || 0;
          });
          mongoTransactionSuccessful = true;
        } catch (transErr: any) {
          // If transactions not supported on this deployment (e.g. standalone Mongo)
          console.warn('[UserDeletionService] Transaction fallback to direct multi-collection deletion:', transErr?.message);
          const userDeleteFilter = mongoUserDoc?._id
            ? { _id: mongoUserDoc._id }
            : mongoose.Types.ObjectId.isValid(cleanTargetId)
            ? { _id: new mongoose.Types.ObjectId(cleanTargetId) }
            : { id: { $in: userIdsArray } };

          const syllabusDeleteFilter = {
            $or: [
              { userId: { $in: userIdsArray } },
              { ownerUserId: { $in: userIdsArray } },
            ],
          };

          const [uRes, tRes, hRes, hcRes, tcRes, fRes, cRes, spRes, mtRes, rsRes] = await Promise.all([
            UserModel.deleteMany(userDeleteFilter),
            TaskModel.deleteMany({ userId: { $in: userIdsArray } }),
            HabitModel.deleteMany({ userId: { $in: userIdsArray } }),
            HabitCompletionModel.deleteMany({ userId: { $in: userIdsArray } }),
            TaskCompletionModel.deleteMany({ userId: { $in: userIdsArray } }),
            FocusSessionModel.deleteMany({ userId: { $in: userIdsArray } }),
            UserCategoryModel.deleteMany({ userId: { $in: userIdsArray } }),
            SyllabusPlanModel.deleteMany(syllabusDeleteFilter),
            MockTestModel.deleteMany({ userId: { $in: userIdsArray } }),
            RevisionScheduleModel.deleteMany({ userId: { $in: userIdsArray } }),
          ]);

          deletedCounts.user += uRes.deletedCount || 0;
          deletedCounts.tasks += tRes.deletedCount || 0;
          deletedCounts.habits += hRes.deletedCount || 0;
          deletedCounts.habitCompletions += hcRes.deletedCount || 0;
          deletedCounts.taskCompletions += tcRes.deletedCount || 0;
          deletedCounts.focusSessions += fRes.deletedCount || 0;
          deletedCounts.categories += cRes.deletedCount || 0;
          deletedCounts.syllabusPlans += spRes.deletedCount || 0;
          deletedCounts.mockTests += mtRes.deletedCount || 0;
          deletedCounts.revisionSchedules += rsRes.deletedCount || 0;
          mongoTransactionSuccessful = true;
        } finally {
          await session.endSession();
        }
      } catch (mongoErr: any) {
        console.error('[UserDeletionService] Critical error deleting from MongoDB:', mongoErr);
        // Do not report success if MongoDB deletion threw an error
        return {
          success: false,
          statusCode: 500,
          error: `Database failure during cascade deletion: ${mongoErr?.message || 'Unknown database error'}`,
        };
      }
    }

    // 5. Cascade Delete from dbService (Local JSON / In-Memory Store)
    try {
      const localResult = dbService.cascadePruneUserData(userIdsArray);
      if (!isMongoConnected() || !mongoTransactionSuccessful) {
        deletedCounts.user += localResult.deletedUsers;
        deletedCounts.tasks += localResult.deletedTasks;
        deletedCounts.habits += localResult.deletedHabits;
        deletedCounts.habitCompletions += localResult.deletedHabitCompletions;
        deletedCounts.taskCompletions += localResult.deletedTaskCompletions;
        deletedCounts.focusSessions += localResult.deletedFocusSessions;
        deletedCounts.categories += localResult.deletedCategories;
        deletedCounts.syllabusPlans += localResult.deletedSyllabusPlans;
        deletedCounts.mockTests += localResult.deletedMockTests;
        deletedCounts.revisionSchedules += localResult.deletedRevisionSchedules;
      }
      deletedCounts.dailyPriorities += localResult.deletedDailyPriorities;
      deletedCounts.dailyNotes += localResult.deletedDailyNotes;
    } catch (localErr: any) {
      console.warn('[UserDeletionService] Notice pruning from dbService:', localErr?.message);
    }

    // Immediately invalidate any cached or active sessions for all deleted user identifiers
    authService.invalidateUserSessions(userIdsArray, {
      isDeleted: true,
      isDeactivated: true,
    });

    // Ensure at least 1 user document count is registered if user was present
    if (deletedCounts.user === 0 && (mongoUserDoc || localUser)) {
      deletedCounts.user = 1;
    }

    // 6. Record Administrative Audit Log (Durable across both MongoDB and dbService)
    const auditId = `audit_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const nowIso = new Date().toISOString();
    const auditDetails = `Permanently deleted user: ${targetEmail || cleanTargetId} (Name: ${targetName || 'N/A'}, Role: ${targetRole}). Associated records purged: ${deletedCounts.tasks} tasks, ${deletedCounts.habits} habits, ${deletedCounts.focusSessions} focus sessions, ${deletedCounts.habitCompletions} habit completions, ${deletedCounts.syllabusPlans} syllabus plans, ${deletedCounts.mockTests} mock tests, ${deletedCounts.revisionSchedules} revision schedules.`;

    // Durable MongoDB Audit Log
    if (isMongoConnected()) {
      try {
        await AuditLogModel.create({
          id: auditId,
          adminId: adminUser.userId,
          adminEmail: adminUser.email,
          action: 'DELETE_USER_PERMANENT',
          targetUserId: cleanTargetId,
          targetUserEmail: targetEmail,
          details: auditDetails,
          status: 'SUCCESS',
          ip,
          timestamp: nowIso,
          metadata: {
            deletedCounts,
            targetUserName: targetName,
            targetRole,
          },
        });
      } catch (auditErr: any) {
        console.warn('[UserDeletionService] Notice writing audit log to MongoDB:', auditErr?.message);
      }
    }

    // In-memory / dbService Audit Log
    dbService.logAudit(
      adminUser.email,
      'DELETE_USER_PERMANENT',
      auditDetails,
      ip,
      {
        adminId: adminUser.userId,
        targetUserId: cleanTargetId,
        targetUserEmail: targetEmail,
        status: 'SUCCESS',
        metadata: { deletedCounts },
      }
    );

    return {
      success: true,
      statusCode: 200,
      message: `User account ${targetEmail || cleanTargetId} and all associated records have been permanently deleted.`,
      targetUser: {
        id: cleanTargetId,
        email: targetEmail || 'unknown',
        name: targetName,
        role: targetRole,
      },
      deletionSummary: {
        targetUserId: cleanTargetId,
        targetUserEmail: targetEmail || 'unknown',
        targetUserName: targetName,
        executedBy: adminUser.email,
        executedAt: nowIso,
        storageMode: isMongoConnected() ? 'dual_synced' : 'local_fallback',
        deletedCounts,
      },
    };
  }
}

export const userDeletionService = new UserDeletionService();
