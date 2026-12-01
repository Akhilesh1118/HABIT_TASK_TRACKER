import mongoose, { Schema, type Document } from 'mongoose';

export type RateLimitScope =
  | 'login_pair'
  | 'login_ip'
  | 'register_ip'
  | 'change_password'
  | 'ai_coach_user_min'
  | 'ai_coach_user_day'
  | 'ai_coach_ip_min'
  | 'suggestion_submit_user'
  | 'suggestion_submit_ip'
  | 'suggestion_upvote_user';

/**
 * 1. Distributed JWT Revocation Collection (`revoked_tokens`)
 * Stores revoked token identifiers (`jti` or SHA-256 digest of legacy tokens without jti)
 * until natural token expiration. MongoDB TTL index removes expired entries automatically,
 * while queries also check `expiresAt > now` explicitly so security never depends on TTL sweep timing.
 */
export interface IRevokedToken extends Document {
  jti: string;
  userId?: string;
  expiresAt: Date;
  createdAt: Date;
}

const RevokedTokenSchema: Schema = new Schema(
  {
    jti: {
      type: String,
      required: true,
      trim: true,
    },
    userId: {
      type: String,
      required: false,
      trim: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'revoked_tokens',
    versionKey: false,
  }
);

RevokedTokenSchema.index({ jti: 1 }, { unique: true });
RevokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
RevokedTokenSchema.index({ userId: 1 });

export const RevokedTokenModel: mongoose.Model<IRevokedToken> =
  (mongoose.models.RevokedToken as mongoose.Model<IRevokedToken>) ||
  mongoose.model<IRevokedToken>('RevokedToken', RevokedTokenSchema);

/**
 * 2. Distributed Authentication Rate Limit Collection (`auth_rate_limits`)
 * Uses SHA-256 hashed bucket keys (`keyHash`) so no raw email addresses or IP addresses
 * are stored in rate-limit records. Atomic aggregation-pipeline `findOneAndUpdate`
 * operations enforce limits consistently across concurrent Vercel serverless instances.
 */
export interface IAuthRateLimit extends Document {
  keyHash: string;
  scope: RateLimitScope;
  count: number;
  windowStart: Date;
  lockUntil: Date | null;
  expiresAt: Date;
  createdAt: Date;
}

const AuthRateLimitSchema: Schema = new Schema(
  {
    keyHash: {
      type: String,
      required: true,
      trim: true,
    },
    scope: {
      type: String,
      required: true,
      enum: [
        'login_pair',
        'login_ip',
        'register_ip',
        'change_password',
        'ai_coach_user_min',
        'ai_coach_user_day',
        'ai_coach_ip_min',
        'suggestion_submit_user',
        'suggestion_submit_ip',
        'suggestion_upvote_user',
      ],
    },
    count: {
      type: Number,
      required: true,
      default: 0,
    },
    windowStart: {
      type: Date,
      required: true,
      default: Date.now,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'auth_rate_limits',
    versionKey: false,
  }
);

AuthRateLimitSchema.index({ keyHash: 1 }, { unique: true });
AuthRateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
AuthRateLimitSchema.index({ scope: 1, expiresAt: 1 });

export const AuthRateLimitModel: mongoose.Model<IAuthRateLimit> =
  (mongoose.models.AuthRateLimit as mongoose.Model<IAuthRateLimit>) ||
  mongoose.model<IAuthRateLimit>('AuthRateLimit', AuthRateLimitSchema);
