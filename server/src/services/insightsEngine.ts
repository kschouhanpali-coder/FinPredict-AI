import type {
  Category,
  Insight,
  InsightAction,
  InsightFacts,
} from '@spendwise/shared';
import type { DB } from '../db/database.js';
import type { LlmClient } from '../llm/client.js';
import { logger } from '../logger.js';
import { detectRecurringMerchants, forecastSpending } from '../ml/forecaster.js';

export interface ExtendedInsightFacts extends InsightFacts {
  savings_benchmarks: Array<{
    label: string;
    category?: Category;
    estimated_monthly_savings: number;
  }>;
}

function addMonths(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function computeInsightFacts(
  db: DB,
  month: string,
  currency: string
): ExtendedInsightFacts {
  const prevMonth = addMonths(month, -1);

  const allTxs = db
    .prepare(
      `SELECT id, date, description, merchant, amount, type, account, category, is_anomaly, anomaly_dismissed
       FROM transactions
       WHERE substr(date, 1, 7) <= ?
       ORDER BY date ASC`
    )
    .all(month) as Array<{
      id: number;
      date: string;
      description: string;
      merchant: string;
      amount: number;
      type: 'expense' | 'income' | 'transfer';
      account: string;
      category: Category;
      is_anomaly: number;
      anomaly_dismissed: number;
    }>;

  const monthTxs = allTxs.filter((t) => t.date.startsWith(month));
  const prevTxs = allTxs.filter((t) => t.date.startsWith(prevMonth));

  const totalSpent = Number(
    monthTxs
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + Math.abs(t.amount), 0)
      .toFixed(2)
  );
  const prevSpent = Number(
    prevTxs
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + Math.abs(t.amount), 0)
      .toFixed(2)
  );
  const totalIncome = Number(
    monthTxs
      .filter((t) => t.type === 'income')
      .reduce((acc, t) => acc + Math.abs(t.amount), 0)
      .toFixed(2)
  );
  const netCashFlow = Number((totalIncome - totalSpent).toFixed(2));
  const momSpendChangePct =
    prevSpent > 0 ? Number((((totalSpent - prevSpent) / prevSpent) * 100).toFixed(1)) : null;

  const forecast = forecastSpending(allTxs, { targetMonth: month });

  // Category totals
  const catMap = new Map<Category, number>();
  const prevCatMap = new Map<Category, number>();
  for (const t of monthTxs) {
    if (t.type !== 'expense') continue;
    catMap.set(t.category, (catMap.get(t.category) ?? 0) + Math.abs(t.amount));
  }
  for (const t of prevTxs) {
    if (t.type !== 'expense') continue;
    prevCatMap.set(t.category, (prevCatMap.get(t.category) ?? 0) + Math.abs(t.amount));
  }

  const topCategories = Array.from(catMap.entries())
    .map(([category, rawSpent]) => {
      const spent = Number(rawSpent.toFixed(2));
      const prev = prevCatMap.get(category) ?? 0;
      const mom = prev > 0 ? Number((((spent - prev) / prev) * 100).toFixed(1)) : null;
      const sharePct = totalSpent > 0 ? Number(((spent / totalSpent) * 100).toFixed(1)) : 0;
      return {
        category,
        spent,
        share_pct: sharePct,
        mom_change_pct: mom,
      };
    })
    .sort((a, b) => b.spent - a.spent)
    .slice(0, 5);

  const recurring = detectRecurringMerchants(allTxs, month);
  const recurringItems = recurring.slice(0, 6).map((r) => ({
    merchant: r.merchantLabel,
    category: r.category,
    monthly_amount: r.monthlyAmount,
  }));
  const recurringTotal = Number(
    recurring.reduce((acc, r) => acc + r.monthlyAmount, 0).toFixed(2)
  );

  // Budget warnings
  const budgets = db
    .prepare('SELECT category, limit_amount FROM budgets WHERE month = ?')
    .all(month) as Array<{ category: Category; limit_amount: number }>;

  const budgetWarnings = budgets
    .map((b) => {
      const spentAmount = Number((catMap.get(b.category) ?? 0).toFixed(2));
      const catForecast = forecast.by_category.find((c) => c.category === b.category);
      const predictedAmount = catForecast?.predicted_month_end ?? spentAmount;
      return {
        category: b.category,
        limit_amount: b.limit_amount,
        spent_amount: spentAmount,
        predicted_amount: predictedAmount,
      };
    })
    .filter((w) => w.spent_amount >= w.limit_amount * 0.85 || w.predicted_amount > w.limit_amount);

  const activeAnomalies = monthTxs.filter((t) => t.is_anomaly === 1 && t.anomaly_dismissed === 0);
  const anomalyCount = activeAnomalies.length;
  const anomalyTotalAmount = Number(
    activeAnomalies.reduce((acc, t) => acc + Math.abs(t.amount), 0).toFixed(2)
  );

  // Pre-compute grounded saving benchmarks in code so LLM only references verified numbers
  const savingsBenchmarks: ExtendedInsightFacts['savings_benchmarks'] = [];
  for (const cat of topCategories) {
    if (cat.category !== 'Rent' && cat.category !== 'Utilities' && cat.spent >= 40) {
      const cutPct = cat.category === 'Dining' || cat.category === 'Shopping' ? 0.15 : 0.1;
      savingsBenchmarks.push({
        label: `Trim ${cat.category} by ${Math.round(cutPct * 100)}%`,
        category: cat.category,
        estimated_monthly_savings: Number((cat.spent * cutPct).toFixed(2)),
      });
    }
  }
  const subItem = recurringItems.find((r) => r.category === 'Subscriptions');
  if (subItem) {
    savingsBenchmarks.push({
      label: `Audit or pause ${subItem.merchant}`,
      category: 'Subscriptions',
      estimated_monthly_savings: subItem.monthly_amount,
    });
  }

  return {
    month,
    currency,
    total_spent: totalSpent,
    total_income: totalIncome,
    net_cash_flow: netCashFlow,
    predicted_month_end_spend: forecast.month_end_predicted,
    mom_spend_change_pct: momSpendChangePct,
    top_categories: topCategories,
    recurring_total: recurringTotal,
    recurring_items: recurringItems,
    budget_warnings: budgetWarnings,
    anomaly_count: anomalyCount,
    anomaly_total_amount: anomalyTotalAmount,
    savings_benchmarks: savingsBenchmarks.slice(0, 5),
  };
}

