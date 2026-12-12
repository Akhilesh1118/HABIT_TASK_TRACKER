import express, { type Request } from 'express';
import {
  publicAnnouncementsRouter,
  publicSystemRouter,
  suggestionsRouter,
} from '../server/routes/publicPlatformRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

const platformRouter = express.Router();
platformRouter.use('/announcements', publicAnnouncementsRouter);
platformRouter.use('/system', publicSystemRouter);
platformRouter.use('/suggestions', suggestionsRouter);

function normalizePlatformUrl(req: Request): void {
  const rawUrl = req.url || '/';
  const [pathname, rawSearch = ''] = rawUrl.split('?');
  const params = new URLSearchParams(rawSearch);

  const resource =
    params.get('__resource') ||
    (typeof (req as any).query?.__resource === 'string' ? (req as any).query.__resource : '');
  const rewrittenPath =
    params.get('__path') ||
    (typeof (req as any).query?.__path === 'string' ? (req as any).query.__path : '');

  if (resource) {
    params.delete('__resource');
    params.delete('__path');
    const cleanResource = resource.replace(/^\/+|\/+$/g, '').toLowerCase();
    const cleanSubPath = rewrittenPath.replace(/^\/+/, '');
    const remainingQuery = params.toString();
    const qs = remainingQuery ? `?${remainingQuery}` : '';

    if (cleanResource === 'announcements') {
      req.url = `/api/platform/announcements/${cleanSubPath || 'active'}${qs}`;
      return;
    }
    if (cleanResource === 'system') {
      req.url = `/api/platform/system/${cleanSubPath || 'public-flow'}${qs}`;
      return;
    }
    if (cleanResource === 'suggestions') {
      req.url = cleanSubPath
        ? `/api/platform/suggestions/${cleanSubPath}${qs}`
        : `/api/platform/suggestions${qs}`;
      return;
    }
  }

  // Direct path compatibility (/api/announcements/*, /api/system/*, /api/suggestions*)
  // Also honor ?__path=... if present without __resource
  if (rewrittenPath) {
    params.delete('__path');
  }
  const cleanSubPath = rewrittenPath ? rewrittenPath.replace(/^\/+/, '') : '';
  const remainingQuery = params.toString();
  const qs = remainingQuery ? `?${remainingQuery}` : '';

  if (pathname === '/api/announcements' || pathname === '/api/announcements/') {
    req.url = `/api/platform/announcements/${cleanSubPath || 'active'}${qs}`;
  } else if (pathname.startsWith('/api/announcements/')) {
    req.url = `/api/platform${pathname.slice('/api'.length)}${qs}`;
  } else if (pathname === '/api/system' || pathname === '/api/system/') {
    req.url = `/api/platform/system/${cleanSubPath || 'public-flow'}${qs}`;
  } else if (pathname.startsWith('/api/system/')) {
    req.url = `/api/platform${pathname.slice('/api'.length)}${qs}`;
  } else if (pathname === '/api/suggestions' || pathname === '/api/suggestions/') {
    req.url = cleanSubPath
      ? `/api/platform/suggestions/${cleanSubPath}${qs}`
      : `/api/platform/suggestions${qs}`;
  } else if (pathname.startsWith('/api/suggestions/')) {
    req.url = `/api/platform${pathname.slice('/api'.length)}${qs}`;
  }
}

export default createVercelExpressHandler({
  basePath: '/api/platform',
  router: platformRouter,
  jsonLimit: '64kb',
  dbMode: 'always',
  normalizeUrl: normalizePlatformUrl,
  notFoundMessage: 'Platform API endpoint not found',
});
