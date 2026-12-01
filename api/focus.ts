import type { Request } from 'express';
import { focusRouter } from '../server/routes/focusRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

function normalizeFocusRewriteUrl(req: Request): void {
  const rawUrl = req.url || '/';
  const [pathname, rawSearch = ''] = rawUrl.split('?');
  const params = new URLSearchParams(rawSearch);

  const id = params.get('id') || (typeof (req as any).query?.id === 'string' ? (req as any).query.id : '');

  if (id && (pathname === '/' || pathname === '/api/focus' || pathname === '/api/focus/')) {
    params.delete('id');
    const remainingQuery = params.toString();
    req.url = `/api/focus/${encodeURIComponent(id)}${remainingQuery ? `?${remainingQuery}` : ''}`;
  }
}

export default createVercelExpressHandler({
  basePath: '/api/focus',
  router: focusRouter,
  dbMode: 'whenAuthPresent',
  normalizeUrl: normalizeFocusRewriteUrl,
  notFoundMessage: 'Focus endpoint not found',
});
