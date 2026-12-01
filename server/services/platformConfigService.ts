import { randomBytes } from 'node:crypto';
import {
  SystemFlowConfigModel,
  AdminAnnouncementModel,
  CuratedTemplateModel,
  StudentSuggestionModel,
} from '../models/PlatformConfig.ts';
import { AuditLogModel } from '../models/AuditLog.ts';
import { isMongoConnected } from './mongoService.ts';
import { dbService } from './dbService.ts';
import {
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
} from '../utils/mongoPersistence.ts';
import type {
  AdminAnnouncement,
  PlatformSuggestionItem,
  StudyTemplate,
  SystemFlowSettings,
} from '../../src/types.ts';

export const DEFAULT_SYSTEM_FLOW_SETTINGS: SystemFlowSettings = {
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
  maintenanceNotice: '',
  defaultStudyTargetHours: 4,
  activeAcademicCycle: 'SSC CGL 2026 Tier-1 & Tier-2',
};

export interface PublicSuggestionItem {
  id: string;
  userName: string;
  title: string;
  description: string;
  category: PlatformSuggestionItem['category'];
  upvotes: number;
  status: PlatformSuggestionItem['status'];
  adminResponse?: string;
  adminReply?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface UpvoteResult {
  found: boolean;
  alreadyUpvoted: boolean;
  upvotes?: number;
}

const ALLOWED_ANNOUNCEMENT_TYPES = new Set(['info', 'warning', 'alert', 'success']);
const ALLOWED_SUGGESTION_STATUSES = new Set([
  'pending',
  'reviewing',
  'planned',
  'implemented',
  'rejected',
]);

function generateId(prefix: string): string {
  return `${prefix}_${Date.now()}_${randomBytes(4).toString('hex')}`;
}

function mapFlowDoc(doc: any): SystemFlowSettings {
  return {
    featureToggles: {
      focusMode: doc?.featureToggles?.focusMode ?? true,
      spacedRevision: doc?.featureToggles?.spacedRevision ?? true,
      mockTests: doc?.featureToggles?.mockTests ?? true,
      aiCoach: doc?.featureToggles?.aiCoach ?? true,
      streakProtection: doc?.featureToggles?.streakProtection ?? true,
      quickNotes: doc?.featureToggles?.quickNotes ?? true,
      publicRegistration: doc?.featureToggles?.publicRegistration ?? true,
      maintenanceMode: doc?.featureToggles?.maintenanceMode ?? false,
    },
    maintenanceNotice: typeof doc?.maintenanceNotice === 'string' ? doc.maintenanceNotice : '',
    defaultStudyTargetHours:
      typeof doc?.defaultStudyTargetHours === 'number' && Number.isFinite(doc.defaultStudyTargetHours)
        ? doc.defaultStudyTargetHours
        : 4,
    activeAcademicCycle:
      typeof doc?.activeAcademicCycle === 'string' && doc.activeAcademicCycle.trim()
        ? doc.activeAcademicCycle.trim()
        : DEFAULT_SYSTEM_FLOW_SETTINGS.activeAcademicCycle,
  };
}

function mapAnnouncementDoc(doc: any): AdminAnnouncement {
  return {
    id: String(doc.id),
    title: String(doc.title || ''),
    message: String(doc.message || ''),
    type: ALLOWED_ANNOUNCEMENT_TYPES.has(doc.type) ? doc.type : 'info',
    createdAt: doc.createdAtIso || (doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString()),
    pinned: Boolean(doc.pinned),
    active: Boolean(doc.active),
    authorName: doc.authorName ? String(doc.authorName) : undefined,
  };
}

function mapTemplateDoc(doc: any): StudyTemplate {
  return {
    id: String(doc.id),
    title: String(doc.title || ''),
    description: String(doc.description || ''),
    targetDailyHours: typeof doc.targetDailyHours === 'number' ? doc.targetDailyHours : 4,
    tags: Array.isArray(doc.tags) ? doc.tags.map(String) : [],
    recommendedHabits: Array.isArray(doc.recommendedHabits)
      ? doc.recommendedHabits.map((h: any) => ({
          name: String(h?.name || ''),
          frequency: String(h?.frequency || 'daily'),
          targetDays: Number(h?.targetDays) || 7,
        }))
      : [],
    recommendedTopics: Array.isArray(doc.recommendedTopics)
      ? doc.recommendedTopics.map((t: any) => ({
          subject: String(t?.subject || ''),
          topic: String(t?.topic || ''),
        }))
      : [],
    isActive: Boolean(doc.isActive),
  };
}

function mapSuggestionDoc(doc: any): PlatformSuggestionItem {
  const item: PlatformSuggestionItem = {
    id: String(doc.id),
    userId: doc.userId ? String(doc.userId) : undefined,
    userName: doc.userName ? String(doc.userName) : 'Student',
    userEmail: doc.userEmail ? String(doc.userEmail) : undefined,
    title: String(doc.title || ''),
    description: String(doc.description || ''),
    category: doc.category || 'feature_request',
    upvotes: typeof doc.upvotes === 'number' ? doc.upvotes : 1,
    status: ALLOWED_SUGGESTION_STATUSES.has(doc.status) ? doc.status : 'pending',
    adminResponse: doc.adminResponse ? String(doc.adminResponse) : undefined,
    adminReply: doc.adminReply ? String(doc.adminReply) : undefined,
    createdAt: doc.createdAtIso || (doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString()),
    updatedAt: doc.updatedAtIso || (doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined),
  };
  return item;
}

/**
 * Strips private PII (email, internal user ID, internal admin notes, voter IDs)
 * before returning suggestions on public endpoints.
 */
export function sanitizePublicSuggestion(item: PlatformSuggestionItem): PublicSuggestionItem {
  return {
    id: item.id,
    userName: item.userName && item.userName.trim() ? item.userName.trim() : 'Student',
    title: item.title,
    description: item.description,
    category: item.category,
    upvotes: item.upvotes,
    status: item.status,
    ...(item.adminResponse ? { adminResponse: item.adminResponse } : {}),
    ...(item.adminReply ? { adminReply: item.adminReply } : {}),
    createdAt: item.createdAt,
    ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
  };
}

async function recordAdminAudit(params: {
  adminId?: string;
  adminEmail: string;
  action: string;
  details: string;
  ip?: string;
  metadata?: Record<string, any>;
}): Promise<void> {
  const timestamp = new Date().toISOString();
  const id = generateId('audit');
  if (isMongoConnected()) {
    try {
      await AuditLogModel.create({
        id,
        adminId: params.adminId,
        adminEmail: params.adminEmail,
        action: params.action,
        details: params.details,
        status: 'SUCCESS',
        ip: params.ip,
        timestamp,
        metadata: params.metadata,
      });
    } catch {
      // Non-blocking audit log write
    }
  }
  try {
    dbService.logAudit(params.adminEmail, params.action, params.details, params.ip, {
      adminId: params.adminId,
      status: 'SUCCESS',
      metadata: params.metadata,
    });
  } catch {
    // Non-blocking
  }
}

// Track per-suggestion upvoters in non-Mongo local/test fallback mode
const localSuggestionUpvoters = new Map<string, Set<string>>();

export class PlatformConfigService {
  // --- 1. System Flow Settings ---

