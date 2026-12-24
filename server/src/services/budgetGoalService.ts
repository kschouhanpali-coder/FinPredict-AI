import type { Budget, BudgetStatus, Category, Goal } from '@spendwise/shared';
import type { DB } from '../db/database.js';
import { forecastSpending } from '../ml/forecaster.js';

export function upsertBudget(
  db: DB,
  input: { category: Category; month: string; limit_amount: number }
): Budget {
  db.prepare(
    `INSERT INTO budgets (category, month, limit_amount)
     VALUES (?, ?, ?)
     ON CONFLICT(category, month) DO UPDATE SET limit_amount = excluded.limit_amount`
  ).run(input.category, input.month, input.limit_amount);

  return db
    .prepare('SELECT id, category, month, limit_amount FROM budgets WHERE category = ? AND month = ?')
    .get(input.category, input.month) as Budget;
}

export function deleteBudget(db: DB, id: number): boolean {
  const res = db.prepare('DELETE FROM budgets WHERE id = ?').run(id);
  return res.changes > 0;
}

export function getBudgetStatuses(db: DB, month: string): BudgetStatus[] {
  const budgets = db
    .prepare('SELECT id, category, month, limit_amount FROM budgets WHERE month = ? ORDER BY category ASC')
    .all(month) as Budget[];

  if (budgets.length === 0) return [];

  const spentRows = db
    .prepare(
      `SELECT category, SUM(ABS(amount)) AS total
       FROM transactions
       WHERE substr(date, 1, 7) = ? AND type = 'expense'
       GROUP BY category`
    )
    .all(month) as Array<{ category: Category; total: number }>;

  const spentMap = new Map(spentRows.map((r) => [r.category, Number(r.total.toFixed(2))]));

  const txs = db
    .prepare(
      `SELECT date, merchant, amount, type, category
       FROM transactions
       WHERE substr(date, 1, 7) <= ?`
    )
    .all(month) as Array<{
    date: string;
    merchant: string;
    amount: number;
    type: 'expense' | 'income' | 'transfer';
    category: Category;
  }>;

  const forecast = forecastSpending(txs, { targetMonth: month });
  const predMap = new Map(
    forecast.by_category.map((c) => [c.category, c.predicted_month_end])
  );

  return budgets.map((b) => {
    const spentAmount = spentMap.get(b.category) ?? 0;
    const predictedAmount = Number(Math.max(spentAmount, predMap.get(b.category) ?? spentAmount).toFixed(2));
    const percentUsed = b.limit_amount > 0 ? Number(((spentAmount / b.limit_amount) * 100).toFixed(1)) : 0;
    const projectedPercent =
      b.limit_amount > 0 ? Number(((predictedAmount / b.limit_amount) * 100).toFixed(1)) : 0;

    const status: BudgetStatus['status'] =
      spentAmount > b.limit_amount
        ? 'exceeded'
        : percentUsed >= 85 || predictedAmount > b.limit_amount
          ? 'warning'
          : 'ok';

    return {
      ...b,
      spent_amount: spentAmount,
      predicted_amount: predictedAmount,
      percent_used: percentUsed,
      projected_percent: projectedPercent,
      status,
    };
  });
}

export function listGoals(db: DB): Goal[] {
  return db
    .prepare('SELECT id, name, target_amount, saved_amount, target_date, created_at FROM goals ORDER BY target_date ASC, id ASC')
    .all() as Goal[];
}

export function createGoal(
  db: DB,
  input: { name: string; target_amount: number; saved_amount: number; target_date: string }
): Goal {
  const info = db
    .prepare(
      'INSERT INTO goals (name, target_amount, saved_amount, target_date) VALUES (?, ?, ?, ?)'
    )
    .run(input.name, input.target_amount, input.saved_amount, input.target_date);

  return db
    .prepare('SELECT id, name, target_amount, saved_amount, target_date, created_at FROM goals WHERE id = ?')
    .get(info.lastInsertRowid) as Goal;
}

export function updateGoal(
  db: DB,
  id: number,
  patch: Partial<{ name: string; target_amount: number; saved_amount: number; target_date: string }>
): Goal | null {
  const existing = db.prepare('SELECT * FROM goals WHERE id = ?').get(id) as Goal | undefined;
  if (!existing) return null;

  const next = {
    name: patch.name ?? existing.name,
    target_amount: patch.target_amount ?? existing.target_amount,
    saved_amount: patch.saved_amount ?? existing.saved_amount,
    target_date: patch.target_date ?? existing.target_date,
  };

  db.prepare(
    'UPDATE goals SET name = ?, target_amount = ?, saved_amount = ?, target_date = ? WHERE id = ?'
  ).run(next.name, next.target_amount, next.saved_amount, next.target_date, id);

  return db
    .prepare('SELECT id, name, target_amount, saved_amount, target_date, created_at FROM goals WHERE id = ?')
    .get(id) as Goal;
}

export function deleteGoal(db: DB, id: number): boolean {
  const res = db.prepare('DELETE FROM goals WHERE id = ?').run(id);
  return res.changes > 0;
}
