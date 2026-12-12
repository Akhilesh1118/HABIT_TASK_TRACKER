import { createHash } from 'node:crypto';
import { connectToDatabase, isMongoConnected, isStagingModeActive } from './mongoService.ts';
import {
  RevokedTokenModel,
  AuthRateLimitModel,
  type RateLimitScope,
} from '../models/AuthSecurity.ts';

/**
 * Raised when the distributed authentication security store (MongoDB) is required
 * and is unavailable, disconnected, or times out. Callers MUST fail closed.
 */
export class AuthSecurityUnavailableError extends Error {
  public readonly statusCode = 503;

  constructor(message = 'Authentication security service is temporarily unavailable. Please try again shortly.') {
    super(message);
    this.name = 'AuthSecurityUnavailableError';
  }
}

export interface RateLimitDecision {
  allowed: boolean;
  remainingSeconds: number;
  count?: number;
}

export interface AuthSecurityStore {
  /** Whether this store is currently operating in strict MongoDB distributed mode */
  isDistributedMode(): boolean;
  /** Authoritative current timestamp (defaults to new Date() in production) */
  now(): Date;

  // --- Distributed JWT Revocation ---
  revokeToken(jti: string, expiresAt: Date, userId?: string): Promise<void>;
  isTokenRevoked(jti: string): Promise<boolean>;
  purgeUserSecurityRecords(userIds: string[]): Promise<void>;

  // --- Distributed Atomic Rate Limiting ---
  /** Atomically consumes 1 slot in a fixed window (Registration, AI Coach, Suggestions). */
  consumeWindowLimit(
    scope: RateLimitScope,
    keyParts: string[],
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitDecision>;

  /**
   * Atomically acquires 1 attempt slot for lockout-based endpoints (Login, Change Password).
   * Prevents concurrent burst requests from bypassing thresholds before bcrypt completes.
   */
  acquireLockoutAttempt(
    scope: RateLimitScope,
    keyParts: string[],
    maxAttempts: number,
    lockDurationMs: number,
    windowMs?: number
  ): Promise<RateLimitDecision>;

  /** Marks an active lockout bucket as locked once maxAttempts failed attempts are reached. */
  finalizeFailedAttemptLockout(
    scope: RateLimitScope,
    keyParts: string[],
    maxAttempts: number,
    lockDurationMs: number
  ): Promise<void>;

  /** Releases/decrements a single successful attempt (e.g., valid login on shared NAT IP). */
  releaseSuccessfulAttempt(scope: RateLimitScope, keyParts: string[]): Promise<void>;

  /** Completely clears a failure counter after successful auth or password update. */
  resetRateLimit(scope: RateLimitScope, keyParts: string[]): Promise<void>;
}

/**
 * Safely normalizes an IP address for rate-limit bucketing without persisting raw IPs.
 */
export function normalizeIpKey(ip: string | undefined | null): string {
  const raw = String(ip || '').trim().toLowerCase();
  if (!raw) return 'unknown';
  const cleaned = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  return cleaned.slice(0, 128) || 'unknown';
}

/**
 * Safely normalizes an email address for rate-limit and user lookups.
 */
export function normalizeEmailKey(email: string | undefined | null): string {
  return String(email || '').trim().toLowerCase().slice(0, 254);
}

/**
 * Deterministically hashes a rate-limit bucket key using SHA-256 so no raw PII
 * (email addresses or IP addresses) is persisted in `auth_rate_limits`.
 */
export function hashRateLimitKey(scope: RateLimitScope, keyParts: string[]): string {
  const normalized = keyParts.map((part) => String(part || '').trim().toLowerCase()).join('|');
  return createHash('sha256').update(`auth_rl:v1:${scope}:${normalized}`).digest('hex');
}

/**
 * Returns true whenever MongoDB MUST be used as the authoritative distributed auth security store
 * with strict fail-closed semantics (zero in-memory fallback).
 */
export function isDistributedMongoRequired(): boolean {
  const hasMongoUri = Boolean((process.env.MONGODB_URI || process.env.MONGO_URI || '').trim());
  const isProdOrServerless =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.VERCEL) ||
    isStagingModeActive();
  return hasMongoUri || isProdOrServerless || isMongoConnected();
}

function withOperationTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new AuthSecurityUnavailableError(`Authentication security store timeout during ${label}.`));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function unwrapQuery<T>(queryOrPromise: any): Promise<T> {
  if (queryOrPromise && typeof queryOrPromise.lean === 'function') {
    return Promise.resolve(queryOrPromise.lean());
  }
  return Promise.resolve(queryOrPromise);
}

/**
 * Minimal Mongoose-compatible collection contracts injected into `MongoAuthSecurityBackend`
 * (defaults directly to the production Mongoose models in `server/models/AuthSecurity.ts`).
 */
export interface MongoAuthSecurityModels {
  revokedTokenModel: Pick<
    typeof RevokedTokenModel,
    'updateOne' | 'exists' | 'deleteMany'
  >;
  rateLimitModel: Pick<
    typeof AuthRateLimitModel,
    'deleteOne' | 'findOneAndUpdate' | 'updateOne'
  >;
  ensureConnected: () => Promise<boolean>;
  now?: () => Date;
  /** Timeout for establishing/verifying the MongoDB connection (default 6500ms > 5000ms serverSelectionTimeoutMS). */
  connectTimeoutMs?: number;
  /** Timeout for an individual indexed security query once connected (default 4500ms). */
  operationTimeoutMs?: number;
}

/**
 * Default timeout constants for `MongoAuthSecurityBackend`:
 * - `DEFAULT_CONNECT_TIMEOUT_MS` (6500ms) strictly exceeds Mongoose's 5000ms
 *   `serverSelectionTimeoutMS` / `connectTimeoutMS` so cold starts never prematurely
 *   abort with 503 before MongoDB completes connection establishment.
 * - `DEFAULT_OPERATION_TIMEOUT_MS` (4500ms) bounds individual indexed security queries
 *   once connected so outages still fail closed promptly.
 */
export const AUTH_SECURITY_TIMEOUTS = {
  DEFAULT_CONNECT_TIMEOUT_MS: 6_500,
  DEFAULT_OPERATION_TIMEOUT_MS: 4_500,
} as const;

async function defaultEnsureMongoConnected(): Promise<boolean> {
  if (isMongoConnected()) return true;
  await connectToDatabase();
  return isMongoConnected();
}

/**
 * Authoritative MongoDB-backed distributed authentication security backend.
 * Every operation uses atomic MongoDB primitives, checks `expiresAt` explicitly
 * (never relying on background TTL sweep timing), and fails closed on errors or timeouts.
 */
export class MongoAuthSecurityBackend implements AuthSecurityStore {
  private readonly revokedTokenModel: MongoAuthSecurityModels['revokedTokenModel'];
  private readonly rateLimitModel: MongoAuthSecurityModels['rateLimitModel'];
  private readonly ensureConnectedFn: () => Promise<boolean>;
  private readonly nowFn: () => Date;
  private readonly connectTimeoutMs: number;
  private readonly operationTimeoutMs: number;

  constructor(deps?: Partial<MongoAuthSecurityModels>) {
    this.revokedTokenModel = deps?.revokedTokenModel || RevokedTokenModel;
    this.rateLimitModel = deps?.rateLimitModel || AuthRateLimitModel;
    this.ensureConnectedFn = deps?.ensureConnected || defaultEnsureMongoConnected;
    this.nowFn = deps?.now || (() => new Date());
    this.operationTimeoutMs =
      deps?.operationTimeoutMs ?? AUTH_SECURITY_TIMEOUTS.DEFAULT_OPERATION_TIMEOUT_MS;
    this.connectTimeoutMs =
      deps?.connectTimeoutMs ??
      (deps?.operationTimeoutMs !== undefined
        ? deps.operationTimeoutMs
        : AUTH_SECURITY_TIMEOUTS.DEFAULT_CONNECT_TIMEOUT_MS);
  }