  public async getSystemFlowSettings(): Promise<SystemFlowSettings> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.getSystemFlowSettings');
    if (useMongo) {
      try {
        const doc = await SystemFlowConfigModel.findOne({ key: 'default' }).lean();
        if (!doc) {
          return {
            ...DEFAULT_SYSTEM_FLOW_SETTINGS,
            featureToggles: { ...DEFAULT_SYSTEM_FLOW_SETTINGS.featureToggles },
          };
        }
        return mapFlowDoc(doc);
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.getSystemFlowSettings');
      }
    }
    return dbService.getSystemFlowSettings();
  }

  public async updateSystemFlowSettings(
    rawUpdates: Record<string, any>,
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<SystemFlowSettings> {
    const current = await this.getSystemFlowSettings();
    const togglesInput =
      rawUpdates?.featureToggles && typeof rawUpdates.featureToggles === 'object'
        ? rawUpdates.featureToggles
        : {};

    const nextFeatureToggles: SystemFlowSettings['featureToggles'] = {
      focusMode:
        typeof togglesInput.focusMode === 'boolean'
          ? togglesInput.focusMode
          : current.featureToggles.focusMode,
      spacedRevision:
        typeof togglesInput.spacedRevision === 'boolean'
          ? togglesInput.spacedRevision
          : current.featureToggles.spacedRevision,
      mockTests:
        typeof togglesInput.mockTests === 'boolean'
          ? togglesInput.mockTests
          : current.featureToggles.mockTests,
      aiCoach:
        typeof togglesInput.aiCoach === 'boolean'
          ? togglesInput.aiCoach
          : current.featureToggles.aiCoach,
      streakProtection:
        typeof togglesInput.streakProtection === 'boolean'
          ? togglesInput.streakProtection
          : current.featureToggles.streakProtection,
      quickNotes:
        typeof togglesInput.quickNotes === 'boolean'
          ? togglesInput.quickNotes
          : current.featureToggles.quickNotes,
      publicRegistration:
        typeof togglesInput.publicRegistration === 'boolean'
          ? togglesInput.publicRegistration
          : current.featureToggles.publicRegistration,
      maintenanceMode:
        typeof togglesInput.maintenanceMode === 'boolean'
          ? togglesInput.maintenanceMode
          : current.featureToggles.maintenanceMode,
    };

    const nextMaintenanceNotice =
      typeof rawUpdates?.maintenanceNotice === 'string'
        ? rawUpdates.maintenanceNotice.trim().slice(0, 500)
        : current.maintenanceNotice || '';

    const rawHours = Number(rawUpdates?.defaultStudyTargetHours);
    const nextDefaultHours =
      rawUpdates?.defaultStudyTargetHours !== undefined &&
      Number.isFinite(rawHours) &&
      rawHours >= 0.5 &&
      rawHours <= 24
        ? rawHours
        : current.defaultStudyTargetHours;

    const nextCycle =
      typeof rawUpdates?.activeAcademicCycle === 'string' && rawUpdates.activeAcademicCycle.trim()
        ? rawUpdates.activeAcademicCycle.trim().slice(0, 160)
        : current.activeAcademicCycle;

    const nextSettings: SystemFlowSettings = {
      featureToggles: nextFeatureToggles,
      maintenanceNotice: nextMaintenanceNotice,
      defaultStudyTargetHours: nextDefaultHours,
      activeAcademicCycle: nextCycle,
    };

    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.updateSystemFlowSettings');
    if (useMongo) {
      try {
        const updatedDoc = await SystemFlowConfigModel.findOneAndUpdate(
          { key: 'default' },
          {
            $set: {
              key: 'default',
              featureToggles: nextSettings.featureToggles,
              maintenanceNotice: nextSettings.maintenanceNotice,
              defaultStudyTargetHours: nextSettings.defaultStudyTargetHours,
              activeAcademicCycle: nextSettings.activeAcademicCycle,
              updatedBy: admin.adminEmail,
            },
          },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        ).lean();

        await recordAdminAudit({
          adminId: admin.adminId,
          adminEmail: admin.adminEmail,
          action: 'UPDATE_FLOW_SETTINGS',
          details: `Updated platform flow & feature toggles.`,
          ip: admin.ip,
          metadata: nextSettings,
        });

        return mapFlowDoc(updatedDoc);
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.updateSystemFlowSettings');
      }
    }

    return dbService.updateSystemFlowSettings(nextSettings, admin.adminEmail, admin.ip);
  }

  // --- 2. Announcements ---

  public async getAnnouncements(onlyActive = false): Promise<AdminAnnouncement[]> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.getAnnouncements');
    if (useMongo) {
      try {
        const filter = onlyActive ? { active: true } : {};
        const docs = await AdminAnnouncementModel.find(filter)
          .sort({ pinned: -1, createdAt: -1 })
          .lean();
        return docs.map(mapAnnouncementDoc);
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.getAnnouncements');
      }
    }
    return dbService.getAnnouncements(onlyActive);
  }

