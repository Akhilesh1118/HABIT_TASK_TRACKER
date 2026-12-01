import type { Request, Response } from 'express';
import { authorizeAdminRequestAsync } from '../server/middleware/authMiddleware.ts';
import {
  handleAuthDiagnostics,
  handleDbDiagnostics,
  handleRootDiagnostics,
  handleSyncDiagnostics,
} from '../server/routes/diagnosticsHandlers.ts';

function resolveDiagnosticKind(req: Request): string {
  const rawUrl = req.url || '';
  const [pathname, rawSearch = ''] = rawUrl.split('?');
  const params = new URLSearchParams(rawSearch);
  const fromQuery =
    params.get('__kind') ||
    (typeof (req as any).query?.__kind === 'string' ? (req as any).query.__kind : '');
  if (fromQuery) {
    return fromQuery.replace(/^\/+|\/+$/g, '').toLowerCase();
  }

  const normalizedPath = pathname.replace(/\/+$/, '');
  if (normalizedPath.startsWith('/api/diagnostics/')) {
    return normalizedPath.slice('/api/diagnostics/'.length).toLowerCase();
  }
  return '';
}

export default async function handler(req: Request, res: Response) {
  const kind = resolveDiagnosticKind(req);
  if (kind === '' || kind === 'index') {
    return handleRootDiagnostics(req, res);
  }
  if (kind === 'auth') {
    return handleAuthDiagnostics(req, res);
  }
  if (kind === 'db') {
    return handleDbDiagnostics(req, res);
  }
  if (kind === 'sync') {
    return handleSyncDiagnostics(req, res);
  }

  if (!(await authorizeAdminRequestAsync(req, res))) return;
  return res.status(404).json({
    status: 'error',
    error: 'Diagnostic endpoint not found.',
  });
}