  public getTimeouts(): { connectTimeoutMs: number; operationTimeoutMs: number } {
    return {
      connectTimeoutMs: this.connectTimeoutMs,
      operationTimeoutMs: this.operationTimeoutMs,
    };
  }

  public isDistributedMode(): boolean {
    return true;
  }

  public now(): Date {
    return this.nowFn();
  }

  private async requireReady(operationName: string): Promise<void> {
    let connected = false;
    try {
      connected = await withOperationTimeout(
        this.ensureConnectedFn(),
        this.connectTimeoutMs,
        `${operationName}:connect`
      );
    } catch (err: any) {
      if (err instanceof AuthSecurityUnavailableError) throw err;
      throw new AuthSecurityUnavailableError(
        `Authentication security database connection failed during ${operationName}.`
      );
    }
    if (!connected) {
      throw new AuthSecurityUnavailableError(
        `Authentication security database is unavailable during ${operationName}.`
      );
    }
  }

  private async runMongoOp<T>(operationName: string, fn: () => Promise<T>): Promise<T> {
    await this.requireReady(operationName);
    try {
      return await withOperationTimeout(fn(), this.operationTimeoutMs, operationName);
    } catch (err: any) {
      if (err instanceof AuthSecurityUnavailableError) throw err;
      throw new AuthSecurityUnavailableError(
        `Authentication security database error during ${operationName}.`
      );
    }
  }

  // --- 1. Distributed JWT Revocation ---

  public async revokeToken(jti: string, expiresAt: Date, userId?: string): Promise<void> {
    if (!jti) return;
    const now = this.nowFn();
    if (expiresAt.getTime() <= now.getTime()) return;

    await this.runMongoOp('revokeToken', async () => {
      try {
        await this.revokedTokenModel.updateOne(
          { jti },
          {
            $setOnInsert: {
              jti,
              ...(userId ? { userId } : {}),
              expiresAt,
              createdAt: now,
            },
          },
          { upsert: true }
        );
      } catch (err: any) {
        // Concurrent logout of the exact same jti is idempotent
        if (err?.code === 11000) return;
        throw err;
      }
    });
  }

  public async isTokenRevoked(jti: string): Promise<boolean> {
    if (!jti) return false;
    const now = this.nowFn();
    return this.runMongoOp('isTokenRevoked', async () => {
      const found = await this.revokedTokenModel.exists({
        jti,
        expiresAt: { $gt: now },
      });
      return Boolean(found);
    });
  }

  public async purgeUserSecurityRecords(userIds: string[]): Promise<void> {
    const cleanIds = userIds.filter(Boolean);
    if (cleanIds.length === 0) return;

    const connected = await this.ensureConnectedFn().catch(() => false);
    if (!connected) return;

    await Promise.allSettled([
      this.revokedTokenModel.deleteMany({ userId: { $in: cleanIds } }),
    ]);
  }

  // --- 2. Distributed Atomic Rate Limiting ---