  public async createAnnouncement(
    input: {
      title: string;
      message: string;
      type?: string;
      pinned?: boolean;
      active?: boolean;
      authorName?: string;
    },
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<AdminAnnouncement> {
    const cleanType = ALLOWED_ANNOUNCEMENT_TYPES.has(String(input.type || ''))
      ? (input.type as AdminAnnouncement['type'])
      : 'info';
    const cleanTitle = input.title.trim().slice(0, 200);
    const cleanMessage = input.message.trim().slice(0, 2000);
    const createdAtIso = new Date().toISOString();

    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.createAnnouncement');
    if (useMongo) {
      try {
        const id = generateId('ann');
        const created = await AdminAnnouncementModel.create({
          id,
          title: cleanTitle,
          message: cleanMessage,
          type: cleanType,
          pinned: Boolean(input.pinned),
          active: input.active === undefined ? true : Boolean(input.active),
          authorName: input.authorName?.slice(0, 120),
          createdBy: admin.adminEmail,
          createdAtIso,
        });

        await recordAdminAudit({
          adminId: admin.adminId,
          adminEmail: admin.adminEmail,
          action: 'CREATE_ANNOUNCEMENT',
          details: `Published announcement: "${cleanTitle}"`,
          ip: admin.ip,
          metadata: { id, type: cleanType },
        });

        return mapAnnouncementDoc(created);
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.createAnnouncement');
      }
    }

    return dbService.createAnnouncement(
      {
        title: cleanTitle,
        message: cleanMessage,
        type: cleanType,
        pinned: Boolean(input.pinned),
        active: input.active === undefined ? true : Boolean(input.active),
        authorName: input.authorName?.slice(0, 120),
      },
      admin.adminEmail,
      admin.ip
    );
  }

  public async updateAnnouncement(
    id: string,
    rawUpdates: Record<string, any>,
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<boolean> {
    const safeUpdates: Record<string, any> = {};
    if (typeof rawUpdates?.title === 'string' && rawUpdates.title.trim()) {
      safeUpdates.title = rawUpdates.title.trim().slice(0, 200);
    }
    if (typeof rawUpdates?.message === 'string' && rawUpdates.message.trim()) {
      safeUpdates.message = rawUpdates.message.trim().slice(0, 2000);
    }
    if (typeof rawUpdates?.type === 'string' && ALLOWED_ANNOUNCEMENT_TYPES.has(rawUpdates.type)) {
      safeUpdates.type = rawUpdates.type;
    }
    if (typeof rawUpdates?.pinned === 'boolean') {
      safeUpdates.pinned = rawUpdates.pinned;
    }
    if (typeof rawUpdates?.active === 'boolean') {
      safeUpdates.active = rawUpdates.active;
    }

    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.updateAnnouncement');
    if (useMongo) {
      try {
        const res = await AdminAnnouncementModel.updateOne({ id }, { $set: safeUpdates });
        if (!res.matchedCount) return false;

        await recordAdminAudit({
          adminId: admin.adminId,
          adminEmail: admin.adminEmail,
          action: 'UPDATE_ANNOUNCEMENT',
          details: `Updated announcement ID: ${id}`,
          ip: admin.ip,
          metadata: { id },
        });

        return true;
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.updateAnnouncement');
      }
    }

    return dbService.updateAnnouncement(id, safeUpdates, admin.adminEmail, admin.ip);
  }

  public async deleteAnnouncement(
    id: string,
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<boolean> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.deleteAnnouncement');
    if (useMongo) {
      try {
        const res = await AdminAnnouncementModel.deleteOne({ id });
        if (!res.deletedCount) return false;

        await recordAdminAudit({
          adminId: admin.adminId,
          adminEmail: admin.adminEmail,
          action: 'DELETE_ANNOUNCEMENT',
          details: `Deleted announcement ID: ${id}`,
          ip: admin.ip,
          metadata: { id },
        });

        return true;
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.deleteAnnouncement');
      }
    }

    return dbService.deleteAnnouncement(id, admin.adminEmail, admin.ip);
  }

  // --- 3. Curated Study Templates ---

  public async getCuratedTemplates(onlyActive = false): Promise<StudyTemplate[]> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.getCuratedTemplates');
    if (useMongo) {
      try {
        const filter = onlyActive ? { isActive: true } : {};
        const docs = await CuratedTemplateModel.find(filter).sort({ createdAt: -1 }).lean();
        return docs.map(mapTemplateDoc);
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.getCuratedTemplates');
      }
    }
    return dbService.getCuratedTemplates(onlyActive);
  }

  public async saveCuratedTemplate(
    input: {
      id?: string;
      title: string;
      description: string;
      targetDailyHours?: number;
      tags?: any[];
      recommendedHabits?: any[];
      recommendedTopics?: any[];
      isActive?: boolean;
    },
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<StudyTemplate> {
    const cleanTitle = input.title.trim().slice(0, 200);
    const cleanDesc = input.description.trim().slice(0, 2000);
    const rawHours = Number(input.targetDailyHours);
    const targetDailyHours =
      Number.isFinite(rawHours) && rawHours >= 0.5 && rawHours <= 24 ? rawHours : 4;
    const tags = Array.isArray(input.tags)
      ? input.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim().slice(0, 50)).slice(0, 20)
      : [];
    const recommendedHabits = Array.isArray(input.recommendedHabits)
      ? input.recommendedHabits
          .filter((h) => h && typeof h.name === 'string' && h.name.trim())
          .map((h) => ({
            name: h.name.trim().slice(0, 120),
            frequency: typeof h.frequency === 'string' ? h.frequency.trim().slice(0, 40) : 'daily',
            targetDays: Math.min(31, Math.max(1, Number(h.targetDays) || 7)),
          }))
          .slice(0, 30)
      : [];
    const recommendedTopics = Array.isArray(input.recommendedTopics)
      ? input.recommendedTopics
          .filter((t) => t && typeof t.subject === 'string' && typeof t.topic === 'string')
          .map((t) => ({
            subject: t.subject.trim().slice(0, 100),
            topic: t.topic.trim().slice(0, 160),
          }))
          .slice(0, 50)
      : [];
    const isActive = input.isActive === undefined ? true : Boolean(input.isActive);

    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.saveCuratedTemplate');
    if (useMongo) {
      try {
        const cleanId =
          typeof input.id === 'string' && input.id.trim() ? input.id.trim().slice(0, 120) : generateId('tpl');
        const existed = await CuratedTemplateModel.exists({ id: cleanId });
        const doc = await CuratedTemplateModel.findOneAndUpdate(
          { id: cleanId },
          {
            $set: {
              id: cleanId,
              title: cleanTitle,
              description: cleanDesc,
              targetDailyHours,
              tags,
              recommendedHabits,
              recommendedTopics,
              isActive,
              updatedBy: admin.adminEmail,
            },
            $setOnInsert: {
              createdBy: admin.adminEmail,
            },
          },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        ).lean();

        await recordAdminAudit({
          adminId: admin.adminId,
          adminEmail: admin.adminEmail,
          action: existed ? 'UPDATE_CURRICULUM_TEMPLATE' : 'CREATE_CURRICULUM_TEMPLATE',
          details: `${existed ? 'Updated' : 'Created'} template: "${cleanTitle}"`,
          ip: admin.ip,
          metadata: { id: cleanId },
        });

        return mapTemplateDoc(doc);
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.saveCuratedTemplate');
      }
    }

    return dbService.saveCuratedTemplate(
      {
        id: input.id,
        title: cleanTitle,
        description: cleanDesc,
        targetDailyHours,
        tags,
        recommendedHabits,
        recommendedTopics,
        isActive,
      },
      admin.adminEmail,
      admin.ip
    );
  }

  public async deleteCuratedTemplate(
    id: string,
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<boolean> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.deleteCuratedTemplate');
    if (useMongo) {
      try {
        const res = await CuratedTemplateModel.deleteOne({ id });
        if (!res.deletedCount) return false;

        await recordAdminAudit({
          adminId: admin.adminId,
          adminEmail: admin.adminEmail,
          action: 'DELETE_CURRICULUM_TEMPLATE',
          details: `Deleted template ID: ${id}`,
          ip: admin.ip,
          metadata: { id },
        });

        return true;
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.deleteCuratedTemplate');
      }
    }

    return dbService.deleteCuratedTemplate(id, admin.adminEmail, admin.ip);
  }

  // --- 4. Student Suggestions ---

  public async getStudentSuggestions(): Promise<PlatformSuggestionItem[]> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.getStudentSuggestions');
    if (useMongo) {
      try {
        const docs = await StudentSuggestionModel.find().sort({ createdAt: -1 }).lean();
        return docs.map(mapSuggestionDoc);
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.getStudentSuggestions');
      }
    }
    return dbService.getStudentSuggestions();
  }

