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

  return {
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

// Attach error handlers to prevent unhandled 'error' events from crashing the process
mongoose.connection.on('error', (err) => {
  console.warn('[MongoDB] Connection event warning:', err?.message || err);
});

mongoose.connection.on('disconnected', () => {
  console.warn('[MongoDB] Disconnected from MongoDB Atlas');
});

export async function connectToDatabase(): Promise<typeof mongoose | null> {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;

  if (!uri || !uri.trim()) {
    // If MONGODB_URI is not provided, return null to allow graceful local dev fallback
    return null;
  }

  if (cachedConnection && mongoose.connection.readyState === 1) {
    return cachedConnection;
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = (async () => {
    try {
      const opts = resolveMongoConnectionOptions(process.env);
      cachedConnection = await mongoose.connect(uri.trim(), opts);
      console.log('[MongoDB] Connected successfully to MongoDB Atlas');

      // Drop legacy global unique index id_1 on collections if present, allowing multi-user compound indexes
      await sanitizeMongoIndexes();

      return cachedConnection;
    } catch (error: any) {
      console.error('[MongoDB] Connection error:', error?.message || error);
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
