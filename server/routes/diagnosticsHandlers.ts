import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { authorizeAdminRequestAsync } from '../middleware/authMiddleware.ts';
import { authService } from '../services/authService.ts';
import { dbService } from '../services/dbService.ts';
import {
  connectToDatabase,
  getLastMongoConnectionError,
  isMongoConnected,
  isStagingModeActive,
  resolveExpectedMongoDatabaseName,
  validateConnectedDatabaseIdentity,
} from '../services/mongoService.ts';
import { UserModel } from '../models/User.ts';
import { TaskModel, HabitModel, HabitCompletionModel } from '../models/HabitData.ts';

interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  sizeBytes?: number;
  children?: FileNode[];
}

function listDirectoryRecursive(dirPath: string, maxDepth = 3, currentDepth = 0): FileNode[] {
  if (currentDepth > maxDepth || !fs.existsSync(dirPath)) {
    return [];
  }

  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    const nodes: FileNode[] = [];

    for (const entry of entries) {
      if (
        entry.name === 'node_modules' ||
        entry.name === '.git' ||
        entry.name === '.next' ||
        entry.name === '.turbo' ||
        entry.name === '.cache'
      ) {
        continue;
      }

      const fullPath = path.join(dirPath, entry.name);
      const relativePath = path.relative(process.cwd(), fullPath) || entry.name;

      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          path: relativePath,
          type: 'directory',
          children: listDirectoryRecursive(fullPath, maxDepth, currentDepth + 1),
        });
      } else if (entry.isFile()) {
        try {
          const stats = fs.statSync(fullPath);
          nodes.push({
            name: entry.name,
            path: relativePath,
            type: 'file',
            sizeBytes: stats.size,
          });
        } catch {
          nodes.push({
            name: entry.name,
            path: relativePath,
            type: 'file',
          });
        }
      }
    }

    return nodes;
  } catch (err: any) {
    return [
      {
        name: `[Error reading directory: ${err?.message}]`,
        path: dirPath,
        type: 'file',
      },
    ];
  }
}

export async function handleRootDiagnostics(req: Request, res: Response) {
  if (!(await authorizeAdminRequestAsync(req, res))) return;

  const cwd = process.cwd();

  const criticalImportPaths = [
    'server/services/mongoService.ts',
    'server/services/authService.ts',
    'server/services/dbService.ts',
    'server/services/aiCoachService.ts',
    'server/models/HabitData.ts',
    'server/models/User.ts',
    'server/middleware/authMiddleware.ts',
    'src/types.ts',
    'shared/timeUtils.ts',
    'api/auth.ts',
    'api/sync.ts',
    'api/health.ts',
    'api/ai-coach.ts',
    'api/platform.ts',
    'api/admin.ts',
  ];

  const fileChecks: Record<string, { exists: boolean; fullPath: string; sizeBytes?: number }> = {};
  for (const relPath of criticalImportPaths) {
    const fullPath = path.resolve(cwd, relPath);
    const exists = fs.existsSync(fullPath);
    let sizeBytes: number | undefined;
    if (exists) {
      try {
        sizeBytes = fs.statSync(fullPath).size;
      } catch {
        // ignore
      }
    }
    fileChecks[relPath] = {
      exists,
      fullPath,
      sizeBytes,
    };
  }

  const importTests: Record<string, { status: 'ok' | 'error'; message?: string }> = {};

  try {
    const timeUtils = await import('../../shared/timeUtils.ts');
    importTests['../../shared/timeUtils.ts'] = {
      status: typeof timeUtils.getCurrentIST === 'function' ? 'ok' : 'error',
    };
  } catch (e: any) {
    importTests['../../shared/timeUtils.ts'] = { status: 'error', message: e?.message };
  }

  try {
    const dbServiceMod = await import('../services/dbService.ts');
    importTests['../services/dbService.ts'] = {
      status: dbServiceMod.dbService ? 'ok' : 'error',
    };
  } catch (e: any) {
    importTests['../services/dbService.ts'] = { status: 'error', message: e?.message };
  }

  try {
    const mongoMod = await import('../services/mongoService.ts');
    importTests['../services/mongoService.ts'] = {
      status: typeof mongoMod.connectToDatabase === 'function' ? 'ok' : 'error',
    };
  } catch (e: any) {
    importTests['../services/mongoService.ts'] = { status: 'error', message: e?.message };
  }

  const isProdOrVercel = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const sanitizedFileChecks: Record<string, { exists: boolean; fullPath?: string; sizeBytes?: number }> = {};
  for (const [k, v] of Object.entries(fileChecks)) {
    sanitizedFileChecks[k] = isProdOrVercel ? { exists: v.exists } : v;
  }

  return res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: {
      isVercel: Boolean(process.env.VERCEL),
      nodeMajorVersion: process.version.split('.')[0],
      ...(isProdOrVercel
        ? {}
        : {
            nodeVersion: process.version,
            platform: process.platform,
            arch: process.arch,
            cwd,
          }),
    },
    criticalImportChecks: sanitizedFileChecks,
    runtimeImportTests: importTests,
    ...(isProdOrVercel ? {} : { filesystemTree: listDirectoryRecursive(cwd, 3) }),
  });
}