  public async getPublicSuggestions(): Promise<PublicSuggestionItem[]> {
    const all = await this.getStudentSuggestions();
    return all.map(sanitizePublicSuggestion);
  }

  public async addStudentSuggestion(input: {
    userId: string;
    userName: string;
    userEmail?: string;
    title: string;
    description: string;
    category: PlatformSuggestionItem['category'];
  }): Promise<PlatformSuggestionItem> {
    const createdAtIso = new Date().toISOString();
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.addStudentSuggestion');
    if (useMongo) {
      try {
        const id = generateId('sug');
        const created = await StudentSuggestionModel.create({
          id,
          userId: input.userId,
          userName: input.userName,
          userEmail: input.userEmail,
          title: input.title,
          description: input.description,
          category: input.category,
          upvotes: 1,
          upvotedByUserIds: [input.userId],
          status: 'pending',
          createdAtIso,
        });
        return mapSuggestionDoc(created);
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.addStudentSuggestion');
      }
    }

    const created = dbService.addStudentSuggestion({
      userId: input.userId,
      userName: input.userName,
      userEmail: input.userEmail,
      title: input.title,
      description: input.description,
      category: input.category,
    });
    localSuggestionUpvoters.set(created.id, new Set([input.userId]));
    return created;
  }

  public async upvoteStudentSuggestion(id: string, userId: string): Promise<UpvoteResult> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.upvoteStudentSuggestion');
    if (useMongo) {
      try {
        // Atomic deduplicated upvote: only increments if userId is not already in upvotedByUserIds
        const updated = await StudentSuggestionModel.findOneAndUpdate(
          { id, upvotedByUserIds: { $ne: userId } },
          { $addToSet: { upvotedByUserIds: userId }, $inc: { upvotes: 1 } },
          { returnDocument: 'after' }
        ).lean();

        if (updated) {
          return {
            found: true,
            alreadyUpvoted: false,
            upvotes: updated.upvotes,
          };
        }

        const existing = await StudentSuggestionModel.findOne({ id }).select('upvotes').lean();
        if (!existing) {
          return { found: false, alreadyUpvoted: false };
        }
        return {
          found: true,
          alreadyUpvoted: true,
          upvotes: existing.upvotes,
        };
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.upvoteStudentSuggestion');
      }
    }