function collectAllowedNumbers(obj: unknown): Set<number> {
  const nums = new Set<number>();
  const visit = (val: unknown) => {
    if (typeof val === 'number' && Number.isFinite(val)) {
      nums.add(Number(val.toFixed(2)));
      nums.add(Math.abs(Number(val.toFixed(2))));
      nums.add(Math.round(val));
      nums.add(Math.abs(Math.round(val)));
    } else if (typeof val === 'string') {
      // Allow YYYY-MM or YYYY components if referenced
      const matches = val.match(/\d+(?:\.\d+)?/g);
      if (matches) {
        for (const m of matches) {
          const n = Number(m);
          if (Number.isFinite(n)) nums.add(Number(n.toFixed(2)));
        }
      }
    } else if (Array.isArray(val)) {
      val.forEach(visit);
    } else if (val && typeof val === 'object') {
      Object.values(val).forEach(visit);
    }
  };
  visit(obj);
  // Common benchmark percentage integers used in labels (10, 15, 20, 100) if present in facts
  return nums;
}

export function extractNumericTokens(text: string): number[] {
  // Strip markdown numbered list prefixes like "1. " or "2) " at start of lines before checking
  const withoutListOrdinals = text.replace(/^\s*[1-5][.)]\s+/gm, '');
  const matches = withoutListOrdinals.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  const parsed: number[] = [];
  for (const raw of matches) {
    const num = Number(raw.replace(/,/g, ''));
    if (Number.isFinite(num)) parsed.push(num);
  }
  return parsed;
}

export function validateNumbersAgainstFacts(text: string, facts: ExtendedInsightFacts): boolean {
  const allowed = collectAllowedNumbers(facts);
  const tokens = extractNumericTokens(text);

  for (const n of tokens) {
    const rounded = Number(n.toFixed(2));
    const absRounded = Math.abs(rounded);
    let matched = false;
    for (const a of allowed) {
      if (Math.abs(a - rounded) <= 0.05 || Math.abs(a - absRounded) <= 0.05) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      return false;
    }
  }
  return true;
}

