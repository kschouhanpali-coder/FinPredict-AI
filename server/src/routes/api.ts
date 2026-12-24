import express, { type Request, type Response } from 'express';
import multer from 'multer';
import {
  AnomalyActionSchema,
  CATEGORIES,
  ColumnMappingSchema,
  CreateGoalSchema,
  GenerateInsightSchema,
  TransactionQuerySchema,
  UpdateGoalSchema,
  UpdateSettingsSchema,
  UpdateTransactionCategorySchema,
  UpsertBudgetSchema,
  type ColumnMapping,
} from '@spendwise/shared';
import type { AppConfig } from '../config.js';
import type { DB } from '../db/database.js';
import type { LlmClient } from '../llm/client.js';
import { TransactionCategorizer } from '../ml/categorizer.js';
import { detectRecurringMerchants, forecastSpending } from '../ml/forecaster.js';
import {
  createGoal,
  deleteBudget,
  deleteGoal,
  getBudgetStatuses,
  listGoals,
  updateGoal,
  upsertBudget,
} from '../services/budgetGoalService.js';
import { getDashboardSummary, resolveLatestMonth } from '../services/dashboardService.js';
import { inferColumnMapping, readSpreadsheetRows } from '../services/importParser.js';
import { generateAndStoreInsight, getLatestInsight } from '../services/insightsEngine.js';
import {
  getSetting,
  importTransactionsFromBuffer,
  queryTransactions,
  setAnomalyDismissed,
  setSetting,
  updateTransactionCategory,
} from '../services/transactionService.js';