  public async consumeWindowLimit(
    scope: RateLimitScope,
    keyParts: string[],
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitDecision> {
    const now = this.nowFn();
    const keyHash = hashRateLimitKey(scope, keyParts);
    const epochZero = new Date(0);
    const nextExpiresAt = new Date(now.getTime() + windowMs);

    return this.runMongoOp(`consumeWindowLimit:${scope}`, async () => {
      // Single atomic aggregation-pipeline findOneAndUpdate:
      // - If the bucket does not exist or `expiresAt <= now` (even before MongoDB TTL sweep runs),
      //   resets `count` to 1 and starts a fresh window atomically.
      // - If the bucket is active (`expiresAt > now`), increments `count` atomically while
      //   preserving `windowStart`, `expiresAt`, and `createdAt`.
      // Eliminates the prior unconditional `deleteOne` round-trip and delete-then-upsert race window.
      const isWindowActive = { $gt: [{ $ifNull: ['$expiresAt', epochZero] }, now] };
      const updatePipeline = [
        {
          $set: {
            keyHash: { $literal: keyHash },
            scope: { $literal: scope },
            count: {
              $cond: {
                if: isWindowActive,
                then: { $add: [{ $ifNull: ['$count', 0] }, 1] },
                else: 1,
              },
            },
            windowStart: {
              $cond: {
                if: isWindowActive,
                then: { $ifNull: ['$windowStart', now] },
                else: now,
              },
            },
            lockUntil: null,
            expiresAt: {
              $cond: {
                if: isWindowActive,
                then: '$expiresAt',
                else: nextExpiresAt,
              },
            },
            createdAt: {
              $cond: {
                if: isWindowActive,
                then: { $ifNull: ['$createdAt', now] },
                else: now,
              },
            },
          },
        },
      ];

      let doc: any = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          doc = await unwrapQuery(
            (this.rateLimitModel.findOneAndUpdate as any)(
              { keyHash },
              updatePipeline,
              { upsert: true, returnDocument: 'after', updatePipeline: true }
            )
          );
          break;
        } catch (err: any) {
          // Concurrent initial upsert of a brand-new keyHash can throw E11000;
          // retrying immediately matches the newly inserted document atomically.
          if (err?.code === 11000 && attempt < 2) {
            continue;
          }
          throw err;
        }
      }

      if (!doc) {
        throw new AuthSecurityUnavailableError('Rate limit state could not be updated.');
      }

      const expiresAtMs = new Date(doc.expiresAt).getTime();
      if (doc.count > maxRequests) {
        const remainingSeconds = Math.max(1, Math.ceil((expiresAtMs - now.getTime()) / 1000));
        return { allowed: false, remainingSeconds, count: doc.count };
      }

      return { allowed: true, remainingSeconds: 0, count: doc.count };
    });
  }

  public async acquireLockoutAttempt(
    scope: RateLimitScope,
    keyParts: string[],
    maxAttempts: number,
    lockDurationMs: number,
    windowMs = 15 * 60 * 1000
  ): Promise<RateLimitDecision> {
    const now = this.nowFn();
    const keyHash = hashRateLimitKey(scope, keyParts);
    const epochZero = new Date(0);
    const effectiveWindowMs = Math.max(windowMs, lockDurationMs * 5);
    const freshExpiresAt = new Date(now.getTime() + effectiveWindowMs);
    const newLockUntil = new Date(now.getTime() + lockDurationMs);
    const lockExtendedExpiry = new Date(newLockUntil.getTime() + 60_000);

    return this.runMongoOp(`acquireLockoutAttempt:${scope}`, async () => {
      // Single atomic 2-stage aggregation-pipeline findOneAndUpdate:
      // Stage 1: If the bucket is missing, expired (`expiresAt <= now`), or had a completed
      //          lockout (`lockUntil != null && lockUntil <= now`), reset atomically to count=1,
      //          lockUntil=null, fresh expiresAt; otherwise increment count and retain state.
      // Stage 2: If post-increment `count > maxAttempts` and not already locked (`lockUntil == null`),
      //          atomically set `lockUntil = now + lockDurationMs` and extend `expiresAt`.
      // Eliminates BOTH the prior unconditional `deleteOne` and the follow-up `updateOne` round-trips.
      const isBucketActive = {
        $and: [
          { $gt: [{ $ifNull: ['$expiresAt', epochZero] }, now] },
          {
            $or: [
              { $eq: [{ $ifNull: ['$lockUntil', null] }, null] },
              { $gt: ['$lockUntil', now] },
            ],
          },
        ],
      };

      const shouldActivateLockout = {
        $and: [
          { $eq: [{ $ifNull: ['$lockUntil', null] }, null] },
          { $gt: ['$count', maxAttempts] },
        ],
      };

      const updatePipeline = [
        {
          $set: {
            keyHash: { $literal: keyHash },
            scope: { $literal: scope },
            count: {
              $cond: {
                if: isBucketActive,
                then: { $add: [{ $ifNull: ['$count', 0] }, 1] },
                else: 1,
              },
            },
            windowStart: {
              $cond: {
                if: isBucketActive,
                then: { $ifNull: ['$windowStart', now] },
                else: now,
              },
            },
            lockUntil: {
              $cond: {
                if: isBucketActive,
                then: { $ifNull: ['$lockUntil', null] },
                else: null,
              },
            },
            expiresAt: {
              $cond: {
                if: isBucketActive,
                then: '$expiresAt',
                else: freshExpiresAt,
              },
            },
            createdAt: {
              $cond: {
                if: isBucketActive,
                then: { $ifNull: ['$createdAt', now] },
                else: now,
              },
            },
          },
        },
        {
          $set: {
            lockUntil: {
              $cond: {
                if: shouldActivateLockout,
                then: newLockUntil,
                else: '$lockUntil',
              },
            },
            expiresAt: {
              $cond: {
                if: shouldActivateLockout,
                then: { $max: ['$expiresAt', lockExtendedExpiry] },
                else: '$expiresAt',
              },
            },
          },
        },
      ];

      let doc: any = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          doc = await unwrapQuery(
            (this.rateLimitModel.findOneAndUpdate as any)(
              { keyHash },
              updatePipeline,
              { upsert: true, returnDocument: 'after', updatePipeline: true }
            )
          );
          break;
        } catch (err: any) {
          // Concurrent initial upsert of a brand-new keyHash can throw E11000;
          // retrying immediately matches the newly inserted document atomically.
          if (err?.code === 11000 && attempt < 2) {
            continue;
          }
          throw err;
        }
      }

      if (!doc) {
        throw new AuthSecurityUnavailableError('Rate limit lockout state could not be updated.');
      }

      const lockUntilMs = doc.lockUntil ? new Date(doc.lockUntil).getTime() : 0;
      if (lockUntilMs > now.getTime()) {
        const remainingSeconds = Math.max(1, Math.ceil((lockUntilMs - now.getTime()) / 1000));
        return { allowed: false, remainingSeconds, count: doc.count };
      }

      if (doc.count > maxAttempts) {
        const remainingSeconds = Math.max(1, Math.ceil(lockDurationMs / 1000));
        return { allowed: false, remainingSeconds, count: doc.count };
      }

      return { allowed: true, remainingSeconds: 0, count: doc.count };
    });
  }

  public async finalizeFailedAttemptLockout(
    scope: RateLimitScope,
    keyParts: string[],
    maxAttempts: number,
    lockDurationMs: number
  ): Promise<void> {
    const now = this.nowFn();
    const keyHash = hashRateLimitKey(scope, keyParts);
    const lockUntil = new Date(now.getTime() + lockDurationMs);
    const expiresAt = new Date(lockUntil.getTime() + 60_000);

    await this.runMongoOp(`finalizeFailedAttemptLockout:${scope}`, async () => {
      await this.rateLimitModel.updateOne(
        {
          keyHash,
          count: { $gte: maxAttempts },
          $or: [{ lockUntil: null }, { lockUntil: { $lte: now } }],
        },
        { $set: { lockUntil, expiresAt } }
      );
    });
  }

  public async releaseSuccessfulAttempt(scope: RateLimitScope, keyParts: string[]): Promise<void> {
    const keyHash = hashRateLimitKey(scope, keyParts);
    await this.runMongoOp(`releaseSuccessfulAttempt:${scope}`, async () => {
      const updated: any = await unwrapQuery(
        this.rateLimitModel.findOneAndUpdate(
          { keyHash, count: { $gt: 0 }, lockUntil: null },
          { $inc: { count: -1 } },
          { returnDocument: 'after' }
        )
      );
      if (updated && updated.count <= 0) {
        await this.rateLimitModel.deleteOne({ keyHash, count: { $lte: 0 } });
      }
    });
  }

  public async resetRateLimit(scope: RateLimitScope, keyParts: string[]): Promise<void> {
    const keyHash = hashRateLimitKey(scope, keyParts);
    await this.runMongoOp(`resetRateLimit:${scope}`, async () => {
      await this.rateLimitModel.deleteOne({ keyHash });
    });
  }
}