    const existing = dbService.getStudentSuggestions().find((s) => s.id === id);
    if (!existing) {
      return { found: false, alreadyUpvoted: false };
    }
    let voters = localSuggestionUpvoters.get(id);
    if (!voters) {
      voters = new Set<string>();
      localSuggestionUpvoters.set(id, voters);
    }
    if (voters.has(userId)) {
      return { found: true, alreadyUpvoted: true, upvotes: existing.upvotes };
    }
    voters.add(userId);
    dbService.upvoteStudentSuggestion(id);
    const refreshed = dbService.getStudentSuggestions().find((s) => s.id === id);
    return {
      found: true,
      alreadyUpvoted: false,
      upvotes: refreshed?.upvotes ?? existing.upvotes + 1,
    };
  }

  public async updateStudentSuggestion(
    id: string,
    rawUpdates: Record<string, any>,
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<boolean> {
    const safeUpdates: Record<string, any> = {};
    if (typeof rawUpdates?.status === 'string' && ALLOWED_SUGGESTION_STATUSES.has(rawUpdates.status)) {
      safeUpdates.status = rawUpdates.status;
    }
    if (typeof rawUpdates?.adminResponse === 'string') {
      safeUpdates.adminResponse = rawUpdates.adminResponse.trim().slice(0, 2000);
    }
    if (typeof rawUpdates?.adminReply === 'string') {
      safeUpdates.adminReply = rawUpdates.adminReply.trim().slice(0, 2000);
    }
    if (typeof rawUpdates?.adminNotes === 'string') {
      safeUpdates.adminNotes = rawUpdates.adminNotes.trim().slice(0, 2000);
    }
    const updatedAtIso = new Date().toISOString();

    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.updateStudentSuggestion');
    if (useMongo) {
      try {
        const res = await StudentSuggestionModel.updateOne(
          { id },
          { $set: { ...safeUpdates, updatedAtIso } }
        );
        if (!res.matchedCount) return false;

        await recordAdminAudit({
          adminId: admin.adminId,
          adminEmail: admin.adminEmail,
          action: 'UPDATE_STUDENT_SUGGESTION',
          details: `Updated suggestion ${id}: status=${safeUpdates.status || 'unchanged'}`,
          ip: admin.ip,
          metadata: { id, status: safeUpdates.status },
        });
        return true;
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.updateStudentSuggestion');
      }
    }

    return dbService.updateStudentSuggestion(id, safeUpdates, admin.adminEmail);
  }

  public async deleteStudentSuggestion(
    id: string,
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<boolean> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.deleteStudentSuggestion');
    if (useMongo) {
      try {
        const res = await StudentSuggestionModel.deleteOne({ id });
        if (!res.deletedCount) return false;

        await recordAdminAudit({
          adminId: admin.adminId,
          adminEmail: admin.adminEmail,
          action: 'DELETE_STUDENT_SUGGESTION',
          details: `Deleted student suggestion ${id}`,
          ip: admin.ip,
          metadata: { id },
        });
        return true;
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.deleteStudentSuggestion');
      }
    }

    localSuggestionUpvoters.delete(id);
    return dbService.deleteStudentSuggestion(id, admin.adminEmail);
  }

  // --- 5. Dismissed Smart Suggestions ---

  public async getDismissedSmartSuggestionIds(): Promise<string[]> {
    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.getDismissedSmartSuggestionIds');
    if (useMongo) {
      try {
        const doc = await SystemFlowConfigModel.findOne({ key: 'default' })
          .select('dismissedSmartSuggestionIds')
          .lean();
        return Array.isArray(doc?.dismissedSmartSuggestionIds)
          ? doc.dismissedSmartSuggestionIds.map(String)
          : [];
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.getDismissedSmartSuggestionIds');
      }
    }
    return (dbService as any).data?.dismissedSmartSuggestionIds || [];
  }

  public async dismissSmartSuggestion(
    id: string,
    admin: { adminId?: string; adminEmail: string; ip?: string }
  ): Promise<boolean> {
    const cleanId = String(id || '').trim().slice(0, 120);
    if (!cleanId) return false;

    const useMongo = await ensureAuthoritativeMongoReady('PlatformConfig.dismissSmartSuggestion');
    if (useMongo) {
      try {
        await SystemFlowConfigModel.findOneAndUpdate(
          { key: 'default' },
          {
            $addToSet: { dismissedSmartSuggestionIds: cleanId },
            $set: { updatedBy: admin.adminEmail },
            $setOnInsert: { key: 'default' },
          },
          { upsert: true, setDefaultsOnInsert: true }
        );
        return true;
      } catch (err) {
        throw classifyMongoPersistenceError(err, 'PlatformConfig.dismissSmartSuggestion');
      }
    }

    return dbService.dismissSmartSuggestion(cleanId);
  }
}

export const platformConfigService = new PlatformConfigService();
