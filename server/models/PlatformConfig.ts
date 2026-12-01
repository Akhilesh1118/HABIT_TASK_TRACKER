import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface ISystemFlowConfigDoc extends Document {
  key: string;
  featureToggles: {
    focusMode: boolean;
    spacedRevision: boolean;
    mockTests: boolean;
    aiCoach: boolean;
    streakProtection: boolean;
    quickNotes: boolean;
    publicRegistration: boolean;
    maintenanceMode: boolean;
  };
  maintenanceNotice?: string;
  defaultStudyTargetHours: number;
  activeAcademicCycle: string;
  dismissedSmartSuggestionIds: string[];
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SystemFlowConfigSchema = new Schema<ISystemFlowConfigDoc>(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    featureToggles: {
      focusMode: { type: Boolean, default: true },
      spacedRevision: { type: Boolean, default: true },
      mockTests: { type: Boolean, default: true },
      aiCoach: { type: Boolean, default: true },
      streakProtection: { type: Boolean, default: true },
      quickNotes: { type: Boolean, default: true },
      publicRegistration: { type: Boolean, default: true },
      maintenanceMode: { type: Boolean, default: false },
    },
    maintenanceNotice: { type: String, default: '' },
    defaultStudyTargetHours: { type: Number, default: 4, min: 0.5, max: 24 },
    activeAcademicCycle: { type: String, default: 'SSC CGL 2026 Tier-1 & Tier-2' },
    dismissedSmartSuggestionIds: { type: [String], default: [] },
    updatedBy: { type: String },
  },
  {
    timestamps: true,
    collection: 'system_flow_configs',
  }
);

export interface IAdminAnnouncementDoc extends Document {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'alert' | 'success';
  pinned: boolean;
  active: boolean;
  authorName?: string;
  createdBy?: string;
  createdAtIso: string;
  createdAt: Date;
  updatedAt: Date;
}

const AdminAnnouncementSchema = new Schema<IAdminAnnouncementDoc>(
  {
    id: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    type: {
      type: String,
      enum: ['info', 'warning', 'alert', 'success'],
      default: 'info',
    },
    pinned: { type: Boolean, default: false },
    active: { type: Boolean, default: true, index: true },
    authorName: { type: String, maxlength: 120 },
    createdBy: { type: String, maxlength: 200 },
    createdAtIso: { type: String, required: true },
  },
  {
    timestamps: true,
    collection: 'admin_announcements',
  }
);

AdminAnnouncementSchema.index({ active: 1, pinned: -1, createdAt: -1 });

export interface ICuratedTemplateDoc extends Document {
  id: string;
  title: string;
  description: string;
  targetDailyHours: number;
  tags: string[];
  recommendedHabits: Array<{ name: string; frequency: string; targetDays: number }>;
  recommendedTopics: Array<{ subject: string; topic: string }>;
  isActive: boolean;
  createdBy?: string;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const CuratedTemplateSchema = new Schema<ICuratedTemplateDoc>(
  {
    id: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    targetDailyHours: { type: Number, default: 4, min: 0.5, max: 24 },
    tags: { type: [String], default: [] },
    recommendedHabits: {
      type: [
        {
          name: { type: String, required: true },
          frequency: { type: String, default: 'daily' },
          targetDays: { type: Number, default: 7 },
        },
      ],
      default: [],
    },
    recommendedTopics: {
      type: [
        {
          subject: { type: String, required: true },
          topic: { type: String, required: true },
        },
      ],
      default: [],
    },
    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: String, maxlength: 200 },
    updatedBy: { type: String, maxlength: 200 },
  },
  {
    timestamps: true,
    collection: 'curated_templates',
  }
);

export interface IStudentSuggestionDoc extends Document {
  id: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  title: string;
  description: string;
  category: 'feature_request' | 'exam_prep' | 'ui_ux' | 'bug_report' | 'general';
  upvotes: number;
  upvotedByUserIds: string[];
  status: 'pending' | 'reviewing' | 'planned' | 'implemented' | 'rejected';
  adminResponse?: string;
  adminReply?: string;
  adminNotes?: string;
  createdAtIso: string;
  updatedAtIso?: string;
  createdAt: Date;
  updatedAt: Date;
}

const StudentSuggestionSchema = new Schema<IStudentSuggestionDoc>(
  {
    id: { type: String, required: true, unique: true },
    userId: { type: String, index: true },
    userName: { type: String, maxlength: 100 },
    userEmail: { type: String, maxlength: 200 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    category: {
      type: String,
      enum: ['feature_request', 'exam_prep', 'ui_ux', 'bug_report', 'general'],
      default: 'feature_request',
    },
    upvotes: { type: Number, default: 1, min: 0 },
    upvotedByUserIds: { type: [String], default: [] },
    status: {
      type: String,
      enum: ['pending', 'reviewing', 'planned', 'implemented', 'rejected'],
      default: 'pending',
      index: true,
    },
    adminResponse: { type: String, maxlength: 2000 },
    adminReply: { type: String, maxlength: 2000 },
    adminNotes: { type: String, maxlength: 2000 },
    createdAtIso: { type: String, required: true },
    updatedAtIso: { type: String },
  },
  {
    timestamps: true,
    collection: 'student_suggestions',
  }
);

StudentSuggestionSchema.index({ createdAt: -1 });
StudentSuggestionSchema.index({ upvotes: -1, createdAt: -1 });

export const SystemFlowConfigModel: Model<ISystemFlowConfigDoc> =
  mongoose.models.SystemFlowConfig ||
  mongoose.model<ISystemFlowConfigDoc>('SystemFlowConfig', SystemFlowConfigSchema);

export const AdminAnnouncementModel: Model<IAdminAnnouncementDoc> =
  mongoose.models.AdminAnnouncement ||
  mongoose.model<IAdminAnnouncementDoc>('AdminAnnouncement', AdminAnnouncementSchema);

export const CuratedTemplateModel: Model<ICuratedTemplateDoc> =
  mongoose.models.CuratedTemplate ||
  mongoose.model<ICuratedTemplateDoc>('CuratedTemplate', CuratedTemplateSchema);

export const StudentSuggestionModel: Model<IStudentSuggestionDoc> =
  mongoose.models.StudentSuggestion ||
  mongoose.model<IStudentSuggestionDoc>('StudentSuggestion', StudentSuggestionSchema);
