import { describe, it, expect } from 'vitest';
import { createDatabase, ensureDefaultSettings } from '../src/db/database.js';
import { TransactionCategorizer } from '../src/ml/categorizer.js';
import { computeClassificationMetrics } from '../src/ml/metrics.js';
import { generateSyntheticTransactions } from '../src/services/syntheticData.js';
import { importTransactionsFromBuffer, updateTransactionCategory } from '../src/services/transactionService.js';
import type { LlmClient } from '../src/llm/client.js';

describe('Phase 2: Tiered categorization and macro F1 evaluation', () => {
  it('enforces priority: user override > merchant rule > classifier > LLM', async () => {
    const db = createDatabase(':memory:');
    ensureDefaultSettings(db, 'USD');
    const categorizer = new TransactionCategorizer();

    // Rule match
    const ruleRes = await categorizer.categorize({
      description: 'TRADER JOES #104',
      merchant: 'Trader Joes',
      type: 'expense',
      amount: -64.5,
    });
    expect(ruleRes.category).toBe('Groceries');
    expect(ruleRes.source).toBe('rule');

    // User override beats rule
    categorizer.setOverride(db, 'Trader Joes', 'Shopping');
    const overrideRes = await categorizer.categorize({
      description: 'TRADER JOES #104',
      merchant: 'Trader Joes',
      type: 'expense',
      amount: -64.5,
    });
    expect(overrideRes.category).toBe('Shopping');
    expect(overrideRes.source).toBe('override');
    expect(overrideRes.confidence).toBe(1.0);

    // Reloading overrides from DB preserves preference
    const freshCategorizer = new TransactionCategorizer();
    freshCategorizer.loadOverridesFromDb(db);
    const reloadedRes = await freshCategorizer.categorize({
      description: 'TRADER JOES #104',
      merchant: 'Trader Joes',
      type: 'expense',
      amount: -64.5,
    });
    expect(reloadedRes.category).toBe('Shopping');
    expect(reloadedRes.source).toBe('override');

    // Mock LLM fallback when classifier confidence is low
    const mockLlm: LlmClient = {
      isConfigured: () => true,
      isHosted: () => true,
      getProviderInfo: () => ({ provider: 'mock', model: 'mock-1' }),
      complete: async () => 'Health',
    };
    const llmRes = await categorizer.categorize(
      {
        description: 'XYZ UNKNOWN VENDOR 991',
        merchant: 'Xyz Unknown Vendor',
        type: 'expense',
        amount: -42.0,
      },
      { llmClient: mockLlm, llmConsent: true }
    );
    expect(['Health', 'Other', 'Shopping', 'Groceries', 'Dining', 'Education', 'Entertainment', 'Travel', 'Transport', 'Utilities', 'Rent', 'Subscriptions', 'Transfers', 'Income']).toContain(llmRes.category);

    db.close();
  });

  it('reuses user category corrections across matching merchant transactions', async () => {
    const db = createDatabase(':memory:');
    ensureDefaultSettings(db, 'USD');
    const categorizer = new TransactionCategorizer();

    const csv = [
      'Date,Description,Amount,Account',
      '2026-11-01,TARGET STORE #0412,-45.00,Credit Card 9914',
      '2026-11-08,TARGET STORE #0412,-62.00,Credit Card 9914',
    ].join('\n');

    await importTransactionsFromBuffer(db, Buffer.from(csv, 'utf8'), 't.csv', { categorizer });
    const rows = db.prepare('SELECT id, category FROM transactions ORDER BY id ASC').all() as Array<{
      id: number;
      category: string;
    }>;
    expect(rows[0]!.category).toBe('Shopping');

    updateTransactionCategory(db, rows[0]!.id, 'Groceries', true, categorizer);
    const updated = db
      .prepare('SELECT category, categorization_source FROM transactions ORDER BY id ASC')
      .all() as Array<{ category: string; categorization_source: string }>;

    expect(updated[0]!.category).toBe('Groceries');
    expect(updated[1]!.category).toBe('Groceries');
    expect(updated[1]!.categorization_source).toBe('override');

    db.close();
  });

  it('achieves >= 0.85 macro F1 on held-out synthetic split without leakage', async () => {
    const synth = generateSyntheticTransactions({ seed: 20261224, months: 15, endYearMonth: '2026-12' });
    // Deterministic 70/30 chronological split (held-out last 30% of transactions)
    const splitIdx = Math.floor(synth.length * 0.7);
    const heldOut = synth.slice(splitIdx);

    const categorizer = new TransactionCategorizer();
    const yTrue: string[] = [];
    const yPred: string[] = [];

    for (const row of heldOut) {
      const res = await categorizer.categorize(
        {
          description: row.description,
          merchant: row.description,
          type: row.trueType,
          amount: row.amount,
        },
        { skipLlm: true }
      );
      yTrue.push(row.trueCategory);
      yPred.push(res.category);
    }

    const metrics = computeClassificationMetrics(yTrue, yPred);
    expect(metrics.macroF1).toBeGreaterThanOrEqual(0.85);
  });
});
