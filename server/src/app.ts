import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import type { DB } from './db.js';
import { authMiddleware } from './auth.js';
import { HttpError } from './errors.js';
import { meRoutes, publicAuthRoutes } from './routes/auth.js';
import { householdRoutes, inviteRoutes } from './routes/household.js';
import { accountRoutes } from './routes/accounts.js';
import { transactionRoutes } from './routes/transactions.js';
import { importRoutes, ingestRoutes } from './routes/imports.js';
import { bucketRoutes } from './routes/buckets.js';
import { insightRoutes } from './routes/insights.js';
import { budgetRoutes } from './routes/budgets.js';

export function createApp(db: DB) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', publicAuthRoutes(db));

  const authed = express.Router();
  authed.use(authMiddleware(db));
  authed.use('/me', meRoutes(db));
  authed.use('/household', householdRoutes(db));
  authed.use('/invites', inviteRoutes(db));
  authed.use('/accounts', accountRoutes(db));
  authed.use('/transactions', transactionRoutes(db));
  authed.use('/imports', importRoutes(db));
  authed.use('/ingest', ingestRoutes(db));
  authed.use('/buckets', bucketRoutes(db));
  authed.use('/insights', insightRoutes(db));
  authed.use('/budgets', budgetRoutes(db));
  app.use('/api', authed);

  app.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'File is too large' });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });
  return app;
}