function fmtAmount(currency: string, value: number): string {
  return `${currency} ${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildTemplateInsight(facts: ExtendedInsightFacts): {
  text: string;
  actions: InsightAction[];
} {
  const actions: InsightAction[] = [];

  for (const bench of facts.savings_benchmarks) {
    if (actions.length >= 4) break;
    const catInfo = facts.top_categories.find((c) => c.category === bench.category);
    const detail = catInfo
      ? `${bench.category} totals ${fmtAmount(facts.currency, catInfo.spent)} (${catInfo.share_pct}% of spend). Applying this adjustment frees approximately ${fmtAmount(facts.currency, bench.estimated_monthly_savings)} per month.`
      : `Reviewing ${bench.label.toLowerCase()} could free approximately ${fmtAmount(facts.currency, bench.estimated_monthly_savings)} per month.`;
    actions.push({
      title: bench.label,
      detail,
      estimated_monthly_savings: bench.estimated_monthly_savings,
      category: bench.category,
    });
  }

  if (facts.anomaly_count > 0 && actions.length < 5) {
    actions.push({
      title: `Review ${facts.anomaly_count} flagged transaction${facts.anomaly_count > 1 ? 's' : ''}`,
      detail: `${facts.anomaly_count} unusual or duplicate charge(s) totaling ${fmtAmount(facts.currency, facts.anomaly_total_amount)} were detected in ${facts.month}. Confirm or dispute any unintended charges.`,
      estimated_monthly_savings: facts.anomaly_total_amount,
    });
  }

  if (facts.budget_warnings.length > 0 && actions.length < 5) {
    const w = facts.budget_warnings[0]!;
    const overrun = Number(Math.max(0, w.predicted_amount - w.limit_amount).toFixed(2));
    actions.push({
      title: `Cap ${w.category} within ${fmtAmount(facts.currency, w.limit_amount)}`,
      detail: `${w.category} is projected at ${fmtAmount(facts.currency, w.predicted_amount)} against your ${fmtAmount(facts.currency, w.limit_amount)} monthly limit.`,
      estimated_monthly_savings: overrun,
      category: w.category,
    });
  }

  // Ensure at least 3 actions even on sparse data
  if (actions.length < 3 && facts.recurring_total > 0) {
    actions.push({
      title: 'Audit fixed recurring commitments',
      detail: `Recurring bills and subscriptions total ${fmtAmount(facts.currency, facts.recurring_total)} this month. Consolidating unused plans lowers your baseline burn.`,
      estimated_monthly_savings: Number((facts.recurring_total * 0.05).toFixed(2)),
    });
  }

  const momPhrase =
    facts.mom_spend_change_pct !== null
      ? ` (**${facts.mom_spend_change_pct >= 0 ? '+' : ''}${facts.mom_spend_change_pct}%** vs. prior month)`
      : '';

  const text =
    `### Financial Brief — ${facts.month}\n\n` +
    `Total spending stands at **${fmtAmount(facts.currency, facts.total_spent)}**${momPhrase} against **${fmtAmount(facts.currency, facts.total_income)}** in income, with month-end spend projected at **${fmtAmount(facts.currency, facts.predicted_month_end_spend)}**. ` +
    `Recurring obligations represent **${fmtAmount(facts.currency, facts.recurring_total)}** of your monthly outflow.\n\n` +
    `**Key Takeaway:** Execute the **${actions.length} prioritized actions** below to strengthen your net cash flow.`;

  return { text, actions: actions.slice(0, 5) };
}

