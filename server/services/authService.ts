import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { connectToDatabase, isMongoConnected, isStagingModeActive } from './mongoService.ts';
import { UserModel, type UserRole } from '../models/User.ts';
import {
  UserCategoryModel,
  HabitModel,
  TaskModel,
  HabitCompletionModel,
  TaskCompletionModel,
  FocusSessionModel,
  MockTestModel,
  RevisionScheduleModel,
} from '../models/HabitData.ts';
import { SyllabusPlanModel } from '../models/Syllabus.ts';
import { dbService } from './dbService.ts';
import {
  AuthSecurityUnavailableError,
  defaultAuthSecurityStore,
  isDistributedMongoRequired,
  normalizeEmailKey,
  normalizeIpKey,
  type AuthSecurityStore,
} from './authSecurityStore.ts';
import {
  classifyMongoPersistenceError,
  ensureAuthoritativeMongoReady,
} from '../utils/mongoPersistence.ts';
import type { CategoryItem } from '../../src/types.ts';

export interface AuthSessionUser {
  userId: string;
  email: string;
  name?: string;
  role: UserRole;
  authProvider?: 'password' | 'google';
  jti?: string;
  tv?: number;
  exp?: number;
}

export interface AuthResult {
  success: boolean;
  error?: string;
  user?: AuthSessionUser;
  token?: string;
  lockoutRemainingSeconds?: number;
  statusCode?: number;
}

export type LoginResult = AuthResult;
export type RegisterResult = AuthResult;

const DEV_ONLY_JWT_SECRET = 'habit_tracker_dev_only_jwt_secret_2026_local_fallback';
const SESSION_CACHE_TTL_MS = 5_000;

interface CachedUserSessionMeta {
  role: UserRole;
  authProvider?: 'password' | 'google';
  isDeactivated: boolean;
  tokenVersion: number;
  exists: boolean;
  cachedAt: number;
}

export class AuthService {
  private readonly securityStore: AuthSecurityStore;
  private readonly deactivatedUserIds = new Set<string>();
  private readonly deletedUserIds = new Set<string>();
  private readonly minTokenVersions = new Map<string, number>();
  private readonly sessionMetaCache = new Map<string, CachedUserSessionMeta>();

  constructor(securityStore: AuthSecurityStore = defaultAuthSecurityStore) {
    this.securityStore = securityStore;
  }

  /**
   * Returns the authoritative distributed security store (MongoDB-backed in production,
   * local dev fallback only when MongoDB is not configured in development).
   */
  public getSecurityStore(): AuthSecurityStore {
    return this.securityStore;
  }