export async function handleAuthDiagnostics(req: Request, res: Response) {
  if (!(await authorizeAdminRequestAsync(req, res))) return;

  const isVercel = Boolean(process.env.VERCEL);
  const authServiceLoaded = Boolean(authService && typeof authService.login === 'function');
  const userModelLoaded = Boolean(UserModel && typeof UserModel.findOne === 'function');
  const jwtSecretConfigured = Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length > 0);
  const supportedAuthOperations = [
    'POST /api/auth/register',
    'POST /api/auth/login',
    'POST /api/auth/google',
    'POST /api/auth/logout',
    'GET /api/auth/me',
    'POST /api/auth/change-password',
    'PUT /api/auth/profile',
    'DELETE /api/auth/account',
  ];

  return res.status(200).json({
    status: 'ok',
    isVercel,
    authServiceLoaded,
    userModelLoaded,
    jwtSecretConfigured,
    authRouteAvailable: true,
    supportedAuthOperations,
  });
}

export async function handleDbDiagnostics(req: Request, res: Response) {
  if (!(await authorizeAdminRequestAsync(req, res))) return;

  const isVercel = Boolean(process.env.VERCEL);
  const stagingMode = isStagingModeActive();
  const expectedDatabaseName = resolveExpectedMongoDatabaseName();
  const hasAnyUri = Boolean((process.env.MONGODB_URI || process.env.MONGO_URI || '').trim());
  const mongodbConfigured = Boolean(process.env.MONGODB_URI && process.env.MONGODB_URI.trim().length > 0);

  if (!hasAnyUri) {
    return res.status(503).json({
      status: 'error',
      isVercel,
      stagingMode,
      ...(expectedDatabaseName ? { expectedDatabaseName } : {}),
      mongodbConfigured: false,
      mongodbConnected: false,
      error: 'MONGODB_URI environment variable is not configured',
    });
  }

  try {
    const conn = await connectToDatabase();
    const connected = isMongoConnected() && Boolean(conn);
    if (connected && mongoose.connection.db) {
      const databaseName = mongoose.connection.db.databaseName || mongoose.connection.name || 'unknown';
      const identityCheck = validateConnectedDatabaseIdentity(databaseName);
      if (!identityCheck.ok) {
        return res.status(503).json({
          status: 'error',
          isVercel,
          stagingMode,
          ...(expectedDatabaseName ? { expectedDatabaseName } : {}),
          mongodbConfigured: mongodbConfigured || hasAnyUri,
          mongodbConnected: false,
          databaseName,
          error: identityCheck.reason || 'Database identity verification failed',
        });
      }
      return res.status(200).json({
        status: 'ok',
        isVercel,
        stagingMode,
        ...(expectedDatabaseName ? { expectedDatabaseName } : {}),
        mongodbConfigured: mongodbConfigured || hasAnyUri,
        mongodbConnected: true,
        databaseName,
      });
    }
    return res.status(503).json({
      status: 'error',
      isVercel,
      stagingMode,
      ...(expectedDatabaseName ? { expectedDatabaseName } : {}),
      mongodbConfigured: mongodbConfigured || hasAnyUri,
      mongodbConnected: false,
      error: getLastMongoConnectionError() || 'Failed to establish connection to MongoDB Atlas',
    });
  } catch (err: any) {
    const safeMsg = (err?.message || 'Connection error')
      .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[REDACTED_URI]')
      .replace(/:[^:@]+@/g, ':[REDACTED_PASSWORD]@');
    return res.status(503).json({
      status: 'error',
      isVercel,
      stagingMode,
      ...(expectedDatabaseName ? { expectedDatabaseName } : {}),
      mongodbConfigured: mongodbConfigured || hasAnyUri,
      mongodbConnected: false,
      error: safeMsg,
    });
  }
}

export async function handleSyncDiagnostics(req: Request, res: Response) {
  if (!(await authorizeAdminRequestAsync(req, res))) return;

  const isVercel = Boolean(process.env.VERCEL);
  const dbServiceLoaded = Boolean(dbService && typeof dbService.getTasks === 'function');
  const habitDataModelLoaded = Boolean(
    TaskModel &&
      typeof TaskModel.find === 'function' &&
      HabitModel &&
      typeof HabitModel.find === 'function' &&
      HabitCompletionModel &&
      typeof HabitCompletionModel.find === 'function'
  );
  const authMiddlewareLoaded = Boolean(typeof authorizeAdminRequestAsync === 'function');

  return res.status(200).json({
    status: 'ok',
    isVercel,
    syncRouteLoaded: true,
    dbServiceLoaded,
    habitDataModelLoaded,
    authMiddlewareLoaded,
    supportedSyncMethods: ['GET /api/sync', 'POST /api/sync'],
  });
}