export async function generateAndStoreInsight(
  db: DB,
  month: string,
  currency: string,
  options: { llmClient?: LlmClient; useLlm?: boolean; llmConsent?: boolean }
): Promise<Insight> {
  const facts = computeInsightFacts(db, month, currency);
  const template = buildTemplateInsight(facts);

  let finalText = template.text;
  let finalActions = template.actions;
  let source: 'template' | 'llm' = 'template';

  if (options.useLlm && options.llmClient?.isConfigured()) {
    const promptFacts = {
      month: facts.month,
      currency: facts.currency,
      total_spent: facts.total_spent,
      total_income: facts.total_income,
      net_cash_flow: facts.net_cash_flow,
      predicted_month_end_spend: facts.predicted_month_end_spend,
      mom_spend_change_pct: facts.mom_spend_change_pct,
      top_categories: facts.top_categories,
      recurring_total: facts.recurring_total,
      recurring_items: facts.recurring_items,
      budget_warnings: facts.budget_warnings,
      anomaly_count: facts.anomaly_count,
      anomaly_total_amount: facts.anomaly_total_amount,
      savings_benchmarks: facts.savings_benchmarks,
    };

    const raw = await options.llmClient.complete(
      [
        {
          role: 'system',
          content:
            'You are a financial analytics assistant for FinPredict AI. ' +
            'Write a concise summary and 3 to 5 specific saving actions using ONLY the exact numbers provided in the JSON facts. ' +
            'Do NOT invent, estimate, or alter any number not already present in the JSON facts (use estimated_monthly_savings from savings_benchmarks or anomaly_total_amount). ' +
            'Respond strictly as JSON with shape: {"text": string, "actions": [{"title": string, "detail": string, "estimated_monthly_savings": number}]}.',
        },
        {
          role: 'user',
          content: `Facts JSON:\n${JSON.stringify(promptFacts)}`,
        },
      ],
      { consent: options.llmConsent, maxTokens: 600 }
    );

    if (raw) {
      try {
        const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleaned) as {
          text?: string;
          actions?: Array<{
            title?: string;
            detail?: string;
            estimated_monthly_savings?: number;
          }>;
        };

        if (
          typeof parsed.text === 'string' &&
          Array.isArray(parsed.actions) &&
          parsed.actions.length >= 3 &&
          parsed.actions.length <= 5
        ) {
          const combinedText = [
            parsed.text,
            ...parsed.actions.map((a) => `${a.title ?? ''} ${a.detail ?? ''} ${a.estimated_monthly_savings ?? ''}`),
          ].join(' ');

          if (validateNumbersAgainstFacts(combinedText, facts)) {
            finalText = parsed.text.trim();
            finalActions = parsed.actions.map((a) => ({
              title: String(a.title ?? 'Saving action'),
              detail: String(a.detail ?? ''),
              estimated_monthly_savings: Number(a.estimated_monthly_savings ?? 0),
            }));
            source = 'llm';
          } else {
            logger.warn('Rejected LLM insight response containing ungrounded numbers; using template fallback');
          }
        }
      } catch {
        logger.warn('Failed to parse LLM insight JSON; using template fallback');
      }
    }
  }

  const factsJson = JSON.stringify(facts);
  const actionsJson = JSON.stringify(finalActions);
  const info = db
    .prepare(
      `INSERT INTO insights (month, facts_json, text, actions_json, source)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(month, factsJson, finalText, actionsJson, source);

  const row = db
    .prepare('SELECT id, month, facts_json, text, actions_json, source, created_at FROM insights WHERE id = ?')
    .get(info.lastInsertRowid) as {
    id: number;
    month: string;
    facts_json: string;
    text: string;
    actions_json: string;
    source: 'template' | 'llm';
    created_at: string;
  };

  return {
    id: row.id,
    month: row.month,
    facts_json: row.facts_json,
    facts: JSON.parse(row.facts_json) as InsightFacts,
    text: row.text,
    actions: JSON.parse(row.actions_json) as InsightAction[],
    source: row.source,
    created_at: row.created_at,
  };
}

export function getLatestInsight(db: DB, month?: string): Insight | null {
  const row = (
    month
      ? db
          .prepare(
            'SELECT id, month, facts_json, text, actions_json, source, created_at FROM insights WHERE month = ? ORDER BY id DESC LIMIT 1'
          )
          .get(month)
      : db
          .prepare(
            'SELECT id, month, facts_json, text, actions_json, source, created_at FROM insights ORDER BY id DESC LIMIT 1'
          )
          .get()
  ) as
    | {
        id: number;
        month: string;
        facts_json: string;
        text: string;
        actions_json: string;
        source: 'template' | 'llm';
        created_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    month: row.month,
    facts_json: row.facts_json,
    facts: JSON.parse(row.facts_json) as InsightFacts,
    text: row.text,
    actions: JSON.parse(row.actions_json) as InsightAction[],
    source: row.source,
    created_at: row.created_at,
  };
}