function asyncHandler(fn: (req: Request, res: Response) => Promise<void> | void) {
  return (req: Request, res: Response, next: express.NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

export function createApiRouter(deps: {
  db: DB;
  config: AppConfig;
  llmClient: LlmClient;
  categorizer: TransactionCategorizer;
}): express.Router {
  const { db, config, llmClient, categorizer } = deps;
  const router = express.Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadMb * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ext = file.originalname.toLowerCase().split('.').pop() || '';
      if (ext === 'csv' || ext === 'xlsx' || ext === 'xls') {
        cb(null, true);
      } else {
        cb(new Error('Unsupported file format. Only .csv and .xlsx files are allowed.'));
      }
    },
  });

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/import/sample', (_req, res) => {
    const sampleCsv = [
      'Date,Description,Amount,Account',
      '2026-12-01,ACME CORP PAYROLL DIRECT DEP,2650.00,Checking 4821',
      '2026-12-02,OAKWOOD APARTMENTS RENT ACH,-1650.00,Checking 4821',
      '2026-12-04,INTERNAL TRANSFER TO SAVINGS,-400.00,Checking 4821',
      '2026-12-05,NETFLIX.COM STREAMING,-15.99,Credit Card 9914',
      '2026-12-08,COMCAST XFINITY INTERNET,-69.99,Checking 4821',
      '2026-12-10,TRADER JOES #205,-72.45,Checking 4821',
      '2026-12-12,CHIPOTLE MEXICAN GRILL,-18.50,Credit Card 9914',
      '2026-12-14,STARBUCKS COFFEE #1104,-8.75,Credit Card 9914',
      '2026-12-14,STARBUCKS COFFEE #1104,-8.75,Credit Card 9914',
      '2026-12-16,UBER *TRIP DOWNTOWN,-26.40,Credit Card 9914',
      '2026-12-18,COURSERA.ORG ML SPECIALIZATION,-49.00,Credit Card 9914',
      '2026-12-19,AMC THEATRES #441,-24.00,Credit Card 9914',
      '2026-12-21,CVS PHARMACY #0419,-31.20,Checking 4821',
      '2026-12-23,NEBULA ELECTRONICS PRO,-649.99,Credit Card 9914',
      '2026-12-24,DELTA AIR LINES BAGGAGE,-40.00,Credit Card 9914',
    ].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="spendwise-sample.csv"');
    res.send(sampleCsv);
  });

  router.delete('/data/clear', (_req, res) => {
    const clearAll = db.transaction(() => {
      db.prepare('DELETE FROM transactions').run();
      db.prepare('DELETE FROM import_batches').run();
      db.prepare('DELETE FROM insights').run();
      db.prepare('DELETE FROM budgets').run();
      db.prepare('DELETE FROM goals').run();
      db.prepare('DELETE FROM category_overrides').run();
    });
    clearAll();
    categorizer.loadOverridesFromDb(db);
    res.json({ cleared: true });
  });

  router.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : undefined;
      const account = typeof req.query.account === 'string' ? req.query.account : undefined;
      const summary = await getDashboardSummary(db, { month, account });
      res.json(summary);
    })
  );

  router.post(
    '/import/preview',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded.' });
        return;
      }
      const { headers, records } = await readSpreadsheetRows(
        req.file.buffer,
        req.file.originalname
      );
      if (headers.length === 0) {
        res.status(400).json({ error: 'Uploaded file contains no column headers.' });
        return;
      }
      let suggestedMapping: ColumnMapping | null = null;
      try {
        suggestedMapping = inferColumnMapping(headers);
      } catch {
        suggestedMapping = null;
      }
      res.json({
        filename: req.file.originalname,
        headers,
        suggestedMapping,
        totalRows: records.length,
        sampleRows: records.slice(0, 5),
      });
    })
  );

  router.post(
    '/import',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded.' });
        return;
      }

      let mapping: ColumnMapping | undefined;
      if (typeof req.body?.mapping === 'string' && req.body.mapping.trim()) {
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(req.body.mapping);
        } catch {
          res.status(400).json({ error: 'Invalid mapping JSON.' });
          return;
        }
        const validated = ColumnMappingSchema.safeParse(parsedJson);
        if (!validated.success) {
          res.status(400).json({ error: 'Invalid column mapping.', details: validated.error.flatten() });
          return;
        }
        mapping = validated.data;
      }

      const summary = await importTransactionsFromBuffer(
        db,
        req.file.buffer,
        req.file.originalname,
        { mapping, llmClient, categorizer }
      );
      res.status(201).json(summary);
    })
  );

  router.get('/transactions', (req, res) => {
    const parsed = TransactionQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid query parameters.', details: parsed.error.flatten() });
      return;
    }
    const result = queryTransactions(db, parsed.data);
    res.json(result);
  });

  router.patch('/transactions/:id/category', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid transaction id.' });
      return;
    }
    const parsed = UpdateTransactionCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid category payload.', details: parsed.error.flatten() });
      return;
    }
    const updated = updateTransactionCategory(
      db,
      id,
      parsed.data.category,
      parsed.data.applyToMerchant,
      categorizer
    );
    if (!updated) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    res.json({ transaction: updated });
  });

  router.get('/categories', (_req, res) => {
    const overrides = db
      .prepare('SELECT merchant, category, updated_at FROM category_overrides ORDER BY merchant ASC')
      .all();
    res.json({ categories: CATEGORIES, overrides });
  });

  router.delete('/categories/overrides/:merchant', (req, res) => {
    const merchant = decodeURIComponent(req.params.merchant).trim().toLowerCase();
    const info = db.prepare('DELETE FROM category_overrides WHERE merchant = ?').run(merchant);
    categorizer.loadOverridesFromDb(db);
    res.json({ deleted: info.changes > 0 });
  });

  router.get('/forecast', (req, res) => {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : resolveLatestMonth(db);
    const account = typeof req.query.account === 'string' && req.query.account !== 'all'
      ? req.query.account
      : null;

    const rows = (
      account
        ? db
            .prepare(
              'SELECT date, merchant, amount, type, category FROM transactions WHERE substr(date, 1, 7) <= ? AND account = ?'
            )
            .all(month, account)
        : db
            .prepare(
              'SELECT date, merchant, amount, type, category FROM transactions WHERE substr(date, 1, 7) <= ?'
            )
            .all(month)
    ) as Array<{
      date: string;
      merchant: string;
      amount: number;
      type: 'expense' | 'income' | 'transfer';
      category: (typeof CATEGORIES)[number];
    }>;

    const forecast = forecastSpending(rows, { targetMonth: month });
    const recurring = detectRecurringMerchants(rows, month);
    res.json({ forecast, recurring });
  });

  router.get('/anomalies', (req, res) => {
    const includeDismissed = req.query.includeDismissed === 'true';
    const sql = includeDismissed
      ? `SELECT * FROM transactions WHERE is_anomaly = 1 OR anomaly_dismissed = 1 ORDER BY date DESC, id DESC`
      : `SELECT * FROM transactions WHERE is_anomaly = 1 AND anomaly_dismissed = 0 ORDER BY date DESC, id DESC`;
    const rows = db.prepare(sql).all() as Array<Record<string, unknown>>;
    const anomalies = rows.map((r) => ({
      ...r,
      is_anomaly: r.is_anomaly === 1,
      anomaly_dismissed: r.anomaly_dismissed === 1,
    }));
    res.json({ anomalies });
  });

  router.patch('/anomalies/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid transaction id.' });
      return;
    }
    const parsed = AnomalyActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid anomaly action.', details: parsed.error.flatten() });
      return;
    }
    const updated = setAnomalyDismissed(db, id, parsed.data.dismissed);
    if (!updated) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    res.json({ transaction: updated });
  });

  router.get('/insights', (req, res) => {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : undefined;
    const latest = getLatestInsight(db, month);
    const historyRows = db
      .prepare('SELECT id, month, facts_json, text, actions_json, source, created_at FROM insights ORDER BY id DESC LIMIT 12')
      .all() as Array<{
      id: number;
      month: string;
      facts_json: string;
      text: string;
      actions_json: string;
      source: 'template' | 'llm';
      created_at: string;
    }>;

    const insights = historyRows.map((r) => ({
      id: r.id,
      month: r.month,
      facts_json: r.facts_json,
      facts: JSON.parse(r.facts_json),
      text: r.text,
      actions: JSON.parse(r.actions_json),
      source: r.source,
      created_at: r.created_at,
    }));

    res.json({ latest, insights });
  });

  router.post(
    '/insights/generate',
    asyncHandler(async (req, res) => {
      const parsed = GenerateInsightSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid insight request.', details: parsed.error.flatten() });
        return;
      }
      const month = parsed.data.month || resolveLatestMonth(db);
      const currency = getSetting(db, 'currency', config.defaultCurrency);
      const llmConsent = getSetting(db, 'llm_consent', 'false') === 'true';

      const insight = await generateAndStoreInsight(db, month, currency, {
        llmClient,
        useLlm: parsed.data.useLlm,
        llmConsent,
      });
      res.status(201).json({ insight });
    })
  );

  router.post(
    '/assistant/chat',
    asyncHandler(async (req, res) => {
      const question = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!question) {
        res.status(400).json({ error: 'Please enter a message.' });
        return;
      }
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history: Array<{ role: 'user' | 'assistant'; content: string }> = rawHistory
        .filter(
          (m: unknown): m is { role: 'user' | 'assistant'; content: string } =>
            Boolean(
              m &&
                typeof m === 'object' &&
                ((m as { role?: unknown }).role === 'user' ||
                  (m as { role?: unknown }).role === 'assistant') &&
                typeof (m as { content?: unknown }).content === 'string'
            )
        )
        .slice(-10)
        .map((m: { role: 'user' | 'assistant'; content: string }) => ({
          role: m.role,
          content: m.content.slice(0, 1200),
        }));

      const month =
        typeof req.body?.month === 'string' && /^\d{4}-\d{2}$/.test(req.body.month)
          ? req.body.month
          : resolveLatestMonth(db);
      const currency = getSetting(db, 'currency', config.defaultCurrency);
      const llmConsent = getSetting(db, 'llm_consent', 'false') === 'true';

      const { computeInsightFacts } = await import(
        '../services/insightsEngine.js'
      );
      const facts = computeInsightFacts(db, month, currency);

      // Require Groq API key & consent to answer with live AI
      if (!llmClient.isConfigured()) {
        res.json({
          reply:
            'Groq API is not connected yet. Paste your `GROQ_API_KEY` into the **.env** file in the project root and restart `npm run dev` to chat with FinPredict AI.',
          source: 'local',
          facts,
        });
        return;
      }

      if (!llmConsent) {
        res.json({
          reply:
            'Groq API key is detected, but sharing aggregated monthly facts is turned off. Open **Preferences** (top right) and check **Allow sending aggregated monthly facts to Groq API** to start chatting.',
          source: 'local',
          facts,
        });
        return;
      }

      const systemPrompt =
        'You are FinPredict AI, a senior personal finance analyst. Respond in a detailed, polished, and well-structured professional format using clean Markdown.\n\n' +
        'Formatting & Tone Rules:\n' +
        '- For simple greetings (e.g., "hi", "hello"), reply with one concise, formal sentence asking how you may assist.\n' +
        '- Never repeat an earlier response verbatim. If the user asks a similar or follow-up question, vary your phrasing and add deeper, fresh context from the facts (e.g., month-over-month changes, discretionary vs. fixed share, secondary categories, or practical comparisons).\n' +
        '- For analytical questions, structure your response cleanly like an executive financial brief:\n' +
        '  1. Start with a concise `###` heading (e.g., `### Spending Breakdown — ' + month + '`).\n' +
        '  2. Provide a brief 1–2 sentence executive summary highlighting the key insight.\n' +
        '  3. Present structured details using a clean Markdown table (`| ... | ... |`) whenever listing 2 or more items (categories, recurring bills, savings actions, or forecast figures). Keep table cells concise so tables never scroll horizontally. Format all currency values consistently with thousands separators and two decimal places (e.g., `' +
        currency +
        ' 1,350.00`).\n' +
        '  4. End with a single inline `**Key Takeaway:** ...` paragraph (heading and text on the same line) with 1–2 insightful, data-grounded sentences.\n' +
        '- Maintain a calm, authoritative, executive tone. Do not use emojis or casual filler.\n' +
        '- Ground every single number strictly in the JSON facts below. Never invent numbers, dates, or transactions.\n' +
        '- Do not claim to provide licensed or professional financial advice.\n\n' +
        `Current Month (${month}) Verified Facts JSON:\n${JSON.stringify(facts)}`;

      const messages = [
        { role: 'system' as const, content: systemPrompt },
        ...history.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        { role: 'user' as const, content: question },
      ];

      const reply = await llmClient.complete(messages, { consent: true, maxTokens: 500 });
      if (!reply) {
        res.status(502).json({
          error: 'Could not get a response from the Groq API. Check that your GROQ_API_KEY and GROQ_MODEL in .env are valid.',
        });
        return;
      }

      res.json({ reply, source: 'groq', facts });
    })
  );

  router.get('/budgets', (req, res) => {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : resolveLatestMonth(db);
    res.json({ month, budgets: getBudgetStatuses(db, month) });
  });

  router.put('/budgets', (req, res) => {
    const parsed = UpsertBudgetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid budget payload.', details: parsed.error.flatten() });
      return;
    }
    const budget = upsertBudget(db, parsed.data);
    const statuses = getBudgetStatuses(db, parsed.data.month);
    res.json({ budget, budgets: statuses });
  });

  router.delete('/budgets/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid budget id.' });
      return;
    }
    const deleted = deleteBudget(db, id);
    if (!deleted) {
      res.status(404).json({ error: 'Budget not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  router.get('/goals', (_req, res) => {
    res.json({ goals: listGoals(db) });
  });

  router.post('/goals', (req, res) => {
    const parsed = CreateGoalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid goal payload.', details: parsed.error.flatten() });
      return;
    }
    const goal = createGoal(db, parsed.data);
    res.status(201).json({ goal });
  });

  router.patch('/goals/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid goal id.' });
      return;
    }
    const parsed = UpdateGoalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid goal update.', details: parsed.error.flatten() });
      return;
    }
    const goal = updateGoal(db, id, parsed.data);
    if (!goal) {
      res.status(404).json({ error: 'Goal not found.' });
      return;
    }
    res.json({ goal });
  });

  router.delete('/goals/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid goal id.' });
      return;
    }
    const deleted = deleteGoal(db, id);
    if (!deleted) {
      res.status(404).json({ error: 'Goal not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  router.get('/reports', (req, res) => {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : resolveLatestMonth(db);

    const monthlyTotals = db
      .prepare(
        `SELECT substr(date, 1, 7) AS month,
                ROUND(SUM(CASE WHEN type = 'income' THEN ABS(amount) ELSE 0 END), 2) AS income,
                ROUND(SUM(CASE WHEN type = 'expense' THEN ABS(amount) ELSE 0 END), 2) AS expense,
                COUNT(*) AS tx_count
         FROM transactions
         GROUP BY substr(date, 1, 7)
         ORDER BY month ASC`
      )
      .all() as Array<{ month: string; income: number; expense: number; tx_count: number }>;

    const topMerchants = db
      .prepare(
        `SELECT merchant, category, COUNT(*) AS visits, ROUND(SUM(ABS(amount)), 2) AS total_spent
         FROM transactions
         WHERE substr(date, 1, 7) = ? AND type = 'expense'
         GROUP BY merchant, category
         ORDER BY total_spent DESC
         LIMIT 10`
      )
      .all(month);

    const allTxs = db
      .prepare('SELECT date, merchant, amount, type, category FROM transactions WHERE substr(date, 1, 7) <= ?')
      .all(month) as Array<{
      date: string;
      merchant: string;
      amount: number;
      type: 'expense' | 'income' | 'transfer';
      category: (typeof CATEGORIES)[number];
    }>;

    const forecast = forecastSpending(allTxs, { targetMonth: month });
    const recurring = detectRecurringMerchants(allTxs, month);

    res.json({
      month,
      monthly_totals: monthlyTotals.map((m) => ({
        ...m,
        net: Number((m.income - m.expense).toFixed(2)),
      })),
      top_merchants: topMerchants,
      recurring,
      forecast_backtest: forecast.backtest_comparison,
      selected_model: forecast.selected_model,
    });
  });

  router.get('/settings', (_req, res) => {
    const providerInfo = llmClient.getProviderInfo();
    res.json({
      currency: getSetting(db, 'currency', config.defaultCurrency),
      llm_consent: getSetting(db, 'llm_consent', 'false') === 'true',
      llm_configured: llmClient.isConfigured(),
      llm_provider: providerInfo.provider,
      llm_model: providerInfo.model,
    });
  });

  router.patch('/settings', (req, res) => {
    const parsed = UpdateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings update.', details: parsed.error.flatten() });
      return;
    }
    if (parsed.data.currency !== undefined) {
      setSetting(db, 'currency', parsed.data.currency);
    }
    if (parsed.data.llm_consent !== undefined) {
      setSetting(db, 'llm_consent', parsed.data.llm_consent ? 'true' : 'false');
    }
    const providerInfo = llmClient.getProviderInfo();
    res.json({
      currency: getSetting(db, 'currency', config.defaultCurrency),
      llm_consent: getSetting(db, 'llm_consent', 'false') === 'true',
      llm_configured: llmClient.isConfigured(),
      llm_provider: providerInfo.provider,
      llm_model: providerInfo.model,
    });
  });

  return router;
}
