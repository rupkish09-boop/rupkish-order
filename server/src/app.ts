import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import authRouter from './routes/auth.js';
import { requireAuth } from './middleware/auth.js';
import productsRouter from './routes/products.js';
import companiesRouter from './routes/companies.js';
import purchasesRouter from './routes/purchases.js';
import ordersRouter from './routes/orders.js';
import returnsRouter from './routes/returns.js';
import inventoryRouter from './routes/inventory.js';
import exchangesRouter from './routes/exchanges.js';
import dashboardRouter from './routes/dashboard.js';
import reportsRouter from './routes/reports.js';
import settingsRouter from './routes/settings.js';
import { errorHandler } from './utils/errors.js';

export function createApp() {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));
  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'order-management-api', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);

  app.use('/api/products', requireAuth, productsRouter);
  app.use('/api/companies', requireAuth, companiesRouter);
  app.use('/api/purchases', requireAuth, purchasesRouter);
  app.use('/api/orders', requireAuth, ordersRouter);
  app.use('/api/returns', requireAuth, returnsRouter);
  app.use('/api/inventory', requireAuth, inventoryRouter);
  app.use('/api/exchanges', requireAuth, exchangesRouter);
  app.use('/api/dashboard', requireAuth, dashboardRouter);
  app.use('/api/reports', requireAuth, reportsRouter);
  app.use('/api/settings', requireAuth, settingsRouter);

  app.use(errorHandler);
  return app;
}