  /**
   * Resolve a secure JWT signing secret.
   * Production/Vercel environments MUST set JWT_SECRET (>= 16 chars).
   */
  private getJwtSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (secret && secret.trim().length >= 16) {
      return secret.trim();
    }
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
      throw new Error('JWT_SECRET must be configured with at least 16 characters in production.');
    }
    return DEV_ONLY_JWT_SECRET;
  }

  private isValidObjectId(val: string): boolean {
    return /^[a-fA-F0-9]{24}$/.test(val);
  }

  private getTokenRevocationKey(rawToken: string, decoded?: { jti?: string } | null): string {
    if (decoded?.jti && typeof decoded.jti === 'string' && decoded.jti.trim()) {
      return decoded.jti.trim();
    }
    return `sha256:${createHash('sha256').update(rawToken).digest('hex')}`;
  }

  private resolveCurrentTokenVersion(userId: string): number {
    const localMin = this.minTokenVersions.get(userId);
    const localUser = dbService.findUserById(userId);
    const dbTv = typeof localUser?.tokenVersion === 'number' ? localUser.tokenVersion : 0;
    return typeof localMin === 'number' ? Math.max(localMin, dbTv) : dbTv;
  }

  /**
   * Immediately records session invalidation hints for the given user IDs and clears
   * any short-lived session metadata cache entries on this instance.
   */
  public invalidateUserSessions(
    userIds: string[],
    options: { isDeactivated?: boolean; minTokenVersion?: number; isDeleted?: boolean } = {}
  ): void {
    for (const rawId of userIds) {
      const id = String(rawId || '').trim();
      if (!id) continue;
      this.sessionMetaCache.delete(id);
      if (options.isDeactivated) {
        this.deactivatedUserIds.add(id);
      }
      if (options.isDeleted) {
        this.deletedUserIds.add(id);
      }
      if (typeof options.minTokenVersion === 'number' && Number.isFinite(options.minTokenVersion)) {
        const prev = this.minTokenVersions.get(id) ?? 0;
        this.minTokenVersions.set(id, Math.max(prev, options.minTokenVersion));
      }
    }
  }

  /**
   * Clears cached deactivation markers after an admin or re-login reactivation.
   */
  public markUserReactivated(userIds: string[]): void {
    for (const rawId of userIds) {
      const id = String(rawId || '').trim();
      if (!id) continue;
      this.deactivatedUserIds.delete(id);
      this.sessionMetaCache.delete(id);
    }
  }

  /**
   * Persists token revocation into the distributed `revoked_tokens` store.
   * Propagates `AuthSecurityUnavailableError` when distributed MongoDB is unavailable.
   */
  public async revokeToken(rawToken: string): Promise<void> {
    if (!rawToken || typeof rawToken !== 'string') return;
    const trimmed = rawToken.trim();
    if (!trimmed) return;

    let decoded: any = null;
    try {
      decoded = jwt.decode(trimmed);
    } catch {
      decoded = null;
    }

    const jti = this.getTokenRevocationKey(trimmed, decoded);
    const userId = decoded?.userId || decoded?.id || decoded?.sub;
    const nowMs = this.securityStore.now().getTime();
    const expMs =
      typeof decoded?.exp === 'number' && Number.isFinite(decoded.exp)
        ? decoded.exp * 1000
        : nowMs + 7 * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(Math.max(expMs, nowMs + 60_000));

    await this.securityStore.revokeToken(jti, expiresAt, userId ? String(userId) : undefined);
  }

  /**
   * Initializes the bootstrap admin account ONLY when `INITIAL_ADMIN_EMAIL` is explicitly configured.
   * Never provisions or elevates hardcoded personal email addresses.
   */
  public async ensurePersonalAccount(): Promise<{ email: string } | null> {
    return this.ensureAdminAccount();
  }

  public async ensureAdminAccount(): Promise<{ email: string } | null> {
    const email = (process.env.INITIAL_ADMIN_EMAIL || '').toLowerCase().trim();
    if (!email) {
      return null;
    }

    const configuredPassword = process.env.INITIAL_ADMIN_PASSWORD?.trim();
    const getBootstrapPassword = () => {
      if (
        (process.env.NODE_ENV === 'production' || process.env.VERCEL) &&
        (!configuredPassword || configuredPassword.length < 16)
      ) {
        throw new Error(
          'INITIAL_ADMIN_PASSWORD must be configured with at least 16 characters in production when provisioning the initial administrator.'
        );
      }
      return configuredPassword || 'BootstrapAdminPassword2026!';
    };

    try {
      await connectToDatabase();
      if (isMongoConnected()) {
        const existingAdmin = await UserModel.findOne({ email }).lean();
        if (existingAdmin) {
          const currentHash = (existingAdmin as any).passwordHash;
          if ((existingAdmin as any).role !== 'admin') {
            await UserModel.updateOne({ _id: (existingAdmin as any)._id }, { $set: { role: 'admin' } });
          }

          dbService.saveUserAuth({
            id: (existingAdmin as any)._id.toString(),
            email: (existingAdmin as any).email,
            name: (existingAdmin as any).name || 'Admin',
            passwordHash: currentHash,
            role: 'admin',
            tokenVersion: typeof (existingAdmin as any).tokenVersion === 'number' ? (existingAdmin as any).tokenVersion : 0,
            createdAt: ((existingAdmin as any).createdAt || new Date()).toISOString(),
          });
          return { email: (existingAdmin as any).email };
        }

        const passwordHash = await bcrypt.hash(getBootstrapPassword(), 12);
        const newAdmin = await UserModel.create({
          name: 'Admin',
          email,
          passwordHash,
          role: 'admin',
          tokenVersion: 0,
          createdAt: new Date(),
        });

        dbService.saveUserAuth({
          id: newAdmin._id.toString(),
          email: newAdmin.email,
          name: newAdmin.name || 'Admin',
          passwordHash: newAdmin.passwordHash,
          role: 'admin',
          tokenVersion: 0,
          createdAt: newAdmin.createdAt.toISOString(),
        });

        console.log(`[AuthService] Initialized bootstrap admin account in MongoDB Atlas for: ${email}`);
        return { email: newAdmin.email };
      }
    } catch (e) {
      console.warn('[AuthService] Could not ensure admin in MongoDB:', (e as any)?.message);
    }

    if (isStagingModeActive() && !isMongoConnected()) {
      return null;
    }

    const existingLocal = dbService.findUserByEmail(email);
    if (existingLocal) {
      if (existingLocal.role !== 'admin') {
        existingLocal.role = 'admin';
        dbService.saveUserAuth(existingLocal);
      }
      return { email: existingLocal.email };
    }

    const fallbackHash = await bcrypt.hash(getBootstrapPassword(), 12);
    dbService.saveUserAuth({
      id: 'usr_admin',
      email,
      name: 'Admin',
      passwordHash: fallbackHash,
      role: 'admin',
      tokenVersion: 0,
      createdAt: new Date().toISOString(),
    });
    console.log(`[AuthService] Initialized bootstrap admin account in local store for: ${email}`);

    return { email };
  }

  /**
   * Registers a new regular user account (role is ALWAYS 'user').
   * Enforces distributed atomic rate limiting (10 attempts / 15 minutes per IP) with fail-closed 503 behavior.
   */
  public async register(
    emailInput: string,
    passwordInput: string,
    nameInput: string = 'User',
    ip: string = 'unknown',
    authProvider: 'password' | 'google' = 'password'
  ): Promise<RegisterResult> {
    const ipKey = normalizeIpKey(ip);

    // Distributed rate limit check FIRST (fail closed with 503 if Mongo security store is unavailable)
    try {
      const rateLimit = await this.securityStore.consumeWindowLimit(
        'register_ip',
        [ipKey],
        10,
        15 * 60 * 1000
      );
      if (!rateLimit.allowed) {
        return {
          success: false,
          statusCode: 429,
          error: `Too many registration attempts. Please wait ${rateLimit.remainingSeconds} seconds before retrying.`,
          lockoutRemainingSeconds: rateLimit.remainingSeconds,
        };
      }
    } catch (err: any) {
      return {
        success: false,
        statusCode: 503,
        error:
          err instanceof AuthSecurityUnavailableError
            ? err.message
            : 'Authentication security service is temporarily unavailable. Please try again shortly.',
      };
    }

    if (typeof emailInput !== 'string' || typeof passwordInput !== 'string') {
      return {
        success: false,
        statusCode: 400,
        error: 'Email and password must be valid text values.',
      };
    }

    const normalizedEmail = normalizeEmailKey(emailInput);
    const trimmedName = (typeof nameInput === 'string' ? nameInput.trim() : '') || 'User';

    if (!normalizedEmail || !passwordInput) {
      return {
        success: false,
        statusCode: 400,
        error: 'Email and password are required.',
      };
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return {
        success: false,
        statusCode: 400,
        error: 'Please enter a valid email address.',
      };
    }

    if (passwordInput.length < 8) {
      return {
        success: false,
        statusCode: 400,
        error: 'Password must be at least 8 characters long.',
      };
    }

    if (Buffer.byteLength(passwordInput, 'utf8') > 72) {
      return {
        success: false,
        statusCode: 400,
        error: 'Password must be 72 characters or fewer.',
      };
    }

    // Ensure configured bootstrap admin is initialized (no-op if INITIAL_ADMIN_EMAIL is unset)
    await this.ensureAdminAccount();

    const mongoRequired = isDistributedMongoRequired();
    try {
      await connectToDatabase();
      if (mongoRequired && !isMongoConnected()) {
        return {
          success: false,
          statusCode: 503,
          error: 'The account database is temporarily unavailable. Please try again shortly.',
        };
      }
      if (isMongoConnected()) {
        const existing = await UserModel.findOne({ email: normalizedEmail }).lean();
        if (existing) {
          return {
            success: false,
            statusCode: 400,
            error: 'An account with this email address already exists. Please log in.',
          };
        }
      }
    } catch (err: any) {
      console.warn('[AuthService] Error checking user existence in MongoDB:', err?.message);
      if (mongoRequired) {
        return {
          success: false,
          statusCode: 503,
          error: 'The account database is temporarily unavailable. Please try again shortly.',
        };
      }
    }

    const localExisting = dbService.findUserByEmail(normalizedEmail);
    if (localExisting) {
      return {
        success: false,
        statusCode: 400,
        error: 'An account with this email address already exists. Please log in.',
      };
    }

    const passwordHash = await bcrypt.hash(passwordInput, 12);
    let createdUserId = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const role: UserRole = 'user'; // Strictly enforce normal user role

    const resolvedAuthProvider: 'password' | 'google' =
      authProvider === 'google' ? 'google' : 'password';

    try {
      if (isMongoConnected()) {
        const newUser = await UserModel.create({
          name: trimmedName,
          email: normalizedEmail,
          passwordHash,
          role,
          authProvider: resolvedAuthProvider,
          tokenVersion: 0,
          createdAt: new Date(),
        });
        createdUserId = newUser._id.toString();
      }
    } catch (err: any) {
      console.error('[AuthService] Error saving new user to MongoDB:', err?.message || err);
      return {
        success: false,
        statusCode: err?.code === 11000 ? 400 : 503,
        error:
          err?.code === 11000
            ? 'An account with this email address already exists. Please log in.'
            : 'Failed to create user account. Please try again.',
      };
    }

    // Save to local store as well
    dbService.saveUserAuth({
      id: createdUserId,
      email: normalizedEmail,
      name: trimmedName,
      passwordHash,
      role,
      authProvider: resolvedAuthProvider,
      tokenVersion: 0,
      createdAt: new Date().toISOString(),
    });

    // Seed default category suite for new accounts
    const initialCategories: CategoryItem[] = [
      { id: 'cat_ssc_cgl', name: 'SSC CGL', icon: '🎯', color: '#f59e0b', isDefault: true },
      { id: 'cat_technical', name: 'Technical', icon: '💻', color: '#3b82f6', isDefault: true },
      { id: 'cat_english', name: 'English', icon: '🗣️', color: '#8b5cf6', isDefault: true },
      { id: 'cat_health_fitness', name: 'Health/Fitness', icon: '💪', color: '#10b981', isDefault: true },
      { id: 'cat_personal_learning', name: 'Personal Learning', icon: '📖', color: '#7c3aed', isDefault: true },
      { id: 'cat_other', name: 'Other', icon: '📌', color: '#78716c', isDefault: true },
    ];
    dbService.saveCategories(createdUserId, initialCategories);
    if (isMongoConnected()) {
      try {
        await UserCategoryModel.create({
          id: 'cat_personal_learning',
          userId: createdUserId,
          name: 'Personal Learning',
          icon: '📖',
          color: '#7c3aed',
          isDefault: true,
        });
      } catch (catErr: any) {
        console.warn('[AuthService] Error creating initial category for new user:', catErr?.message);
      }
    }

    this.deletedUserIds.delete(createdUserId);
    this.deactivatedUserIds.delete(createdUserId);
    this.minTokenVersions.set(createdUserId, 0);

    const sessionUser: AuthSessionUser = {
      userId: createdUserId,
      email: normalizedEmail,
      name: trimmedName,
      role,
      authProvider: resolvedAuthProvider,
      tv: 0,
    };
    const token = this.issueToken(sessionUser, '7d');

    return {
      success: true,
      user: {
        userId: sessionUser.userId,
        email: sessionUser.email,
        name: sessionUser.name,
        role: sessionUser.role,
        authProvider: resolvedAuthProvider,
      },
      token,
    };
  }

  /**
   * Authenticates any user credentials (admin or regular user).
   * Uses atomic distributed lockout rate limiting (5 failures -> 60s lockout) with fail-closed 503 handling.
   */
  public async login(
    emailInput: string,
    passwordInput: string,
    ip: string = '127.0.0.1',
    rememberMe: boolean = true
  ): Promise<LoginResult> {
    if (typeof emailInput !== 'string' || typeof passwordInput !== 'string') {
      return {
        success: false,
        statusCode: 401,
        error: 'Invalid email or password.',
      };
    }

    const normalizedEmail = normalizeEmailKey(emailInput);
    const ipKey = normalizeIpKey(ip);

    if (!normalizedEmail || !passwordInput) {
      return {
        success: false,
        statusCode: 401,
        error: 'Email and password are required.',
      };
    }

    // Acquire atomic distributed lockout slots BEFORE bcrypt verification (prevents concurrent burst bypass)
    try {
      const pairLimit = await this.securityStore.acquireLockoutAttempt(
        'login_pair',
        [ipKey, normalizedEmail],
        5,
        60 * 1000
      );
      if (!pairLimit.allowed) {
        return {
          success: false,
          statusCode: 429,
          error: `Too many failed login attempts. Please wait ${pairLimit.remainingSeconds} seconds before retrying.`,
          lockoutRemainingSeconds: pairLimit.remainingSeconds,
        };
      }

      const ipLimit = await this.securityStore.acquireLockoutAttempt(
        'login_ip',
        [ipKey],
        30,
        60 * 1000
      );
      if (!ipLimit.allowed) {
        return {
          success: false,
          statusCode: 429,
          error: `Too many login attempts from this network. Please wait ${ipLimit.remainingSeconds} seconds before retrying.`,
          lockoutRemainingSeconds: ipLimit.remainingSeconds,
        };
      }
    } catch (err: any) {
      return {
        success: false,
        statusCode: 503,
        error:
          err instanceof AuthSecurityUnavailableError
            ? err.message
            : 'Authentication security service is temporarily unavailable. Please try again shortly.',
      };
    }

    // Ensure configured bootstrap admin exists (no-op if INITIAL_ADMIN_EMAIL is unset)
    await this.ensureAdminAccount();

    let foundUser: {
      id: string;
      email: string;
      name?: string;
      passwordHash: string;
      role: UserRole;
      tokenVersion: number;
      isDeactivated?: boolean;
      suspensionSource?: 'admin' | 'self' | null;
      fromMongo: boolean;
    } | null = null;

    const mongoRequired = isDistributedMongoRequired();
    try {
      await connectToDatabase();
      if (mongoRequired && !isMongoConnected()) {
        return {
          success: false,
          statusCode: 503,
          error: 'The account database is temporarily unavailable. Please try again shortly.',
        };
      }
      if (isMongoConnected()) {
        const mongoUser = await UserModel.findOne({ email: normalizedEmail }).lean();
        if (mongoUser) {
          foundUser = {
            id: (mongoUser as any)._id.toString(),
            email: (mongoUser as any).email,
            name: (mongoUser as any).name || 'User',
            passwordHash: (mongoUser as any).passwordHash,
            role: ((mongoUser as any).role as UserRole) || 'user',
            tokenVersion: typeof (mongoUser as any).tokenVersion === 'number' ? (mongoUser as any).tokenVersion : 0,
            isDeactivated: Boolean((mongoUser as any).isDeactivated),
            suspensionSource: (mongoUser as any).suspensionSource || null,
            fromMongo: true,
          };
        }
      }
    } catch (e) {
      console.warn('[AuthService] MongoDB lookup error during login:', (e as any)?.message);
      if (mongoRequired) {
        return {
          success: false,
          statusCode: 503,
          error: 'The account database is temporarily unavailable. Please try again shortly.',
        };
      }
    }

    if (!foundUser && !mongoRequired) {
      const localUser = dbService.findUserByEmail(normalizedEmail);
      if (localUser && localUser.passwordHash) {
        foundUser = {
          id: localUser.id,
          email: localUser.email,
          name: localUser.name || 'User',
          passwordHash: localUser.passwordHash,
          role: localUser.role || 'user',
          tokenVersion: typeof localUser.tokenVersion === 'number' ? localUser.tokenVersion : 0,
          isDeactivated: Boolean(localUser.isDeactivated),
          suspensionSource: localUser.suspensionSource || null,
          fromMongo: false,
        };
      }
    }

    // Constant-work dummy hash comparison to prevent user-enumeration timing leaks
    const dummyHash = '$2a$12$e8Y5tGzR9dE1gY9p34wYyeuM72iI5Y5iQ5gPqU4Lw9X3H4z6e2/1e';
    const hashToCompare = foundUser ? foundUser.passwordHash : dummyHash;
    const isPasswordValid = await bcrypt.compare(passwordInput, hashToCompare).catch(() => false);

    if (!foundUser || !isPasswordValid) {
      try {
        await this.securityStore.finalizeFailedAttemptLockout(
          'login_pair',
          [ipKey, normalizedEmail],
          5,
          60 * 1000
        );
      } catch {
        // Already atomically tracked during acquireLockoutAttempt
      }

      return {
        success: false,
        statusCode: 401,
        error: 'Invalid email or password.',
      };
    }

    // Successful authentication: reset pair failure counter and release IP slot
    try {
      await Promise.all([
        this.securityStore.resetRateLimit('login_pair', [ipKey, normalizedEmail]),
        this.securityStore.releaseSuccessfulAttempt('login_ip', [ipKey]),
      ]);
    } catch {
      // Non-blocking cleanup after verified authentication
    }

    // Block administrator-suspended accounts from self-reactivating on password login
    if (foundUser.isDeactivated && foundUser.suspensionSource === 'admin') {
      return {
        success: false,
        statusCode: 403,
        error: 'Your account has been suspended by an administrator. Please contact support to request reactivation.',
      };
    }

    // Update lastLoginAt and reactivate self-deactivated account cleanly upon valid password login
    if (foundUser.isDeactivated) {
      try {
        if (isMongoConnected() && this.isValidObjectId(foundUser.id)) {
          await UserModel.updateOne(
            { _id: foundUser.id, suspensionSource: { $ne: 'admin' } },
            { $set: { isDeactivated: false, deactivatedAt: null, suspensionSource: null, lastLoginAt: new Date() } }
          );
        }
      } catch {
        // Non-blocking
      }
      const localUser = dbService.findUserById(foundUser.id);
      if (localUser && localUser.suspensionSource !== 'admin') {
        localUser.isDeactivated = false;
        localUser.deactivatedAt = undefined;
        localUser.suspensionSource = null;
        dbService.saveUserAuth(localUser);
      }
      this.markUserReactivated([foundUser.id]);
    } else {
      try {
        if (isMongoConnected() && this.isValidObjectId(foundUser.id)) {
          await UserModel.updateOne({ _id: foundUser.id }, { $set: { lastLoginAt: new Date() } });
        }
      } catch {
        // Non-blocking
      }
    }

    // Never auto-elevate hardcoded personal emails or `admin@` prefixes.
    // Only the explicitly configured INITIAL_ADMIN_EMAIL (if any) is elevated during ensureAdminAccount().
    const sessionUser: AuthSessionUser = {
      userId: foundUser.id,
      email: foundUser.email,
      name: foundUser.name,
      role: foundUser.role,
      tv: foundUser.tokenVersion,
    };

    const token = this.issueToken(sessionUser, rememberMe ? '7d' : '24h');

    return {
      success: true,
      user: {
        userId: sessionUser.userId,
        email: sessionUser.email,
        name: sessionUser.name,
        role: sessionUser.role,
      },
      token,
    };
  }

  /**
   * Shared Google ID token verification helper (validates aud, iss, email_verified, and exp).
   */
  public async verifyGoogleIdToken(credential: string): Promise<
    | { ok: true; email: string; name?: string }
    | { ok: false; statusCode: number; error: string }
  > {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || process.env.VITE_GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      return { ok: false, statusCode: 401, error: 'Google sign-in is not configured. Please contact the administrator.' };
    }
    if (!credential || typeof credential !== 'string' || credential.length > 8192) {
      return { ok: false, statusCode: 401, error: 'Google sign-in could not be verified.' };
    }

    let verificationResponse: Response;
    try {
      verificationResponse = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
        { signal: AbortSignal.timeout(8000) }
      );
    } catch {
      return {
        ok: false,
        statusCode: 503,
        error: 'Unable to reach Google sign-in right now. Please try again shortly.',
      };
    }
    if (!verificationResponse.ok) {
      return { ok: false, statusCode: 401, error: 'Google sign-in could not be verified. Please try again.' };
    }
    const claims = (await verificationResponse.json().catch(() => ({}))) as {
      aud?: string;
      iss?: string;
      email?: string;
      email_verified?: boolean | string;
      name?: string;
      exp?: string;
    };
    const expSeconds = claims.exp !== undefined ? Number(claims.exp) : NaN;
    const validIssuer =
      claims.iss === 'accounts.google.com' || claims.iss === 'https://accounts.google.com';
    if (
      claims.aud !== clientId ||
      !validIssuer ||
      !claims.email ||
      !(claims.email_verified === true || claims.email_verified === 'true') ||
      !Number.isFinite(expSeconds) ||
      expSeconds * 1000 <= Date.now()
    ) {
      return { ok: false, statusCode: 401, error: 'Google sign-in could not be verified. Please try again.' };
    }

    return {
      ok: true,
      email: normalizeEmailKey(claims.email),
      name: typeof claims.name === 'string' ? claims.name : undefined,
    };
  }

  /** Verify a Google ID token and sign in or create the matching account. */
  public async loginWithGoogle(credential: string, ip: string = 'google-oauth'): Promise<AuthResult> {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || process.env.VITE_GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      return { success: false, statusCode: 401, error: 'Google sign-in is not configured. Please contact the administrator.' };
    }
    if (!credential || typeof credential !== 'string') {
      return { success: false, statusCode: 401, error: 'Google sign-in could not be verified.' };
    }

    const ipKey = normalizeIpKey(ip);
    try {
      const ipLimit = await this.securityStore.acquireLockoutAttempt('login_ip', [ipKey], 30, 60 * 1000);
      if (!ipLimit.allowed) {
        return {
          success: false,
          statusCode: 429,
          error: `Too many sign-in attempts from this network. Please wait ${ipLimit.remainingSeconds} seconds before retrying.`,
          lockoutRemainingSeconds: ipLimit.remainingSeconds,
        };
      }
    } catch (err: any) {
      return {
        success: false,
        statusCode: 503,
        error:
          err instanceof AuthSecurityUnavailableError
            ? err.message
            : 'Authentication security service is temporarily unavailable. Please try again shortly.',
      };
    }

    const verified = await this.verifyGoogleIdToken(credential);
    if (!verified.ok) {
      const failure = verified as { ok: false; statusCode: number; error: string };
      return { success: false, statusCode: failure.statusCode, error: failure.error };
    }

    const email = verified.email;
    let existingUser: {
      id: string;
      email: string;
      name?: string;
      role?: UserRole;
      authProvider?: 'password' | 'google';
      tokenVersion?: number;
      isDeactivated?: boolean;
      suspensionSource?: 'admin' | 'self' | null;
    } | null = null;
    const mongoRequired = isDistributedMongoRequired();
    await connectToDatabase();
    if (mongoRequired && !isMongoConnected()) {
      return {
        success: false,
        statusCode: 503,
        error: 'The account database is temporarily unavailable. Please try again shortly.',
      };
    }
    if (isMongoConnected()) {
      const mongoUser = (await UserModel.findOne({ email })
        .select('_id email name role authProvider tokenVersion isDeactivated suspensionSource')
        .lean()) as any;
      if (mongoUser) {
        existingUser = {
          id: String(mongoUser._id),
          email: mongoUser.email,
          name: mongoUser.name || verified.name || 'User',
          role: mongoUser.role || 'user',
          authProvider: mongoUser.authProvider || 'password',
          tokenVersion: typeof mongoUser.tokenVersion === 'number' ? mongoUser.tokenVersion : 0,
          isDeactivated: Boolean(mongoUser.isDeactivated),
          suspensionSource: mongoUser.suspensionSource || null,
        };
        if (existingUser.isDeactivated && existingUser.suspensionSource === 'admin') {
          return {
            success: false,
            statusCode: 403,
            error: 'Your account has been suspended by an administrator. Please contact support to request reactivation.',
          };
        }
        await UserModel.updateOne(
          { _id: mongoUser._id, suspensionSource: { $ne: 'admin' } },
          { $set: { lastLoginAt: new Date(), isDeactivated: false, deactivatedAt: null, suspensionSource: null } }
        );
      }
    }

    if (!existingUser && !mongoRequired) {
      const localUser = dbService.findUserByEmail(email);
      if (localUser) {
        existingUser = {
          id: localUser.id,
          email: localUser.email,
          name: localUser.name || verified.name || 'User',
          role: localUser.role || 'user',
          authProvider: localUser.authProvider || 'password',
          tokenVersion: typeof localUser.tokenVersion === 'number' ? localUser.tokenVersion : 0,
          isDeactivated: Boolean(localUser.isDeactivated),
          suspensionSource: localUser.suspensionSource || null,
        };
        if (existingUser.isDeactivated && existingUser.suspensionSource === 'admin') {
          return {
            success: false,
            statusCode: 403,
            error: 'Your account has been suspended by an administrator. Please contact support to request reactivation.',
          };
        }
        if (localUser.isDeactivated) {
          localUser.isDeactivated = false;
          localUser.deactivatedAt = undefined;
          localUser.suspensionSource = null;
          dbService.saveUserAuth(localUser);
        }
      }
    }

    if (!existingUser) {
      return this.register(email, randomBytes(32).toString('hex'), verified.name || 'User', ip, 'google');
    }

    if (existingUser.isDeactivated) {
      this.markUserReactivated([existingUser.id]);
    }

    const sessionUser: AuthSessionUser = {
      userId: existingUser.id,
      email: existingUser.email,
      name: existingUser.name,
      role: existingUser.role || 'user',
      authProvider: existingUser.authProvider || 'password',
      tv: existingUser.tokenVersion ?? 0,
    };
    const token = this.issueToken(sessionUser, '7d');

    return {
      success: true,
      user: {
        userId: sessionUser.userId,
        email: sessionUser.email,
        name: sessionUser.name,
        role: sessionUser.role,
        authProvider: sessionUser.authProvider,
      },
      token,
    };
  }

  /**
   * Issues a signed HS256 JWT session token with unique `jti` and `tv` (tokenVersion) claims.
   */
  public issueToken(user: AuthSessionUser, expiresIn: string = '7d'): string {
    const jti = user.jti || randomUUID();
    const tv = typeof user.tv === 'number' ? user.tv : this.resolveCurrentTokenVersion(user.userId);
    return jwt.sign(
      {
        userId: user.userId,
        email: user.email,
        name: user.name,
        role: user.role || 'user',
        jti,
        tv,
      },
      this.getJwtSecret(),
      { algorithm: 'HS256', expiresIn: (expiresIn || '7d') as any }
    );
  }

  /**
   * Synchronously verifies JWT cryptographic signature (HS256 only, zero legacy fallback secret),
   * expiry, and in-process session invalidation hints.
   * For authoritative distributed revocation and DB role/status validation, pair with
   * `verifySessionStateWithStatus()` / `verifyRequestAuthWithStatus()`.
   */
  public verifyToken(token: string): AuthSessionUser | null {
    if (!token || typeof token !== 'string') return null;
    try {
      const secret = this.getJwtSecret();
      const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] }) as any;
      const userId = decoded?.userId || decoded?.id || decoded?.sub;
      if (!decoded || !decoded.email || !userId) {
        return null;
      }

      const normalizedUserId = String(userId);
      const tokenTv = typeof decoded.tv === 'number' ? decoded.tv : 0;

      // Fast-path reject tokens already known to be superseded by password update/reset or deletion
      if (this.deletedUserIds.has(normalizedUserId)) {
        return null;
      }
      const minTv = this.minTokenVersions.get(normalizedUserId);
      if (typeof minTv === 'number' && tokenTv < minTv) {
        return null;
      }

      return {
        userId: normalizedUserId,
        email: String(decoded.email),
        name: decoded.name || 'User',
        role: (decoded.role as UserRole) || 'user',
        jti: typeof decoded.jti === 'string' ? decoded.jti : this.getTokenRevocationKey(token, decoded),
        tv: tokenTv,
        exp: typeof decoded.exp === 'number' ? decoded.exp : undefined,
      };
    } catch {
      return null;
    }
  }

  /**
   * Authoritatively verifies session validity against:
   * 1. Distributed `revoked_tokens` store (fail-closed on Mongo outage/timeout)
   * 2. Persisted user state (`tokenVersion`, `isDeactivated`, deletion, authoritative `role`)
   *
   * Returns `{ active, unavailable?, role? }` so callers can distinguish transient DB outage (503)
   * from revoked/invalid sessions (401).
   */
  public async verifySessionStateWithStatus(
    user: AuthSessionUser | null | undefined,
    options: { bypassCache?: boolean } = {}
  ): Promise<{ active: boolean; unavailable?: boolean; role?: UserRole; authProvider?: 'password' | 'google' }> {
    if (!user || !user.userId) {
      return { active: false };
    }

    const userId = String(user.userId);
    const tokenTv = typeof user.tv === 'number' ? user.tv : 0;

    // 1. Check distributed token revocation store FIRST (fail-closed when Mongo is unavailable)
    if (user.jti) {
      try {
        const revoked = await this.securityStore.isTokenRevoked(user.jti);
        if (revoked) {
          return { active: false };
        }
      } catch (err: any) {
        if (err instanceof AuthSecurityUnavailableError) {
          return { active: false, unavailable: true };
        }
        return { active: false, unavailable: true };
      }
    }

    // 2. Fast-path local invalidation checks (never bypasses authoritative DB checks below)
    if (this.deletedUserIds.has(userId) || this.deactivatedUserIds.has(userId)) {
      return { active: false };
    }
    const localMinTv = this.minTokenVersions.get(userId);
    if (typeof localMinTv === 'number' && tokenTv < localMinTv) {
      return { active: false };
    }

    // 3. Optional short-lived positive cache (always bypassed for admin routes)
    const nowMs = Date.now();
    if (!options.bypassCache) {
      const cached = this.sessionMetaCache.get(userId);
      if (cached && nowMs - cached.cachedAt < SESSION_CACHE_TTL_MS) {
        if (!cached.exists || cached.isDeactivated || tokenTv < cached.tokenVersion) {
          return { active: false };
        }
        return { active: true, role: cached.role, authProvider: cached.authProvider };
      }
    }

    // 4. Authoritative user state lookup (MongoDB if connected/required; local dbService in local dev)
    const mongoRequired = isDistributedMongoRequired();
    if (mongoRequired || isMongoConnected()) {
      try {
        if (!isMongoConnected()) {
          await connectToDatabase();
        }
        if (mongoRequired && !isMongoConnected()) {
          return { active: false, unavailable: true };
        }
        if (isMongoConnected()) {
          let mongoUser: any = null;
          if (this.isValidObjectId(userId)) {
            mongoUser = await UserModel.findById(userId)
              .select('_id role authProvider isDeactivated tokenVersion')
              .lean();
          } else if (user.email) {
            mongoUser = await UserModel.findOne({ email: normalizeEmailKey(user.email) })
              .select('_id role authProvider isDeactivated tokenVersion')
              .lean();
          }

          if (!mongoUser) {
            // In authoritative MongoDB/production mode, ALWAYS fail closed for any missing user (including non-ObjectId IDs)
            this.sessionMetaCache.set(userId, {
              role: 'user',
              isDeactivated: true,
              tokenVersion: Number.MAX_SAFE_INTEGER,
              exists: false,
              cachedAt: nowMs,
            });
            return { active: false };
          } else {
            const dbRole: UserRole = (mongoUser.role as UserRole) || 'user';
            const dbAuthProvider: 'password' | 'google' =
              mongoUser.authProvider === 'google' ? 'google' : 'password';
            const dbDeactivated = Boolean(mongoUser.isDeactivated);
            const dbTv = typeof mongoUser.tokenVersion === 'number' ? mongoUser.tokenVersion : 0;

            this.sessionMetaCache.set(userId, {
              role: dbRole,
              authProvider: dbAuthProvider,
              isDeactivated: dbDeactivated,
              tokenVersion: dbTv,
              exists: true,
              cachedAt: nowMs,
            });

            if (dbDeactivated || tokenTv < dbTv) {
              return { active: false };
            }
            return { active: true, role: dbRole, authProvider: dbAuthProvider };
          }
        }
      } catch {
        return { active: false, unavailable: true };
      }
    }

    // Local non-Mongo store authoritative check
    const localUser = dbService.findUserById(userId);
    if (localUser) {
      const dbRole: UserRole = localUser.role || 'user';
      const dbAuthProvider: 'password' | 'google' =
        localUser.authProvider === 'google' ? 'google' : 'password';
      const dbDeactivated = Boolean(localUser.isDeactivated);
      const dbTv = typeof localUser.tokenVersion === 'number' ? localUser.tokenVersion : 0;

      if (dbDeactivated || tokenTv < dbTv) {
        return { active: false };
      }
      return { active: true, role: dbRole, authProvider: dbAuthProvider };
    }

    // Never fall through to synthetic active sessions in production/Vercel/authoritative Mongo mode
    if (
      mongoRequired ||
      isMongoConnected() ||
      process.env.NODE_ENV === 'production' ||
      Boolean(process.env.VERCEL)
    ) {
      return { active: false };
    }

    // Synthetic unit-test JWT not backed by a persisted local user row (dev/unit-test only)
    return { active: true, role: user.role || 'user' };
  }

  /**
   * Convenience boolean wrapper over `verifySessionStateWithStatus()`.
   */
  public async verifySessionState(
    user: AuthSessionUser | null | undefined,
    options: { bypassCache?: boolean } = {}
  ): Promise<boolean> {
    const status = await this.verifySessionStateWithStatus(user, options);
    return status.active;
  }

  /**
   * Secure method for an authenticated user to change their password (Account & Security -> Update Password).
   * Increments `tokenVersion` and invalidates all prior sessions immediately.
   */
  public async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    userEmail?: string,
    confirmPassword?: string
  ): Promise<{ success: boolean; error?: string; token?: string; user?: AuthSessionUser; statusCode?: number }> {
    if (!currentPassword || typeof currentPassword !== 'string') {
      return { success: false, statusCode: 400, error: 'Current password is required.' };
    }
    if (!newPassword || typeof newPassword !== 'string') {
      return { success: false, statusCode: 400, error: 'New password is required.' };
    }
    if (newPassword.trim().length === 0) {
      return { success: false, statusCode: 400, error: 'New password cannot consist of spaces only.' };
    }
    if (newPassword.length < 8) {
      return { success: false, statusCode: 400, error: 'New password must be at least 8 characters long.' };
    }
    if (Buffer.byteLength(newPassword, 'utf8') > 72) {
      return { success: false, statusCode: 400, error: 'New password must be 72 characters or fewer.' };
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return { success: false, statusCode: 400, error: 'New password and confirmation do not match.' };
    }
    if (newPassword === currentPassword) {
      return { success: false, statusCode: 400, error: 'New password must be different from your current password.' };
    }

    const rateLimitActor = userId || normalizeEmailKey(userEmail) || 'unknown';
    try {
      const rateLimit = await this.securityStore.acquireLockoutAttempt(
        'change_password',
        [rateLimitActor],
        10,
        5 * 60 * 1000
      );
      if (!rateLimit.allowed) {
        return {
          success: false,
          statusCode: 429,
          error: `Too many incorrect password attempts. Please wait ${rateLimit.remainingSeconds} seconds before trying again.`,
        };
      }
    } catch (err: any) {
      return {
        success: false,
        statusCode: 503,
        error:
          err instanceof AuthSecurityUnavailableError
            ? err.message
            : 'Authentication security service is temporarily unavailable. Please try again shortly.',
      };
    }

    const fallbackLocalById = userId ? dbService.findUserById(userId) : undefined;
    const normalizedEmail = normalizeEmailKey(userEmail || fallbackLocalById?.email || '');

    let user: {
      id: string;
      email: string;
      name?: string;
      role?: UserRole;
      passwordHash: string;
      tokenVersion: number;
      fromMongo: boolean;
    } | null = null;

    const mongoRequired = isDistributedMongoRequired();
    try {
      await connectToDatabase();
      if (mongoRequired && !isMongoConnected()) {
        return {
          success: false,
          statusCode: 503,
          error: 'The account database is temporarily unavailable. Please try again shortly.',
        };
      }
      if (isMongoConnected()) {
        let mongoUser: any = null;
        if (userId && this.isValidObjectId(userId)) {
          mongoUser = await UserModel.findById(userId).lean();
        }
        if (!mongoUser && normalizedEmail) {
          mongoUser = await UserModel.findOne({ email: normalizedEmail }).lean();
        }
        if (mongoUser) {
          user = {
            id: mongoUser._id.toString(),
            email: mongoUser.email,
            name: mongoUser.name || 'User',
            role: (mongoUser.role as UserRole) || 'user',
            passwordHash: mongoUser.passwordHash,
            tokenVersion: typeof mongoUser.tokenVersion === 'number' ? mongoUser.tokenVersion : 0,
            fromMongo: true,
          };
        }
      }
    } catch (err: any) {
      console.warn('[AuthService] MongoDB lookup during changePassword failed:', err?.message);
      if (mongoRequired) {
        return {
          success: false,
          statusCode: 503,
          error: 'The account database is temporarily unavailable. Please try again shortly.',
        };
      }
    }

    if (!user) {
      const local =
        fallbackLocalById ||
        (normalizedEmail ? dbService.findUserByEmail(normalizedEmail) : undefined);
      if (local) {
        user = {
          id: local.id,
          email: local.email,
          name: local.name || 'User',
          role: local.role || 'user',
          passwordHash: local.passwordHash,
          tokenVersion: typeof local.tokenVersion === 'number' ? local.tokenVersion : 0,
          fromMongo: false,
        };
      }
    }

    if (!user) {
      return { success: false, statusCode: 400, error: 'User account not found.' };
    }

    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash).catch(() => false);
    if (!isMatch) {
      try {
        await this.securityStore.finalizeFailedAttemptLockout(
          'change_password',
          [rateLimitActor],
          10,
          5 * 60 * 1000
        );
      } catch {
        // Already counted during acquireLockoutAttempt
      }
      return { success: false, statusCode: 400, error: 'Incorrect current password.' };
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    let nextTokenVersion = user.tokenVersion + 1;

    if (isMongoConnected()) {
      try {
        let updatedDoc: any = null;
        if (this.isValidObjectId(user.id)) {
          updatedDoc = await (UserModel as any)
            .findByIdAndUpdate(
              user.id,
              {
                $set: { passwordHash: newHash, updatedAt: new Date() },
                $inc: { tokenVersion: 1 },
              },
              { returnDocument: 'after' }
            )
            .lean();
        }
        if (!updatedDoc && user.email) {
          updatedDoc = await (UserModel as any)
            .findOneAndUpdate(
              { email: normalizeEmailKey(user.email) },
              {
                $set: { passwordHash: newHash, updatedAt: new Date() },
                $inc: { tokenVersion: 1 },
              },
              { returnDocument: 'after' }
            )
            .lean();
        }
        if (updatedDoc && typeof updatedDoc.tokenVersion === 'number') {
          nextTokenVersion = updatedDoc.tokenVersion;
        }
        if (user.fromMongo && !updatedDoc) {
          return {
            success: false,
            statusCode: 503,
            error: 'Failed to save new password to the database. Please try again.',
          };
        }
      } catch (err: any) {
        console.error('[AuthService] Error updating MongoDB password:', err?.message);
        if (user.fromMongo) {
          return {
            success: false,
            statusCode: 503,
            error: 'Failed to save new password to the database. Please try again.',
          };
        }
      }
    }

    // Synchronize local store with new password hash and incremented tokenVersion
    const localUser = dbService.findUserById(user.id) || dbService.findUserByEmail(user.email);
    if (localUser) {
      dbService.saveUserAuth({
        ...localUser,
        id: user.id,
        email: user.email,
        passwordHash: newHash,
        tokenVersion: nextTokenVersion,
      });
    } else {
      dbService.saveUserAuth({
        id: user.id,
        email: user.email,
        name: user.name || 'User',
        passwordHash: newHash,
        role: user.role || 'user',
        tokenVersion: nextTokenVersion,
        createdAt: new Date().toISOString(),
      });
    }

    // Immediately invalidate all prior JWTs across devices/instances
    this.invalidateUserSessions([userId, user.id].filter(Boolean), {
      minTokenVersion: nextTokenVersion,
    });

    try {
      await this.securityStore.resetRateLimit('change_password', [rateLimitActor]);
    } catch {
      // Non-blocking cleanup
    }

    try {
      dbService.logAudit(
        user.email,
        'USER_PASSWORD_CHANGE',
        `User updated account password (${user.email})`,
        undefined,
        {
          targetUserId: user.id,
          targetUserEmail: user.email,
          status: 'SUCCESS',
        }
      );
    } catch {
      // Non-blocking audit log
    }

    const sessionUser: AuthSessionUser = {
      userId: user.id,
      email: user.email,
      name: user.name || 'User',
      role: user.role || 'user',
      tv: nextTokenVersion,
    };
    const token = this.issueToken(sessionUser, '7d');

    return {
      success: true,
      token,
      user: {
        userId: sessionUser.userId,
        email: sessionUser.email,
        name: sessionUser.name,
        role: sessionUser.role,
      },
    };
  }

  /**
   * Update user profile information (such as display name)
   * Propagates DatabasePersistenceError (HTTP 503) when authoritative MongoDB fails.
   */
  public async updateProfile(
    userId: string,
    updates: { name?: string }
  ): Promise<{ success: boolean; error?: string; statusCode?: number; user?: AuthSessionUser; token?: string }> {
    const trimmedName = updates.name?.trim();
    if (!trimmedName) {
      return { success: false, statusCode: 400, error: 'Name cannot be empty.' };
    }
    if (trimmedName.length > 120) {
      return { success: false, statusCode: 400, error: 'Name must be 120 characters or fewer.' };
    }

    const useMongo = await ensureAuthoritativeMongoReady('AuthService.updateProfile');
    let userEmail = '';
    let userRole: UserRole = 'user';
    let authProvider: 'password' | 'google' = 'password';
    let tokenVersion = this.resolveCurrentTokenVersion(userId);

    if (useMongo) {
      if (!this.isValidObjectId(userId)) {
        return { success: false, statusCode: 404, error: 'User not found.' };
      }
      try {
        const updated = await (UserModel as any)
          .findByIdAndUpdate(
            userId,
            { name: trimmedName, updatedAt: new Date() },
            { returnDocument: 'after' }
          )
          .lean();
        if (!updated) {
          return { success: false, statusCode: 404, error: 'User not found.' };
        }
        userEmail = (updated as any).email;
        userRole = ((updated as any).role as UserRole) || 'user';
        authProvider = (updated as any).authProvider === 'google' ? 'google' : 'password';
        if (typeof (updated as any).tokenVersion === 'number') {
          tokenVersion = (updated as any).tokenVersion;
        }
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'AuthService.updateProfile');
      }
      const localMirror = dbService.findUserById(userId);
      if (localMirror) {
        dbService.updateUserName(userId, trimmedName);
      }
    } else {
      const localUser = dbService.findUserById(userId);
      if (!localUser) {
        return { success: false, statusCode: 404, error: 'User not found.' };
      }
      dbService.updateUserName(userId, trimmedName);
      userEmail = localUser.email;
      userRole = localUser.role || 'user';
      authProvider = localUser.authProvider === 'google' ? 'google' : 'password';
      if (typeof localUser.tokenVersion === 'number') {
        tokenVersion = Math.max(tokenVersion, localUser.tokenVersion);
      }
    }

    const updatedUser: AuthSessionUser = {
      userId,
      email: userEmail,
      name: trimmedName,
      role: userRole,
      authProvider,
      tv: tokenVersion,
    };

    const token = this.issueToken(updatedUser, '7d');

    return {
      success: true,
      user: {
        userId: updatedUser.userId,
        email: updatedUser.email,
        name: updatedUser.name,
        role: updatedUser.role,
        authProvider: updatedUser.authProvider,
      },
      token,
    };
  }

  /**
   * Deactivate user account and immediately invalidate all active sessions.
   * Propagates DatabasePersistenceError (HTTP 503) when authoritative MongoDB fails.
   */
  public async deactivateAccount(
    userId: string,
    rawTokens: string[] = []
  ): Promise<{ success: boolean; error?: string; statusCode?: number }> {
    const useMongo = await ensureAuthoritativeMongoReady('AuthService.deactivateAccount');
    let nextTokenVersion = this.resolveCurrentTokenVersion(userId) + 1;

    if (useMongo) {
      if (!this.isValidObjectId(userId)) {
        return { success: false, statusCode: 404, error: 'User account not found.' };
      }
      try {
        const updated = await (UserModel as any)
          .findOneAndUpdate(
            { _id: userId, suspensionSource: { $ne: 'admin' } },
            {
              $set: {
                isDeactivated: true,
                deactivatedAt: new Date(),
                suspensionSource: 'self',
                updatedAt: new Date(),
              },
              $inc: { tokenVersion: 1 },
            },
            { returnDocument: 'after' }
          )
          .lean();
        if (!updated) {
          return {
            success: false,
            statusCode: 403,
            error: 'Account could not be deactivated (missing or administrator-suspended).',
          };
        }
        if (typeof (updated as any).tokenVersion === 'number') {
          nextTokenVersion = (updated as any).tokenVersion;
        }
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'AuthService.deactivateAccount');
      }
    }

    const localUser = dbService.findUserById(userId);
    if (localUser) {
      dbService.deactivateUserById(userId);
      localUser.tokenVersion = nextTokenVersion;
      dbService.saveUserAuth(localUser);
    }

    this.invalidateUserSessions([userId], {
      isDeactivated: true,
      minTokenVersion: nextTokenVersion,
    });

    for (const token of rawTokens) {
      try {
        await this.revokeToken(token);
      } catch {
        // tokenVersion + isDeactivated already enforce invalidation
      }
    }

    return { success: true };
  }

  /**
   * Permanently delete user account, purge all personal data, and immediately invalidate sessions.
   * - Password-based accounts MUST supply a valid non-empty current password.
   * - Google-only accounts MUST supply a fresh verified Google ID token matching the account email.
   * - Propagates DatabasePersistenceError (HTTP 503) if authoritative MongoDB fails.
   */
  public async deleteAccount(
    userId: string,
    passwordConfirm?: string,
    rawTokens: string[] = [],
    googleCredential?: string
  ): Promise<{ success: boolean; error?: string; statusCode?: number }> {
    const useMongo = await ensureAuthoritativeMongoReady('AuthService.deleteAccount');
    let user: {
      id: string;
      email: string;
      passwordHash: string;
      authProvider: 'password' | 'google';
    } | null = null;

    if (useMongo) {
      try {
        if (this.isValidObjectId(userId)) {
          const mongoUser = await UserModel.findById(userId).lean();
          if (mongoUser) {
            user = {
              id: (mongoUser as any)._id.toString(),
              email: (mongoUser as any).email,
              passwordHash: (mongoUser as any).passwordHash,
              authProvider: (mongoUser as any).authProvider === 'google' ? 'google' : 'password',
            };
          }
        }
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'AuthService.deleteAccount.lookup');
      }
    } else {
      const local = dbService.findUserById(userId);
      if (local) {
        user = {
          id: local.id,
          email: local.email,
          passwordHash: local.passwordHash,
          authProvider: local.authProvider === 'google' ? 'google' : 'password',
        };
      }
    }

    if (!user) {
      return { success: false, statusCode: 404, error: 'User account not found.' };
    }

    // Strict re-authentication proof required before permanent account deletion
    if (user.authProvider === 'google') {
      if (typeof googleCredential !== 'string' || !googleCredential.trim()) {
        return {
          success: false,
          statusCode: 401,
          error: 'Fresh Google sign-in verification is required to delete this account.',
        };
      }
      const verified = await this.verifyGoogleIdToken(googleCredential.trim());
      if (!verified.ok) {
        const failure = verified as { ok: false; statusCode: number; error: string };
        return {
          success: false,
          statusCode: failure.statusCode,
          error: failure.error,
        };
      }
      if (normalizeEmailKey(verified.email) !== normalizeEmailKey(user.email)) {
        return {
          success: false,
          statusCode: 403,
          error: 'Google verification email does not match the signed-in account.',
        };
      }
    } else {
      if (typeof passwordConfirm !== 'string' || passwordConfirm.trim().length === 0) {
        return {
          success: false,
          statusCode: 400,
          error: 'Current password is required to delete your account.',
        };
      }
      if (!user.passwordHash) {
        return {
          success: false,
          statusCode: 401,
          error: 'Account password verification failed.',
        };
      }
      const isMatch = await bcrypt.compare(passwordConfirm, user.passwordHash);
      if (!isMatch) {
        return {
          success: false,
          statusCode: 401,
          error: 'Incorrect password confirmation.',
        };
      }
    }

    // Delete from authoritative MongoDB FIRST before modifying local mirror or returning success
    if (useMongo) {
      try {
        await Promise.all([
          this.isValidObjectId(userId) ? (UserModel as any).findByIdAndDelete(userId) : Promise.resolve(),
          TaskModel.deleteMany({ userId }),
          HabitModel.deleteMany({ userId }),
          HabitCompletionModel.deleteMany({ userId }),
          TaskCompletionModel.deleteMany({ userId }),
          FocusSessionModel.deleteMany({ userId }),
          UserCategoryModel.deleteMany({ userId }),
          SyllabusPlanModel.deleteMany({ $or: [{ userId }, { ownerUserId: userId }] }),
          MockTestModel.deleteMany({ userId }),
          RevisionScheduleModel.deleteMany({ userId }),
        ]);
      } catch (err: any) {
        throw classifyMongoPersistenceError(err, 'AuthService.deleteAccount.delete');
      }
    }

    // Revoke active session tokens after confirmed persistence removal
    for (const token of rawTokens) {
      try {
        await this.revokeToken(token);
      } catch {
        // Non-blocking; deletion + deletedUserIds also block replay
      }
    }

    // Delete from local db (prune by both userId and email)
    dbService.cascadePruneUserData([userId, user.email].filter(Boolean));

    this.invalidateUserSessions([userId, user.id].filter(Boolean), {
      isDeactivated: true,
      isDeleted: true,
      minTokenVersion: Number.MAX_SAFE_INTEGER,
    });

    return { success: true };
  }
}

export const authService = new AuthService();