/**
 * Local-only offline development backend used ONLY when:
 *   - NODE_ENV !== 'production'
 *   - !process.env.VERCEL
 *   - Neither MONGODB_URI nor MONGO_URI is configured
 *   - MongoDB is not connected
 * NEVER used as a fallback when MongoDB is configured or in production/Vercel.
 */
class LocalOfflineDevAuthSecurityBackend implements AuthSecurityStore {
  private revoked = new Map<string, { userId?: string; expiresAt: number }>();
  private rateLimits = new Map<
    string,
    { scope: RateLimitScope; count: number; lockUntil: number | null; expiresAt: number }
  >();

  public isDistributedMode(): boolean {
    return false;
  }

  public now(): Date {
    return new Date();
  }

  public async revokeToken(jti: string, expiresAt: Date, userId?: string): Promise<void> {
    if (!jti || expiresAt.getTime() <= Date.now()) return;
    this.revoked.set(jti, { userId, expiresAt: expiresAt.getTime() });
  }

  public async isTokenRevoked(jti: string): Promise<boolean> {
    if (!jti) return false;
    const entry = this.revoked.get(jti);
    if (!entry) return false;
    if (entry.expiresAt <= Date.now()) {
      this.revoked.delete(jti);
      return false;
    }
    return true;
  }

