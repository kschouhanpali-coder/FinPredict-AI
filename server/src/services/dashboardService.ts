import type { Category, DashboardSummary, Transaction } from '@spendwise/shared';
import type { DB } from '../db/database.js';
import { forecastSpending } from '../ml/forecaster.js';
import { getBudgetStatuses, listGoals } from './budgetGoalService.js';
import { generateAndStoreInsight, getLatestInsight } from './insightsEngine.js';
import { getSetting, queryTransactions } from './transactionService.js';

function addMonths(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function resolveLatestMonth(db: DB): string {
  const row = db
    .prepare('SELECT MAX(substr(date, 1, 7)) AS latest FROM transactions')
    .get() as { latest: string | null } | undefined;
  return row?.latest || new Date().toISOString().slice(0, 7);
}

export async function getDashboardSummary(
  db: DB,
  options?: { month?: string; account?: string }
): Promise<DashboardSummary> {
  const month = options?.month || resolveLatestMonth(db);
  const prevMonth = addMonths(month, -1);
  const currency = getSetting(db, 'currency', 'USD');

  const accountsRows = db
    .prepare('SELECT DISTINCT account FROM transactions ORDER BY account ASC')
    .all() as Array<{ account: string }>;
  const accounts = accountsRows.map((a) => a.account);

  const accountFilter = options?.account && options.account !== 'all' ? options.account : null;

  const allTxs = (
    accountFilter
      ? db
          .prepare(
            `SELECT id, date, description, merchant, amount, type, account, category, confidence,
                    categorization_source, is_anomaly, anomaly_reason, anomaly_dismissed,
                    import_batch_id, created_at
             FROM transactions
             WHERE substr(date, 1, 7) <= ? AND account = ?
             ORDER BY date ASC, id ASC`
          )
          .all(month, accountFilter)
      : db
          .prepare(
            `SELECT id, date, description, merchant, amount, type, account, category, confidence,
                    categorization_source, is_anomaly, anomaly_reason, anomaly_dismissed,
                    import_batch_id, created_at
             FROM transactions
             WHERE substr(date, 1, 7) <= ?
             ORDER BY date ASC, id ASC`
          )
          .all(month)
  ) as Array<
    Omit<Transaction, 'is_anomaly' | 'anomaly_dismissed'> & {
      is_anomaly: number;
      anomaly_dismissed: number;
    }
  >;

  const sumForMonth = (ym: string) => {
    let spent = 0;
    let income = 0;
    for (const t of allTxs) {
      if (!t.date.startsWith(ym)) continue;
      if (t.type === 'expense') spent += Math.abs(t.amount);
      else if (t.type === 'income') income += Math.abs(t.amount);
    }
    return {
      spent: Number(spent.toFixed(2)),
      income: Number(income.toFixed(2)),
      net: Number((income - spent).toFixed(2)),
    };
  };

  const curr = sumForMonth(month);
  const prev = sumForMonth(prevMonth);

  const pctChange = (nowVal: number, prevVal: number): number | null => {
    if (Math.abs(prevVal) < 0.01) return null;
    return Number((((nowVal - prevVal) / Math.abs(prevVal)) * 100).toFixed(1));
  };

  const forecast = forecastSpending(allTxs, { targetMonth: month });

  // Spending trend across last 12 months up to selected month
  const monthsMap = new Map<string, { spent: number; income: number }>();
  for (let i = 11; i >= 0; i--) {
    monthsMap.set(addMonths(month, -i), { spent: 0, income: 0 });
  }
  for (const t of allTxs) {
    const ym = t.date.slice(0, 7);
    const bucket = monthsMap.get(ym);
    if (!bucket) continue;
    if (t.type === 'expense') bucket.spent += Math.abs(t.amount);
    else if (t.type === 'income') bucket.income += Math.abs(t.amount);
  }
  const spendingTrend = Array.from(monthsMap.entries()).map(([m, v]) => ({
    month: m,
    spent: Number(v.spent.toFixed(2)),
    income: Number(v.income.toFixed(2)),
  }));

  // Category breakdown for selected month
  const catTotals = new Map<Category, number>();
  for (const t of allTxs) {
    if (!t.date.startsWith(month) || t.type !== 'expense') continue;
    catTotals.set(t.category, (catTotals.get(t.category) ?? 0) + Math.abs(t.amount));
  }
  const categoryBreakdown = Array.from(catTotals.entries())
    .map(([category, amt]) => ({
      category,
      amount: Number(amt.toFixed(2)),
      share_pct: curr.spent > 0 ? Number(((amt / curr.spent) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const recentResult = queryTransactions(db, {
    month,
    account: accountFilter ?? undefined,
    limit: 8,
    offset: 0,
  });

  const alertsResult = queryTransactions(db, {
    account: accountFilter ?? undefined,
    anomaliesOnly: true,
    limit: 10,
    offset: 0,
  });

  let todayInsight = getLatestInsight(db, month);
  if (!todayInsight && allTxs.length > 0) {
    todayInsight = await generateAndStoreInsight(db, month, currency, { useLlm: false });
  }

  return {
    month,
    currency,
    accounts,
    kpis: {
      total_spent: curr.spent,
      spent_mom_pct: pctChange(curr.spent, prev.spent),
      total_income: curr.income,
      income_mom_pct: pctChange(curr.income, prev.income),
      net_cash_flow: curr.net,
      net_mom_pct: pctChange(curr.net, prev.net),
      predicted_month_end_spend: forecast.month_end_predicted,
      predicted_vs_last_month_pct: pctChange(forecast.month_end_predicted, prev.spent),
    },
    spending_trend: spendingTrend,
    category_breakdown: categoryBreakdown,
    forecast,
    recent_transactions: recentResult.transactions,
    active_alerts: alertsResult.transactions,
    today_insight: todayInsight,
    goals: listGoals(db),
    budgets: getBudgetStatuses(db, month),
  };
}
