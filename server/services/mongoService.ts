import mongoose, { type ConnectOptions } from 'mongoose';

// CRITICAL: fail fast, don't hang if MongoDB is offline or disconnected
mongoose.set('bufferCommands', false);

/**
 * Serverless-tuned MongoDB Atlas connection pool and timeout defaults.
 * Note: `AuthSecurityStore` connectTimeoutMs (6500ms) strictly exceeds
 * `serverSelectionTimeoutMS` (5000ms) so cold starts fail deterministically
 * without premature 503 timeouts.
 */
export const MONGO_CONNECTION_CONFIG = {
  defaultMaxPoolSize: 5,
  minMaxPoolSize: 1,
  maxAllowedPoolSize: 50,
  minPoolSize: 0,
  maxIdleTimeMS: 30_000,
  serverSelectionTimeoutMS: 5_000,
  connectTimeoutMS: 5_000,
  socketTimeoutMS: 15_000,
} as const;

export const STAGING_DATABASE_NAME = 'habit_tracker_staging';

export function isStagingModeActive(
  env: Record<string, string | undefined> = process.env
): boolean {
  const appEnv = env.APP_ENV?.trim().toLowerCase();
  const stagingFlag = env.STAGING_MODE?.trim().toLowerCase();
  return appEnv === 'staging' || stagingFlag === 'true' || stagingFlag === '1';
}

export function resolveExpectedMongoDatabaseName(
  env: Record<string, string | undefined> = process.env
): string | null {
  if (isStagingModeActive(env)) {
    return STAGING_DATABASE_NAME;
  }
  const explicitExpected = env.EXPECTED_MONGODB_DB?.trim();
  return explicitExpected ? explicitExpected : null;
}

export function validateExpectedDatabaseConfiguration(
  env: Record<string, string | undefined> = process.env
): { ok: boolean; expectedDatabaseName: string | null; reason?: string } {
  const stagingActive = isStagingModeActive(env);
  const explicitExpected = env.EXPECTED_MONGODB_DB?.trim() || null;

  if (stagingActive && explicitExpected && explicitExpected !== STAGING_DATABASE_NAME) {
    return {
      ok: false,
      expectedDatabaseName: STAGING_DATABASE_NAME,
      reason: `Staging database identity check aborted: EXPECTED_MONGODB_DB ("${explicitExpected}") conflicts with required staging database "${STAGING_DATABASE_NAME}".`,
    };
  }

  return {
    ok: true,
    expectedDatabaseName: stagingActive ? STAGING_DATABASE_NAME : explicitExpected,
  };
}

/**
 * Safely parses the target database name from a MongoDB connection URI
 * (supports both `mongodb+srv://` and multi-host `mongodb://h1,h2/...` URIs).
 * Returns `''` when the URI omits a database path (MongoDB defaults to `test`),
 * or `null` if the string is not a valid MongoDB URI.
 * Never logs or exposes the URI or credentials.
 */
