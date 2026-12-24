import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { rateLimit } from 'express-rate-limit';
import { config, CURRENCIES } from './config.js';
import { errorHandler, HttpError } from './lib/http.js';
import { requireAppHeader, requireUser } from './middleware/auth.js';
import auth from './routes/auth.js';
import account from './routes/account.js';
import transactions from './routes/transactions.js';
import categories from './routes/categories.js';
import budgets from './routes/budgets.js';
import goals from './routes/goals.js';
import recurring from './routes/recurring.js';
import { calculators, dashboard, reports, simulator } from './routes/insight.js';
import { learn, notifications, search } from './routes/misc.js';

export const app = express();
if (config.production) app.set('trust proxy', 1);
app.use(helmet());
if (!config.test) app.use(morgan(config.production ? 'combined' : 'dev'));

const api = express.Router();
api.use(cors({ origin: config.clientOrigins, credentials: true }));
api.get('/health', (req, res) => res.json({ status: 'ok' }));
api.use(rateLimit({
  windowMs: 15 * 60000, limit: config.test ? 100000 : 1500, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { message: 'Too many requests. Please slow down.' },
}));
api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
api.use(requireAppHeader, cookieParser(), express.json({ limit: '50kb' }));
api.get('/currencies', (req, res) => res.json(CURRENCIES));
api.use('/auth', auth);
api.use(requireUser);
api.use('/account', account);
api.use('/transactions', transactions);
api.use('/categories', categories);
api.use('/budgets', budgets);
api.use('/goals', goals);
api.use('/recurring', recurring);
api.use('/dashboard', dashboard);
api.use('/calculators', calculators);
api.use('/simulator', simulator);
api.use('/reports', reports);
api.use('/notifications', notifications);
api.use('/articles', learn);
api.use('/search', search);
api.use(() => { throw new HttpError(404, 'That address does not exist.'); });
app.use('/api', api);

// After "npm run build" in client, this server also hosts the website.
const site = fileURLToPath(new URL('../../client/dist', import.meta.url));
if (existsSync(site)) {
  app.use(express.static(site));
  app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: site }));
}
app.use(errorHandler);
