import type { Response } from 'express';
import {
  connectToDatabase,
  getLastMongoConnectionError,
  isMongoConnected,
  isStagingModeActive,
} from '../services/mongoService.ts';

export type MongoPersistenceErrorCode =
  | 'DATABASE_UNAVAILABLE'
  | 'DATABASE_WRITE_FAILED'
  | 'DATABASE_TIMEOUT';

export interface StructuredPersistenceErrorBody {
  success: false;
  code: MongoPersistenceErrorCode;
  retryable: true;
  error: string;
}

export class DatabasePersistenceError extends Error {
  public readonly statusCode = 503;
  public readonly code: MongoPersistenceErrorCode;
  public readonly retryable = true as const;

  constructor(code: MongoPersistenceErrorCode, message: string) {
    super(message);
    this.name = 'DatabasePersistenceError';
    this.code = code;
  }

  public toResponseBody(): StructuredPersistenceErrorBody {
    return {
      success: false,
      code: this.code,
      retryable: true,
      error: this.message,
    };
  }
}

/**
 * Returns true when a MongoDB connection URI is configured via environment variables.
 */
export function isMongoConfigured(): boolean {
  return Boolean((process.env.MONGODB_URI || process.env.MONGO_URI || '').trim());
}

/**
 * Returns true when MongoDB is the authoritative persistence layer and ephemeral
 * in-memory/JSON `dbService` fallback MUST NEVER be used to fake successful writes.
 *
 * Ephemeral `dbService` fallback is explicitly restricted to local non-Vercel,
 * non-staging development/testing environments where no `MONGODB_URI` / `MONGO_URI` is configured.
 */
export function isMongoAuthoritative(): boolean {
  return isMongoConfigured() || Boolean(process.env.VERCEL) || isStagingModeActive();
}

/**
 * Strips any MongoDB connection strings or embedded credentials from log messages.
 */
export function sanitizeMongoErrorMessage(err: unknown): string {
  const raw =
    err && typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string'
      ? (err as any).message
      : String(err || 'Unknown database error');
  return raw
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[REDACTED_URI]')
    .replace(/:[^:@\s]+@/g, ':[REDACTED_PASSWORD]@');
}

/**
 * Ensures MongoDB is connected before executing authoritative persistence operations.
 * - Returns `true` when MongoDB is connected and must be used for the operation.
 * - Returns `false` ONLY in explicit non-Vercel local development when MongoDB is not configured.
 * - Throws `DatabasePersistenceError` (HTTP 503) when MongoDB is authoritative but unreachable.
 */
export async function ensureAuthoritativeMongoReady(contextLabel: string): Promise<boolean> {
  if (isMongoConnected()) {
    return true;
  }

  if (!isMongoAuthoritative()) {
    return false;
  }

  if (isMongoConfigured()) {
    try {
      await connectToDatabase();
    } catch (err) {
      throw classifyMongoPersistenceError(err, contextLabel);
    }
    if (isMongoConnected()) {
      return true;
    }
  }

  const lastConnErr = getLastMongoConnectionError();
  console.warn(
    `[MongoPersistence][${contextLabel}] Authoritative MongoDB is unavailable; refusing ephemeral fallback.${
      lastConnErr ? ` Reason: ${lastConnErr}` : ''
    }`
  );
  throw new DatabasePersistenceError(
    'DATABASE_UNAVAILABLE',
    'Database connection is temporarily unavailable. Your changes are kept locally and will retry automatically.'
  );
}

/**
 * Classifies a MongoDB/Mongoose error into a retryable HTTP 503 DatabasePersistenceError
 * without leaking credentials or internal stack details to the client.
 */
export function classifyMongoPersistenceError(
  err: unknown,
  contextLabel: string
): DatabasePersistenceError {
  if (err instanceof DatabasePersistenceError) {
    return err;
  }

  const name = err && typeof err === 'object' && 'name' in err ? String((err as any).name) : '';
  const code = err && typeof err === 'object' && 'code' in err ? String((err as any).code) : '';
  const safeMsg = sanitizeMongoErrorMessage(err);
  console.warn(`[MongoPersistence][${contextLabel}] Operation failed (${name || code || 'Error'}): ${safeMsg}`);

  const isTimeout =
    name === 'MongoNetworkTimeoutError' ||
    name === 'MongoServerSelectionError' ||
    code === 'ETIMEDOUT' ||
    code === '50' ||
    /timed?\s*out|timeout|maxTimeMS/i.test(safeMsg);

  if (isTimeout) {
    return new DatabasePersistenceError(
      'DATABASE_TIMEOUT',
      'Database request timed out. Your changes are kept locally and will retry automatically.'
    );
  }

  const isUnavailable =
    name === 'MongoNotConnectedError' ||
    name === 'MongoNetworkError' ||
    name === 'MongooseServerSelectionError' ||
    /not connected|disconnected|topology was destroyed|connection.*closed|ECONNREFUSED|ECONNRESET|client must be connected/i.test(
      safeMsg
    );

  if (isUnavailable) {
    return new DatabasePersistenceError(
      'DATABASE_UNAVAILABLE',
      'Database connection was interrupted. Your changes are kept locally and will retry automatically.'
    );
  }

  return new DatabasePersistenceError(
    'DATABASE_WRITE_FAILED',
    'Failed to persist changes to the database. Your changes are kept locally and will retry automatically.'
  );
}

/**
 * Sends a consistent structured HTTP 503 response for MongoDB persistence failures.
 */
export function sendMongoPersistenceError(
  res: Response,
  err: DatabasePersistenceError
): Response {
  return res.status(err.statusCode).json(err.toResponseBody());
}