export function extractDatabaseNameFromMongoUri(uri: string): string | null {
  const trimmed = uri.trim();
  const schemeMatch = /^mongodb(?:\+srv)?:\/\//i.exec(trimmed);
  if (!schemeMatch) {
    return null;
  }

  const afterScheme = trimmed.slice(schemeMatch[0].length);
  if (!afterScheme) {
    return null;
  }

  const queryOrHashIndex = afterScheme.search(/[?#]/);
  const beforeQuery =
    queryOrHashIndex === -1 ? afterScheme : afterScheme.slice(0, queryOrHashIndex);

  const lastAtIndex = beforeQuery.lastIndexOf('@');
  const hostStartIndex = lastAtIndex === -1 ? 0 : lastAtIndex + 1;
  const firstSlashIndex = beforeQuery.indexOf('/', hostStartIndex);

  if (firstSlashIndex === -1) {
    return '';
  }

  const rawPath = beforeQuery.slice(firstSlashIndex + 1).trim();
  if (!rawPath) {
    return '';
  }

  const dbSegment = rawPath.split('/')[0].trim();
  if (!dbSegment) {
    return '';
  }

  try {
    return decodeURIComponent(dbSegment);
  } catch {
    return dbSegment;
  }
}

export interface DatabaseIdentityCheckResult {
  ok: boolean;
  expectedDatabaseName: string | null;
  actualDatabaseName: string | null;
  reason?: string;
}

export function validateMongoUriDatabaseIdentity(
  uri: string,
  env: Record<string, string | undefined> = process.env
): DatabaseIdentityCheckResult {
  const configCheck = validateExpectedDatabaseConfiguration(env);
  const parsedDb = extractDatabaseNameFromMongoUri(uri);

  if (!configCheck.ok) {
    return {
      ok: false,
      expectedDatabaseName: configCheck.expectedDatabaseName,
      actualDatabaseName: parsedDb,
      reason: configCheck.reason,
    };
  }

  const expected = configCheck.expectedDatabaseName;

  if (!expected) {
    return {
      ok: true,
      expectedDatabaseName: null,
      actualDatabaseName: parsedDb,
    };
  }

  if (parsedDb === null) {
    return {
      ok: false,
      expectedDatabaseName: expected,
      actualDatabaseName: null,
      reason: `Staging database identity check aborted: unable to parse database name from configured MongoDB URI (expected "${expected}").`,
    };
  }

  if (parsedDb !== expected) {
    const reportedActual = parsedDb || '(default/test)';
    return {
      ok: false,
      expectedDatabaseName: expected,
      actualDatabaseName: reportedActual,
      reason: `Staging database identity check aborted: configured URI targets "${reportedActual}" instead of required "${expected}".`,
    };
  }

  return {
    ok: true,
    expectedDatabaseName: expected,
    actualDatabaseName: parsedDb,
  };
}

export function validateConnectedDatabaseIdentity(
  actualDbName: string | undefined | null,
  env: Record<string, string | undefined> = process.env
): DatabaseIdentityCheckResult {
  const configCheck = validateExpectedDatabaseConfiguration(env);
  const cleanActual = (actualDbName || '').trim() || null;

  if (!configCheck.ok) {
    return {
      ok: false,
      expectedDatabaseName: configCheck.expectedDatabaseName,
      actualDatabaseName: cleanActual,
      reason: configCheck.reason,
    };
  }

  const expected = configCheck.expectedDatabaseName;

  if (!expected) {
    return {
      ok: true,
      expectedDatabaseName: null,
      actualDatabaseName: cleanActual,
    };
  }

  if (!cleanActual || cleanActual !== expected) {
    return {
      ok: false,
      expectedDatabaseName: expected,
      actualDatabaseName: cleanActual || '(unknown)',
      reason: `Staging database identity check aborted: connected database "${cleanActual || 'unknown'}" does not match required "${expected}".`,
    };
  }

  return {
    ok: true,
    expectedDatabaseName: expected,
    actualDatabaseName: cleanActual,
  };
}

function redactMongoConnectionError(err: unknown): string {
  const raw =
    err && typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string'
      ? (err as any).message
      : String(err || 'Connection error');
  return raw
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[REDACTED_URI]')
    .replace(/:[^:@\s]+@/g, ':[REDACTED_PASSWORD]@');
}

export function resolveMongoConnectionOptions(
  env: Record<string, string | undefined> = process.env
): ConnectOptions {
  const rawPool = env.MONGODB_MAX_POOL_SIZE?.trim();
  let maxPoolSize: number = MONGO_CONNECTION_CONFIG.defaultMaxPoolSize;
  if (rawPool) {
    const parsed = Number.parseInt(rawPool, 10);
    if (
      Number.isFinite(parsed) &&
      parsed >= MONGO_CONNECTION_CONFIG.minMaxPoolSize &&
      parsed <= MONGO_CONNECTION_CONFIG.maxAllowedPoolSize
    ) {
      maxPoolSize = parsed;
    }
  }

  const isProdOrServerless = env.NODE_ENV === 'production' || env.VERCEL === '1';
  const isStaging = isStagingModeActive(env);
  // Prevent Mongoose cold-start auto-indexing from causing IndexOptionsConflict or unexpectedly mutating production/staging collections.
  // Indexes in staging/production must be migrated explicitly via the runbook; opt-in only for local non-prod/non-staging dev via MONGODB_AUTO_INDEX=true.
  const autoIndex = isProdOrServerless || isStaging ? false : env.MONGODB_AUTO_INDEX === 'true';

  return {
    autoIndex,
    bufferCommands: false,
    maxPoolSize,
    minPoolSize: MONGO_CONNECTION_CONFIG.minPoolSize,
    maxIdleTimeMS: MONGO_CONNECTION_CONFIG.maxIdleTimeMS,
    serverSelectionTimeoutMS: MONGO_CONNECTION_CONFIG.serverSelectionTimeoutMS,
    connectTimeoutMS: MONGO_CONNECTION_CONFIG.connectTimeoutMS,
    socketTimeoutMS: MONGO_CONNECTION_CONFIG.socketTimeoutMS,
  };
}

/**
 * Global cached MongoDB connection for serverless / container environments
 */
let cachedConnection: typeof mongoose | null = null;
let connectionPromise: Promise<typeof mongoose | null> | null = null;
let lastMongoConnectionError: string | null = null;

export function getLastMongoConnectionError(): string | null {
  return lastMongoConnectionError;
}

export function clearLastMongoConnectionError(): void {
  lastMongoConnectionError = null;
}

// Attach error handlers to prevent unhandled 'error' events from crashing the process
mongoose.connection.on('error', (err) => {
  console.warn('[MongoDB] Connection event warning:', redactMongoConnectionError(err));
});

mongoose.connection.on('disconnected', () => {
  cachedConnection = null;
  console.warn('[MongoDB] Disconnected from MongoDB Atlas');
});

export async function connectToDatabase(): Promise<typeof mongoose | null> {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  const expectedDb = resolveExpectedMongoDatabaseName(process.env);

  if (!uri || !uri.trim()) {
    if (expectedDb) {
      lastMongoConnectionError = `Staging database identity check aborted: MONGODB_URI is not configured (expected "${expectedDb}").`;
      console.error('[MongoDB]', lastMongoConnectionError);
    }
    // If MONGODB_URI is not provided outside staging/prod/Vercel, return null to allow local dev fallback
    return null;
  }

  const trimmedUri = uri.trim();
  const preflight = validateMongoUriDatabaseIdentity(trimmedUri, process.env);
  if (!preflight.ok) {
    lastMongoConnectionError = preflight.reason || 'Database identity verification failed.';
    console.error('[MongoDB]', lastMongoConnectionError);
    if (cachedConnection || mongoose.connection.readyState === 1) {
      await mongoose.disconnect().catch(() => {});
      cachedConnection = null;
    }
    return null;
  }

  if (cachedConnection && mongoose.connection.readyState === 1) {
    const currentDbName = mongoose.connection.db?.databaseName || mongoose.connection.name || '';
    const connectedCheck = validateConnectedDatabaseIdentity(currentDbName, process.env);
    if (!connectedCheck.ok) {
      lastMongoConnectionError = connectedCheck.reason || 'Connected database identity mismatch.';
      console.error('[MongoDB]', lastMongoConnectionError);
      await mongoose.disconnect().catch(() => {});
      cachedConnection = null;
      return null;
    }
    lastMongoConnectionError = null;
    return cachedConnection;
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = (async () => {
    try {
      const opts = resolveMongoConnectionOptions(process.env);
      const conn = await mongoose.connect(trimmedUri, opts);

      const connectedDbName = mongoose.connection.db?.databaseName || mongoose.connection.name || '';
      const postflight = validateConnectedDatabaseIdentity(connectedDbName, process.env);
      if (!postflight.ok) {
        lastMongoConnectionError = postflight.reason || 'Connected database identity mismatch.';
        console.error('[MongoDB]', lastMongoConnectionError);
        await mongoose.disconnect().catch(() => {});
        cachedConnection = null;
        return null;
      }

      cachedConnection = conn;
      lastMongoConnectionError = null;
      console.log(
        `[MongoDB] Connected successfully to MongoDB Atlas (database: ${connectedDbName || 'uri-default'})`
      );

      // Never automatically drop or create indexes on production, staging, or serverless cold starts
      const isProdOrServerless = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
      if (!isProdOrServerless && !isStagingModeActive(process.env) && process.env.MONGODB_AUTO_INDEX === 'true') {
        await sanitizeMongoIndexes();
      }

      return cachedConnection;
    } catch (error: any) {
      const safeMessage = redactMongoConnectionError(error);
      lastMongoConnectionError = safeMessage;
      console.error('[MongoDB] Connection error:', safeMessage);
      return null;
    } finally {
      connectionPromise = null;
    }
  })();

  return connectionPromise;
}

export async function sanitizeMongoIndexes(): Promise<void> {
  if (!mongoose.connection || mongoose.connection.readyState !== 1) return;
  const collectionsToClean = ['focussessions', 'tasks', 'habits'];
  for (const colName of collectionsToClean) {
    try {
      const col = mongoose.connection.collection(colName);
      const indexes = await col.indexes();
      const legacyUniqueId = indexes.find((idx) => idx.name === 'id_1' && idx.unique);
      if (legacyUniqueId) {
        await col.dropIndex('id_1');
        console.log(`[MongoDB] Successfully dropped legacy unique index id_1 on ${colName}`);
      }
    } catch {
      // Ignore if collection doesn't exist yet or index already dropped
    }
  }
}

export function isMongoConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
