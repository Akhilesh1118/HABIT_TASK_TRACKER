import type { Request } from 'express';
import { syllabusRouter } from '../server/routes/syllabusRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

function normalizeSyllabusUrl(req: Request): void {
  const rawUrl = req.url || '/';
  const [pathname, rawSearch = ''] = rawUrl.split('?');
  const params = new URLSearchParams(rawSearch);
  const rewrittenPath = params.get('__path');

  if (rewrittenPath) {
    params.delete('__path');
    const cleanSubPath = rewrittenPath.replace(/^\/+/, '');
    const remainingQuery = params.toString();
    req.url = `/api/syllabus/${cleanSubPath}${remainingQuery ? `?${remainingQuery}` : ''}`;
    return;
  }

  if (pathname === '/api/syllabus' || pathname === '/api/syllabus/') {
    req.url = `/api/syllabus${rawSearch ? `?${rawSearch}` : ''}`;
  }
}

export default createVercelExpressHandler({
  basePath: '/api/syllabus',
  router: syllabusRouter,
  dbMode: 'whenAuthPresent',
  normalizeUrl: normalizeSyllabusUrl,
  notFoundMessage: 'Syllabus API endpoint not found',
});