  public async purgeUserSecurityRecords(userIds: string[]): Promise<void> {
    const idSet = new Set(userIds.filter(Boolean));
    for (const [k, v] of this.revoked.entries()) {
      if (v.userId && idSet.has(v.userId)) this.revoked.delete(k);
    }
  }

  public async consumeWindowLimit(
    scope: RateLimitScope,
    keyParts: string[],
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitDecision> {
    const now = Date.now();
    const keyHash = hashRateLimitKey(scope, keyParts);
    let rec = this.rateLimits.get(keyHash);
    if (!rec || rec.expiresAt <= now) {
      rec = { scope, count: 0, lockUntil: null, expiresAt: now + windowMs };
    }
    rec.count += 1;
    this.rateLimits.set(keyHash, rec);
    if (rec.count > maxRequests) {
      return {
        allowed: false,
        remainingSeconds: Math.max(1, Math.ceil((rec.expiresAt - now) / 1000)),
        count: rec.count,
      };
    }
    return { allowed: true, remainingSeconds: 0, count: rec.count };
  }

  public async acquireLockoutAttempt(
    scope: RateLimitScope,
    keyParts: string[],
    maxAttempts: number,
    lockDurationMs: number,
    windowMs = 15 * 60 * 1000
  ): Promise<RateLimitDecision> {
    const now = Date.now();
    const keyHash = hashRateLimitKey(scope, keyParts);
    let rec = this.rateLimits.get(keyHash);
    if (
      !rec ||
      rec.expiresAt <= now ||
      (rec.lockUntil !== null && rec.lockUntil <= now)
    ) {
      rec = {
        scope,
        count: 0,
        lockUntil: null,
        expiresAt: now + Math.max(windowMs, lockDurationMs * 5),
      };
    }
    rec.count += 1;
    this.rateLimits.set(keyHash, rec);

    if (rec.lockUntil !== null && rec.lockUntil > now) {
      return {
        allowed: false,
        remainingSeconds: Math.max(1, Math.ceil((rec.lockUntil - now) / 1000)),
        count: rec.count,
      };
    }
    if (rec.count > maxAttempts) {
      if (rec.lockUntil === null) {
        rec.lockUntil = now + lockDurationMs;
        rec.expiresAt = Math.max(rec.expiresAt, rec.lockUntil + 60_000);
      }
      return {
        allowed: false,
        remainingSeconds: Math.max(1, Math.ceil((rec.lockUntil - now) / 1000)),
        count: rec.count,
      };
    }
    return { allowed: true, remainingSeconds: 0, count: rec.count };
  }

  public async finalizeFailedAttemptLockout(
    scope: RateLimitScope,
    keyParts: string[],
    maxAttempts: number,
    lockDurationMs: number
  ): Promise<void> {
    const now = Date.now();
    const keyHash = hashRateLimitKey(scope, keyParts);
    const rec = this.rateLimits.get(keyHash);
    if (rec && rec.count >= maxAttempts && (rec.lockUntil === null || rec.lockUntil <= now)) {
      rec.lockUntil = now + lockDurationMs;
      rec.expiresAt = Math.max(rec.expiresAt, rec.lockUntil + 60_000);
    }
  }

  public async releaseSuccessfulAttempt(scope: RateLimitScope, keyParts: string[]): Promise<void> {
    const keyHash = hashRateLimitKey(scope, keyParts);
    const rec = this.rateLimits.get(keyHash);
    if (rec && rec.lockUntil === null && rec.count > 0) {
      rec.count -= 1;
      if (rec.count <= 0) this.rateLimits.delete(keyHash);
    }
  }

  public async resetRateLimit(scope: RateLimitScope, keyParts: string[]): Promise<void> {
    this.rateLimits.delete(hashRateLimitKey(scope, keyParts));
  }
}

/**
 * Runtime router that ALWAYS enforces strict MongoDB distributed mode (zero fallback)
 * whenever MongoDB is configured, connected, or running in production/Vercel.
 */
export class RuntimeAuthSecurityStore implements AuthSecurityStore {
  private readonly mongoBackend: MongoAuthSecurityBackend;
  private readonly localDevBackend: LocalOfflineDevAuthSecurityBackend;

