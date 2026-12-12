import { syncRouter } from '../server/routes/syncRoutes.ts';
import { createVercelExpressHandler } from '../server/utils/vercelExpressHandler.ts';

export default createVercelExpressHandler({
  basePath: '/api/sync',
  router: syncRouter,
  dbMode: 'whenAuthPresent',
  notFoundMessage: 'Sync endpoint not found',
});
