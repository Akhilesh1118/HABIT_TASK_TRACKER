import type { Request } from 'express';
import { habitRouter } from '../server/routes/habitRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

function normalizeHabitsRewriteUrl(req: Request): void {
  const rawUrl = req.url || '/';
  const [pathname, rawSearch = ''] = rawUrl.split('?');
  const params = new URLSearchParams(rawSearch);

  const id = params.get('id') || (typeof (req as any).query?.id === 'string' ? (req as any).query.id : '');
  const action =
    params.get('action') || (typeof (req as any).query?.action === 'string' ? (req as any).query.action : '');

  if (pathname === '/' || pathname === '/api/habits' || pathname === '/api/habits/') {
    if (action === 'completions') {
      params.delete('action');
      const remainingQuery = params.toString();
      req.url = `/api/habits/completions${remainingQuery ? `?${remainingQuery}` : ''}`;
      return;
    }

    if (id) {
      params.delete('id');
      params.delete('action');
      const encodedId = encodeURIComponent(id);
      const suffix = action === 'toggle' ? '/toggle' : '';
      const remainingQuery = params.toString();
      req.url = `/api/habits/${encodedId}${suffix}${remainingQuery ? `?${remainingQuery}` : ''}`;
    }
  }
}

export default createVercelExpressHandler({
  basePath: '/api/habits',
  router: habitRouter,
  dbMode: 'whenAuthPresent',
  normalizeUrl: normalizeHabitsRewriteUrl,
  notFoundMessage: 'Habit endpoint not found',
});
