import type { Request } from 'express';
import { adminRouter } from '../server/routes/adminRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

function normalizeAdminUrl(req: Request): void {
  const rawUrl = req.url || '/';
  const [pathname, rawSearch = ''] = rawUrl.split('?');
  const params = new URLSearchParams(rawSearch);
  const rewrittenPath = params.get('__path');

  if (rewrittenPath) {
    params.delete('__path');
    const cleanSubPath = rewrittenPath.replace(/^\/+/, '');
    const remainingQuery = params.toString();
    req.url = `/api/admin/${cleanSubPath}${remainingQuery ? `?${remainingQuery}` : ''}`;
    return;
  }

  if (pathname === '/api/admin' || pathname === '/api/admin/') {
    req.url = `/api/admin${rawSearch ? `?${rawSearch}` : ''}`;
  }
}

export default createVercelExpressHandler({
  basePath: '/api/admin',
  router: adminRouter,
  dbMode: 'whenAuthPresent',
  normalizeUrl: normalizeAdminUrl,
  notFoundMessage: 'Admin API endpoint not found',
});
