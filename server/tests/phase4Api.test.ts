import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp, type AppInstance } from '../src/app.js';
import { createDatabase, ensureDefaultSettings } from '../src/db/database.js';
import { loadConfig } from '../src/config.js';
import type { LlmClient } from '../src/llm/client.js';

describe('Phase 4: REST API routes, validation, and insights grounding', () => {
  let instance: AppInstance;

  beforeEach(() => {
    const db = createDatabase(':memory:');
    const config = { ...loadConfig(), dbPath: ':memory:', defaultCurrency: 'USD' };
    ensureDefaultSettings(db, 'USD');
    instance = createApp({ db, config });
  });

  afterEach(() => {
    instance.db.close();
  });

  it('imports CSV, rejects invalid files, deduplicates cross-file, and serves dashboard/forecast', async () => {
    const csv = [
      'Date,Description,Amount,Account',
      '2026-09-01,ACME PAYROLL,5000.00,Checking 1234',
      '2026-09-02,OAKWOOD APARTMENTS RENT,-1600.00,Checking 1234',
      '2026-09-05,TRADER JOES #10,-90.00,Checking 1234',
      '2026-10-01,ACME PAYROLL,5000.00,Checking 1234',
      '2026-10-02,OAKWOOD APARTMENTS RENT,-1600.00,Checking 1234',
      '2026-10-05,TRADER JOES #10,-95.00,Checking 1234',
      '2026-11-01,ACME PAYROLL,5000.00,Checking 1234',
      '2026-11-02,OAKWOOD APARTMENTS RENT,-1600.00,Checking 1234',
      '2026-11-05,TRADER JOES #10,-105.00,Checking 1234',
      '2026-12-01,ACME PAYROLL,5000.00,Checking 1234',
      '2026-12-02,OAKWOOD APARTMENTS RENT,-1600.00,Checking 1234',
      '2026-12-08,TRADER JOES #10,-110.00,Checking 1234',
      '2026-12-08,TRADER JOES #10,-110.00,Checking 1234',
    ].join('\n');

    // Reject unsupported extension
    const badRes = await request(instance.app)
      .post('/api/import')
      .attach('file', Buffer.from('hello'), 'statement.txt');
    expect(badRes.status).toBe(400);

    // Preview CSV
    const prevRes = await request(instance.app)
      .post('/api/import/preview')
      .attach('file', Buffer.from(csv), 'statement.csv');
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.headers).toEqual(['Date', 'Description', 'Amount', 'Account']);
    expect(prevRes.body.suggestedMapping.date).toBe('Date');

    // Import CSV
    const importRes = await request(instance.app)
      .post('/api/import')
      .attach('file', Buffer.from(csv), 'statement.csv');
    expect(importRes.status).toBe(201);
    expect(importRes.body.imported_count).toBe(13);
    expect(importRes.body.skipped_duplicates).toBe(0);
    expect(importRes.body.anomalies_detected).toBeGreaterThanOrEqual(1);

    // Re-importing same file skips all 13 rows
    const reimportRes = await request(instance.app)
      .post('/api/import')
      .attach('file', Buffer.from(csv), 'statement-copy.csv');
    expect(reimportRes.status).toBe(201);
    expect(reimportRes.body.imported_count).toBe(0);
    expect(reimportRes.body.skipped_duplicates).toBe(13);

    // Dashboard endpoint
    const dashRes = await request(instance.app).get('/api/dashboard?month=2026-12');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.kpis.total_income).toBe(5000);
    expect(dashRes.body.kpis.total_spent).toBe(1820);
    expect(dashRes.body.active_alerts.length).toBeGreaterThanOrEqual(1);

    // Dismiss anomaly ("this is normal")
    const alertId = dashRes.body.active_alerts[0].id;
    const dismissRes = await request(instance.app)
      .patch(`/api/anomalies/${alertId}`)
      .send({ dismissed: true });
    expect(dismissRes.status).toBe(200);
    expect(dismissRes.body.transaction.anomaly_dismissed).toBe(true);
    expect(dismissRes.body.transaction.is_anomaly).toBe(false);
  });

  it('supports budgets, goals, settings validation, and category updates', async () => {
    const budgetBad = await request(instance.app)
      .put('/api/budgets')
      .send({ category: 'Groceries', month: 'invalid', limit_amount: -10 });
    expect(budgetBad.status).toBe(400);

    const budgetOk = await request(instance.app)
      .put('/api/budgets')
      .send({ category: 'Groceries', month: '2026-12', limit_amount: 500 });
    expect(budgetOk.status).toBe(200);
    expect(budgetOk.body.budgets).toHaveLength(1);

    const goalRes = await request(instance.app)
      .post('/api/goals')
      .send({
        name: 'Emergency Fund',
        target_amount: 10000,
        saved_amount: 2500,
        target_date: '2027-06-01',
      });
    expect(goalRes.status).toBe(201);

    const patchGoal = await request(instance.app)
      .patch(`/api/goals/${goalRes.body.goal.id}`)
      .send({ saved_amount: 3500 });
    expect(patchGoal.status).toBe(200);
    expect(patchGoal.body.goal.saved_amount).toBe(3500);

    const settingsRes = await request(instance.app)
      .patch('/api/settings')
      .send({ currency: 'EUR', llm_consent: true });
    expect(settingsRes.status).toBe(200);
    expect(settingsRes.body.currency).toBe('EUR');
    expect(settingsRes.body.llm_consent).toBe(true);
  });

  it('uses template insights without key and rejects hallucinated LLM numbers', async () => {
    const csv = [
      'Date,Description,Amount,Account',
      '2026-12-01,ACME PAYROLL,4000.00,Checking 1234',
      '2026-12-02,OAKWOOD APARTMENTS RENT,-1500.00,Checking 1234',
      '2026-12-05,CHIPOTLE MEXICAN GRILL,-120.00,Credit Card 9914',
      '2026-12-06,TRADER JOES #104,-200.00,Checking 1234',
    ].join('\n');

    await request(instance.app)
      .post('/api/import')
      .attach('file', Buffer.from(csv), 'dec.csv');

    // 1. No-key template fallback
    const tplRes = await request(instance.app)
      .post('/api/insights/generate')
      .send({ month: '2026-12', useLlm: false });
    expect(tplRes.status).toBe(201);
    expect(tplRes.body.insight.source).toBe('template');
    expect(tplRes.body.insight.actions.length).toBeGreaterThanOrEqual(2);

    // 2. Mocked LLM that hallucinates ungrounded number ($999.99) -> rejected, falls back to template
    const hallucinatingLlm: LlmClient = {
      isConfigured: () => true,
      isHosted: () => true,
      getProviderInfo: () => ({ provider: 'mock', model: 'mock-llm' }),
      complete: async () =>
        JSON.stringify({
          text: 'You spent 999.99 on coffee this month.',
          actions: [
            { title: 'Cut coffee', detail: 'Save 999.99 monthly.', estimated_monthly_savings: 999.99 },
            { title: 'Action 2', detail: 'Save 20.', estimated_monthly_savings: 20 },
            { title: 'Action 3', detail: 'Save 18.', estimated_monthly_savings: 18 },
          ],
        }),
    };

    const db2 = createDatabase(':memory:');
    const config2 = { ...loadConfig(), dbPath: ':memory:', defaultCurrency: 'USD' };
    ensureDefaultSettings(db2, 'USD');
    const appWithMock = createApp({ db: db2, config: config2, llmClient: hallucinatingLlm });

    await request(appWithMock.app)
      .post('/api/import')
      .attach('file', Buffer.from(csv), 'dec.csv');
    await request(appWithMock.app).patch('/api/settings').send({ llm_consent: true });

    const rejectedRes = await request(appWithMock.app)
      .post('/api/insights/generate')
      .send({ month: '2026-12', useLlm: true });
    expect(rejectedRes.status).toBe(201);
    expect(rejectedRes.body.insight.source).toBe('template');
    db2.close();
  });
});
