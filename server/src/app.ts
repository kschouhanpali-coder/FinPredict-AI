import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { loadConfig, type AppConfig } from './config.js';
import { createDatabase, ensureDefaultSettings, type DB } from './db/database.js';
import { createLlmClient, type LlmClient } from './llm/client.js';
import { logger } from './logger.js';
import { TransactionCategorizer } from './ml/categorizer.js';
import { createApiRouter } from './routes/api.js';

export interface AppInstance {
  app: express.Express;
  db: DB;
  config: AppConfig;
  llmClient: LlmClient;
  categorizer: TransactionCategorizer;
}

export function createApp(overrides?: {
  db?: DB;
  config?: AppConfig;
  llmClient?: LlmClient;
}): AppInstance {
  const config = overrides?.config ?? loadConfig();
  const db = overrides?.db ?? createDatabase(config.dbPath);
  ensureDefaultSettings(db, config.defaultCurrency);

  const llmClient = overrides?.llmClient ?? createLlmClient(config);
  const categorizer = new TransactionCategorizer();
  categorizer.loadOverridesFromDb(db);

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Allow cross-origin requests when the React frontend is hosted separately (e.g. Netlify)
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      (allowedOrigins.length === 0 ||
        allowedOrigins.includes('*') ||
        allowedOrigins.includes(origin))
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', createApiRouter({ db, config, llmClient, categorizer }));

  // Serve built client static assets in production if present
  const clientDist = path.resolve(import.meta.dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: `File exceeds ${config.maxUploadMb} MB size limit.` });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    logger.error({ err }, 'Unhandled API error');
    const status = message.includes('Unsupported') || message.includes('Could not detect') || message.includes('empty')
      ? 400
      : 500;
    res.status(status).json({ error: message });
  });

  return { app, db, config, llmClient, categorizer };
}