  constructor(mongoBackend?: MongoAuthSecurityBackend) {
    this.mongoBackend = mongoBackend || new MongoAuthSecurityBackend();
    this.localDevBackend = new LocalOfflineDevAuthSecurityBackend();
  }

  private resolveBackend(): AuthSecurityStore {
    if (isDistributedMongoRequired()) {
      return this.mongoBackend;
    }
    return this.localDevBackend;
  }

  public isDistributedMode(): boolean {
    return isDistributedMongoRequired();
  }

  public now(): Date {
    return this.resolveBackend().now();
  }

  public revokeToken(jti: string, expiresAt: Date, userId?: string): Promise<void> {
    return this.resolveBackend().revokeToken(jti, expiresAt, userId);
  }

  public isTokenRevoked(jti: string): Promise<boolean> {
    return this.resolveBackend().isTokenRevoked(jti);
  }

  public purgeUserSecurityRecords(userIds: string[]): Promise<void> {
    return this.resolveBackend().purgeUserSecurityRecords(userIds);
  }

  public consumeWindowLimit(
    scope: RateLimitScope,
    keyParts: string[],
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitDecision> {
    return this.resolveBackend().consumeWindowLimit(scope, keyParts, maxRequests, windowMs);
  }

  public acquireLockoutAttempt(
    scope: RateLimitScope,
    keyParts: string[],
    maxAttempts: number,
    lockDurationMs: number,
    windowMs?: number
  ): Promise<RateLimitDecision> {
    return this.resolveBackend().acquireLockoutAttempt(
      scope,
      keyParts,
      maxAttempts,
      lockDurationMs,
      windowMs
    );
  }

  public finalizeFailedAttemptLockout(
    scope: RateLimitScope,
    keyParts: string[],
    maxAttempts: number,
    lockDurationMs: number
  ): Promise<void> {
    return this.resolveBackend().finalizeFailedAttemptLockout(
      scope,
      keyParts,
      maxAttempts,
      lockDurationMs
    );
  }

  public releaseSuccessfulAttempt(scope: RateLimitScope, keyParts: string[]): Promise<void> {
    return this.resolveBackend().releaseSuccessfulAttempt(scope, keyParts);
  }

  public resetRateLimit(scope: RateLimitScope, keyParts: string[]): Promise<void> {
    return this.resolveBackend().resetRateLimit(scope, keyParts);
  }
}

export const defaultAuthSecurityStore = new RuntimeAuthSecurityStore();
