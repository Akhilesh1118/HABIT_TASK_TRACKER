import type { Request } from 'express';
import { taskRouter } from '../server/routes/taskRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

function normalizeTasksRewriteUrl(req: Request): void {
  const rawUrl = req.url || '/';
  const [pathname, rawSearch = ''] = rawUrl.split('?');
  const params = new URLSearchParams(rawSearch);

  const id = params.get('id') || (typeof (req as any).query?.id === 'string' ? (req as any).query.id : '');
  const action =
    params.get('action') || (typeof (req as any).query?.action === 'string' ? (req as any).query.action : '');

  if (id && (pathname === '/' || pathname === '/api/tasks' || pathname === '/api/tasks/')) {
    params.delete('id');
    params.delete('action');
    const encodedId = encodeURIComponent(id);
    const suffix = action === 'complete' ? '/complete' : '';
    const remainingQuery = params.toString();
    req.url = `/api/tasks/${encodedId}${suffix}${remainingQuery ? `?${remainingQuery}` : ''}`;
  }
}

export default createVercelExpressHandler({
  basePath: '/api/tasks',
  router: taskRouter,
  dbMode: 'whenAuthPresent',
  normalizeUrl: normalizeTasksRewriteUrl,
  notFoundMessage: 'Task endpoint not found',
});
