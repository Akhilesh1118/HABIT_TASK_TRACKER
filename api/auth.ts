import type { Request } from 'express';
import { authRouter } from '../server/routes/authRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

function normalizeAuthRewriteUrl(req: Request): void {
  const rawUrl = req.url || '/';
  const [pathname, rawSearch = ''] = rawUrl.split('?');
  const params = new URLSearchParams(rawSearch);

  const action =
    params.get('action') ||
    (typeof (req as any).query?.action === 'string' ? (req as any).query.action : '');

  if (action && (pathname === '/' || pathname === '/api/auth' || pathname === '/api/auth/')) {
    params.delete('action');
    const cleanAction = action.replace(/^\/+/, '');
    const remainingQuery = params.toString();
    req.url = `/api/auth/${cleanAction}${remainingQuery ? `?${remainingQuery}` : ''}`;
  }
}

export default createVercelExpressHandler({
  basePath: '/api/auth',
  router: authRouter,
  dbMode: 'none',
  normalizeUrl: normalizeAuthRewriteUrl,
  notFoundMessage: 'Auth endpoint not found',
});
