import mongoose, { Schema, Document } from 'mongoose';

export type UserRole = 'user' | 'admin';

export interface IUser extends Document {
  name?: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt?: Date;
  isDeactivated?: boolean;
  deactivatedAt?: Date | null;
  suspensionSource?: 'admin' | 'self' | null;
  tokenVersion?: number;
  authProvider?: 'password' | 'google';
}

const UserSchema: Schema = new Schema(
  {
    name: {
      type: String,
      trim: true,
      default: 'User',
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
    lastLoginAt: {
      type: Date,
    },
    // Kept on the owning account so per-user priority updates are durable and atomic.
    dailyPriorities: {
      type: Schema.Types.Mixed,
      default: {},
    },
    // Quick Notes belong to the account and are indexed by YYYY-MM-DD.
    dailyNotes: {
      type: Schema.Types.Mixed,
      default: {},
    },
    // Per-user spaced revision subject list synced across devices.
    revisionSubjects: {
      type: [String],
      default: undefined,
    },
    // Per-user streak freeze bank, frozen dates, and recovery cooldown state.
    streakProtection: {
      type: Schema.Types.Mixed,
      default: null,
    },
    // Per-user daily study target hours keyed by 'default' or YYYY-MM-DD.
    dailyStudyTargets: {
      type: Schema.Types.Mixed,
      default: {},
    },
    // Marks whether study modules (mocks/revisions/streak/targets) have synced to cloud at least once.
    studyModulesPersisted: {
      type: Boolean,
      default: false,
    },
    isDeactivated: {
      type: Boolean,
      default: false,
    },
    deactivatedAt: {
      type: Date,
      default: null,
    },
    suspensionSource: {
      type: String,
      enum: ['admin', 'self'],
      default: null,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    authProvider: {
      type: String,
      enum: ['password', 'google'],
      default: undefined,
    },
  },
  {
    timestamps: true,
  }
);

UserSchema.index({ role: 1, isDeactivated: 1 });
UserSchema.index({ createdAt: -1 });

// Prevent multiple model compilation errors during hot reloads or serverless warm containers
export const UserModel: mongoose.Model<IUser> =
  (mongoose.models.User as mongoose.Model<IUser>) || mongoose.model<IUser>('User', UserSchema);
