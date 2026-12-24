import {
  EXPENSE_CATEGORIES,
  type AppSettings,
  type Budget,
  type BudgetStatus,
  type Category,
  type ColumnMapping,
  type DashboardSummary,
  type ForecastCategoryPoint,
  type ForecastResult,
  type Goal,
  type ImportSummary,
  type Insight,
  type InsightAction,
  type InsightFacts,
  type Transaction,
  type TransactionType,
} from '@spendwise/shared';
import type { ImportPreviewResponse, ReportsResponse } from './client';

const STORAGE_KEYS = {
  txs: 'finpredict_transactions_v1',
  budgets: 'finpredict_budgets_v1',
  goals: 'finpredict_goals_v1',
  overrides: 'finpredict_overrides_v1',
  settings: 'finpredict_settings_v1',
} as const;

interface StoredState {
  transactions: Transaction[];
  budgets: Budget[];
  goals: Goal[];
  overrides: Record<string, Category>;
  settings: AppSettings;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function loadState(): StoredState {
  return {
    transactions: readJson<Transaction[]>(STORAGE_KEYS.txs, []),
    budgets: readJson<Budget[]>(STORAGE_KEYS.budgets, []),
    goals: readJson<Goal[]>(STORAGE_KEYS.goals, []),
    overrides: readJson<Record<string, Category>>(STORAGE_KEYS.overrides, {}),
    settings: readJson<AppSettings>(STORAGE_KEYS.settings, {
      currency: 'INR',
      llm_consent: false,
      llm_configured: false,
      llm_provider: 'groq',
      llm_model: null,
    }),
  };
}

function saveTransactions(txs: Transaction[]): void {
  writeJson(STORAGE_KEYS.txs, txs);
}

const RULES: Array<{ category: Category; rx: RegExp }> = [
  {
    category: 'Income',
    rx: /\b(payroll|salary|direct dep|direct deposit|paycheck|stripe payout|client payment|freelance|dividend|interest earned|tax refund|reimbursement|cashback|stipend|bonus)\b/i,
  },
  {
    category: 'Transfers',
    rx: /\b(internal transfer|transfer to|transfer from|zelle|venmo cashout|wire transfer|high yield savings|ach transfer)\b/i,
  },
  {
    category: 'Rent',
    rx: /\b(rent|apartments|property mgmt|landlord|lease payment|housing authority|oakwood apartments)\b/i,
  },
  {
    category: 'Subscriptions',
    rx: /\b(netflix|spotify|icloud|adobe|planet fitness|gym|membership|hulu|disney\+|disney plus|youtube premium|chatgpt|openai|notion|dropbox|patreon|audible|subscription)\b/i,
  },
  {
    category: 'Utilities',
    rx: /\b(electric|electricity|electricity board|power co|city power|water & sewer|water bill|gas utility|comcast|xfinity|verizon|at&t|t-mobile|airtel|jio|vodafone|bsnl|mobile bill|recharge bill|internet|broadband|fiber|fibernet|trash|sanitation|cowork)\b/i,
  },
  {
    category: 'Groceries',
    rx: /\b(trader joe'?s?|whole foods|kroger|costco|safeway|aldi|publix|wegmans|heb|sprouts|grocery|grocers|supermarket|fresh market|freshmart|green basket|organic basket|daily needs|bigbasket|blinkit|zepto|instamart|dmart|reliance fresh|kirana|mart)\b/i,
  },
  {
    category: 'Dining',
    rx: /\b(starbucks|chipotle|sweetgreen|panera|doordash|ubereats|grubhub|swiggy|zomato|bistro|cafe|coffee|restaurant|pizza|burger|sushi|noodle|noodle house|ramen|olive garden|mcdonald|kfc|domino|chick-fil-a|diner|bakery|tea house|biryani)\b/i,
  },
  {
    category: 'Transport',
    rx: /\b(uber|lyft|ola|rapido|shell|fuel|petrol|petrol pump|diesel|indian oil|bharat petroleum|hpcl|bpcl|chevron|exxon|bp gas|mobil|metro transit|metro card|metro recharge|subway pass|parkmobile|parking|toll|auto repair|jiffy lube|car wash|irctc|train|bus ticket)\b/i,
  },
  {
    category: 'Travel',
    rx: /\b(delta air|united airlines|american airlines|southwest|airbnb|marriott|hilton|hyatt|expedia|booking\.com|hotel|resort|airline|flight)\b/i,
  },
  {
    category: 'Health',
    rx: /\b(cvs pharmacy|walgreens|rite aid|pharmacy|dental|dentist|clinic|hospital|quest diagnostics|labcorp|optometry|medical|doctor|therapy)\b/i,
  },
  {
    category: 'Education',
    rx: /\b(coursera|udemy|edx|university|college|bookstore|oreilly|tuition|textbook|khan|pluralsight)\b/i,
  },
  {
    category: 'Entertainment',
    rx: /\b(amc theatre|regal cinema|cinema|cinemas|ticketmaster|steam games|playstation|xbox|nintendo|concert|museum|bowling|arcade)\b/i,
  },
  {
    category: 'Shopping',
    rx: /\b(amazon|flipkart|myntra|meesho|ajio|nykaa|target|walmart|uniqlo|best buy|apple store|ikea|nordstrom|nike|zara|macys|boutique|emporium|gadgets|home depot|lowes|store)\b/i,
  },
];

function matchRule(text: string): Category | null {
  for (const r of RULES) {
    if (r.rx.test(text)) return r.category;
  }
  return null;
}

function parseCsvText(text: string): { headers: string[]; records: Array<Record<string, unknown>> } {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    const next = clean[i + 1];
    if (ch === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(cell.trim());
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);

  if (rows.length === 0) return { headers: [], records: [] };
  const headers = rows[0]!.map((h, i) => h || `Column_${i + 1}`);
  const records = rows.slice(1).map((vals) => {
    const rec: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      rec[h] = vals[i] ?? '';
    });
    return rec;
  });
  return { headers, records };
}

function findHeader(headers: string[], candidates: string[]): string | undefined {
  const lowerMap = new Map(headers.map((h) => [h.trim().toLowerCase(), h]));
  for (const c of candidates) {
    if (lowerMap.has(c)) return lowerMap.get(c);
  }
  return headers.find((h) => candidates.some((c) => h.trim().toLowerCase().includes(c)));
}

function inferMapping(headers: string[]): ColumnMapping | null {
  const date = findHeader(headers, ['date', 'transaction date', 'posted date', 'trans date', 'tx_date', 'value date']);
  const description = findHeader(headers, ['description', 'memo', 'narration', 'details', 'merchant', 'payee', 'particulars']);
  const amount = findHeader(headers, ['amount', 'amt', 'value', 'transaction amount', 'total']);
  const debit = findHeader(headers, ['debit', 'withdrawal', 'outflow', 'spent', 'debit amount']);
  const credit = findHeader(headers, ['credit', 'deposit', 'inflow', 'received', 'credit amount']);
  const account = findHeader(headers, ['account', 'account number', 'card', 'card number', 'source']);
  if (!date || !description || (!amount && !debit && !credit)) return null;
  return {
    date,
    description,
    amount,
    debit: amount ? undefined : debit,
    credit: amount ? undefined : credit,
    account,
  };
}

function parseDate(raw: unknown): string | null {
  const str = String(raw ?? '').trim();
  if (!str) return null;
  const iso = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2]!.padStart(2, '0')}-${iso[3]!.padStart(2, '0')}`;
  }
  const slash = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (slash) {
    let y = Number(slash[3]);
    if (y < 100) y += 2000;
    let m = Number(slash[1]);
    let d = Number(slash[2]);
    if (m > 12 && d <= 12) {
      [m, d] = [d, m];
    }
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const dt = new Date(str);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toISOString().slice(0, 10);
  }
  return null;
}

function parseAmount(raw: unknown): number | null {
  const str = String(raw ?? '').trim();
  if (!str) return null;
  const isParen = /^\(.*\)$/.test(str);
  const cleaned = str.replace(/[()]/g, '').replace(/[$€£¥₹,\s]/g, '').replace(/^[A-Z]{3}/i, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return isParen ? -Math.abs(n) : n;
}

function maskAccount(raw: string): string {
  const v = raw.trim() || 'Checking';
  const digits = v.replace(/\D/g, '');
  if (digits.length >= 4) {
    const prefix = v.match(/^[A-Za-z\s_-]+/)?.[0]?.trim() || '';
    return prefix ? `${prefix} ****${digits.slice(-4)}` : `****${digits.slice(-4)}`;
  }
  return v;
}

function extractMerchant(desc: string): string {
  const cleaned = desc
    .replace(/\b(POS|DEBIT|CREDIT|PURCHASE|ACH|WIRE|CARD|CHECKCARD)\b/gi, ' ')
    .replace(/#\d+/g, ' ')
    .replace(/\b\d{2,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || desc.trim();
  return base
    .split(' ')
    .slice(0, 4)
    .map((w) => (w.length > 1 ? w[0]!.toUpperCase() + w.slice(1).toLowerCase() : w.toUpperCase()))
    .join(' ');
}

function addMonths(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function latestMonthOf(txs: Transaction[]): string {
  if (txs.length === 0) return new Date().toISOString().slice(0, 7);
  return txs.reduce((max, t) => (t.date.slice(0, 7) > max ? t.date.slice(0, 7) : max), txs[0]!.date.slice(0, 7));
}

function flagAnomalies(txs: Transaction[]): number {
  const expenses = txs.filter((t) => t.type === 'expense');
  const byMerchant = new Map<string, number[]>();
  const seen = new Map<string, string>();
  let flagged = 0;

  for (const t of txs) {
    t.is_anomaly = false;
    t.anomaly_reason = null;
  }

  for (const t of expenses) {
    const key = t.merchant.toLowerCase();
    const list = byMerchant.get(key) ?? [];
    list.push(Math.abs(t.amount));
    byMerchant.set(key, list);
  }

  const sorted = expenses.slice().sort((a, b) => a.date.localeCompare(b.date));
  for (const t of sorted) {
    if (t.anomaly_dismissed) continue;
    const abs = Math.abs(t.amount);
    const sig = `${t.account}|${t.merchant.toLowerCase()}|${Math.round(abs * 100)}`;
    const prevDate = seen.get(sig);
    if (prevDate) {
      const gap = Math.abs(Date.parse(t.date) - Date.parse(prevDate)) / (1000 * 60 * 60 * 24);
      if (gap <= 2) {
        t.is_anomaly = true;
        t.anomaly_reason = `Possible duplicate charge: identical ${abs.toFixed(2)} charge at ${t.merchant} within 48 hours of ${prevDate}.`;
        flagged++;
        seen.set(sig, t.date);
        continue;
      }
    }
    seen.set(sig, t.date);

    const hist = byMerchant.get(t.merchant.toLowerCase()) ?? [];
    if (hist.length === 1 && abs >= 450 && t.category !== 'Rent') {
      t.is_anomaly = true;
      t.anomaly_reason = `Large first-time merchant charge (${abs.toFixed(2)} at ${t.merchant}).`;
      flagged++;
    } else if (hist.length >= 4) {
      const avg = hist.reduce((a, b) => a + b, 0) / hist.length;
      if (abs > avg * 2.8 && abs >= 60) {
        t.is_anomaly = true;
        t.anomaly_reason = `Unusually high amount for ${t.merchant}: ${abs.toFixed(2)} vs typical ${avg.toFixed(2)}.`;
        flagged++;
      }
    }
  }
  return flagged;
}

function detectRecurring(txs: Transaction[], refMonth: string) {
  const byMerchant = new Map<string, { label: string; category: Category; months: Set<string>; amounts: number[]; days: number[] }>();
  for (const t of txs) {
    if (t.type !== 'expense' || t.date.slice(0, 7) > refMonth) continue;
    const key = t.merchant.toLowerCase();
    const entry = byMerchant.get(key) ?? { label: t.merchant, category: t.category, months: new Set(), amounts: [], days: [] };
    entry.months.add(t.date.slice(0, 7));
    entry.amounts.push(Math.abs(t.amount));
    entry.days.push(Number(t.date.slice(8, 10)) || 1);
    byMerchant.set(key, entry);
  }
  const out: ReportsResponse['recurring'] = [];
  for (const [key, e] of byMerchant) {
    if (e.months.size < 2) continue;
    const avgAmt = e.amounts.reduce((a, b) => a + b, 0) / e.amounts.length;
    const isFixedCat = e.category === 'Rent' || e.category === 'Subscriptions' || e.category === 'Utilities';
    const perMonth = e.amounts.length / e.months.size;
    if (perMonth <= 1.5 && isFixedCat) {
      out.push({
        merchantKey: key,
        merchantLabel: e.label,
        category: e.category,
        monthlyAmount: Number(avgAmt.toFixed(2)),
        typicalDay: Math.round(e.days.reduce((a, b) => a + b, 0) / e.days.length),
        monthsSeen: Array.from(e.months).sort(),
      });
    }
  }
  return out.sort((a, b) => b.monthlyAmount - a.monthlyAmount);
}

function computeForecast(txs: Transaction[], month: string): ForecastResult {
  const visible = txs.filter((t) => t.date.slice(0, 7) <= month);
  const months = Array.from(new Set(visible.map((t) => t.date.slice(0, 7)))).sort();
  const completed = months.filter((m) => m < month);
  const recurring = detectRecurring(visible, month);
  const recurringTotal = Number(recurring.reduce((s, r) => s + r.monthlyAmount, 0).toFixed(2));

  const sumType = (m: string, type: TransactionType) =>
    visible.filter((t) => t.date.slice(0, 7) === m && t.type === type).reduce((s, t) => s + Math.abs(t.amount), 0);

  const actualToDate = Number(sumType(month, 'expense').toFixed(2));
  const tail = completed.slice(-3);
  const avgExp = tail.length > 0 ? tail.reduce((s, m) => s + sumType(m, 'expense'), 0) / tail.length : actualToDate;
  const avgInc = tail.length > 0 ? tail.reduce((s, m) => s + sumType(m, 'income'), 0) / tail.length : sumType(month, 'income');

  const monthEnd = Number(Math.max(actualToDate, avgExp).toFixed(2));
  const nextMonthPred = Number(avgExp.toFixed(2));
  const lowHistory = completed.length < 3;
  const confidence: 'low' | 'medium' | 'high' = lowHistory ? 'low' : completed.length >= 9 ? 'high' : 'medium';

  const byCategory: ForecastCategoryPoint[] = EXPENSE_CATEGORIES.map((cat) => {
    const actual = visible
      .filter((t) => t.date.slice(0, 7) === month && t.type === 'expense' && t.category === cat)
      .reduce((s, t) => s + Math.abs(t.amount), 0);
    const histAvg =
      tail.length > 0
        ? tail.reduce(
            (s, m) =>
              s +
              visible
                .filter((t) => t.date.slice(0, 7) === m && t.type === 'expense' && t.category === cat)
                .reduce((a, b) => a + Math.abs(b.amount), 0),
            0
          ) / tail.length
        : actual;
    const recAmt = recurring.filter((r) => r.category === cat).reduce((s, r) => s + r.monthlyAmount, 0);
    return {
      category: cat,
      actual_to_date: Number(actual.toFixed(2)),
      predicted_month_end: Number(Math.max(actual, histAvg).toFixed(2)),
      next_month: Number(histAvg.toFixed(2)),
      low: Number((histAvg * 0.88).toFixed(2)),
      high: Number((histAvg * 1.12).toFixed(2)),
      recurring_amount: Number(recAmt.toFixed(2)),
      variable_amount: Number(Math.max(0, histAvg - recAmt).toFixed(2)),
      model_used: '3-Month Moving Average',
      confidence,
    };
  }).filter((c) => c.actual_to_date > 0 || c.next_month > 0);

  const cashFlowSeries: ForecastResult['cash_flow_series'] = completed.slice(-6).map((m) => {
    const inc = Number(sumType(m, 'income').toFixed(2));
    const exp = Number(sumType(m, 'expense').toFixed(2));
    return { month: m, income: inc, expense: exp, net: Number((inc - exp).toFixed(2)), is_forecast: false };
  });
  const curInc = Math.max(sumType(month, 'income'), avgInc);
  cashFlowSeries.push({
    month,
    income: Number(curInc.toFixed(2)),
    expense: monthEnd,
    net: Number((curInc - monthEnd).toFixed(2)),
    is_forecast: true,
  });
  cashFlowSeries.push({
    month: addMonths(month, 1),
    income: Number(avgInc.toFixed(2)),
    expense: nextMonthPred,
    net: Number((avgInc - nextMonthPred).toFixed(2)),
    is_forecast: true,
  });

  return {
    current_month: month,
    next_month: addMonths(month, 1),
    months_of_history: completed.length,
    confidence,
    confidence_note: lowHistory
      ? 'Low confidence: fewer than 3 completed months of history.'
      : `3-Month Moving Average across ${completed.length} completed months.`,
    actual_to_date: actualToDate,
    month_end_predicted: monthEnd,
    month_end_low: Number(Math.max(actualToDate, monthEnd * 0.92).toFixed(2)),
    month_end_high: Number((monthEnd * 1.08).toFixed(2)),
    next_month_predicted: nextMonthPred,
    next_month_low: Number((nextMonthPred * 0.9).toFixed(2)),
    next_month_high: Number((nextMonthPred * 1.1).toFixed(2)),
    recurring_total: recurringTotal,
    variable_predicted_next_month: Number(Math.max(0, nextMonthPred - recurringTotal).toFixed(2)),
    selected_model: '3-Month Moving Average',
    backtest_comparison: [{ model: '3-Month Moving Average', mae: 0, mape: 0 }],
    by_category: byCategory,
    cash_flow_series: cashFlowSeries,
  };
}

function buildInsight(txs: Transaction[], month: string): Insight {
  const forecast = computeForecast(txs, month);
  const monthTxs = txs.filter((t) => t.date.startsWith(month));
  const spent = monthTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + Math.abs(t.amount), 0);
  const income = monthTxs.filter((t) => t.type === 'income').reduce((s, t) => s + Math.abs(t.amount), 0);
  const prevMonth = addMonths(month, -1);
  const prevSpent = txs
    .filter((t) => t.date.startsWith(prevMonth) && t.type === 'expense')
    .reduce((s, t) => s + Math.abs(t.amount), 0);

  const catTotals = new Map<Category, number>();
  for (const t of monthTxs) {
    if (t.type !== 'expense') continue;
    catTotals.set(t.category, (catTotals.get(t.category) ?? 0) + Math.abs(t.amount));
  }
  const topCategories = Array.from(catTotals.entries())
    .map(([category, s]) => ({
      category,
      spent: Number(s.toFixed(2)),
      share_pct: spent > 0 ? Number(((s / spent) * 100).toFixed(1)) : 0,
      mom_change_pct: null,
    }))
    .sort((a, b) => b.spent - a.spent)
    .slice(0, 5);

  const recurring = detectRecurring(txs, month);
  const actions: InsightAction[] = topCategories
    .filter((c) => c.category !== 'Rent' && c.category !== 'Utilities')
    .slice(0, 3)
    .map((c) => ({
      title: `Trim ${c.category} by 10%`,
      detail: `${c.category} totals INR ${c.spent.toFixed(2)} (${c.share_pct}% of spend).`,
      estimated_monthly_savings: Number((c.spent * 0.1).toFixed(2)),
      category: c.category,
    }));

  const facts: InsightFacts = {
    month,
    currency: 'INR',
    total_spent: Number(spent.toFixed(2)),
    total_income: Number(income.toFixed(2)),
    net_cash_flow: Number((income - spent).toFixed(2)),
    predicted_month_end_spend: forecast.month_end_predicted,
    mom_spend_change_pct: prevSpent > 0 ? Number((((spent - prevSpent) / prevSpent) * 100).toFixed(1)) : null,
    top_categories: topCategories,
    recurring_total: forecast.recurring_total,
    recurring_items: recurring.slice(0, 6).map((r) => ({
      merchant: r.merchantLabel,
      category: r.category,
      monthly_amount: r.monthlyAmount,
    })),
    budget_warnings: [],
    anomaly_count: monthTxs.filter((t) => t.is_anomaly && !t.anomaly_dismissed).length,
    anomaly_total_amount: Number(
      monthTxs.filter((t) => t.is_anomaly && !t.anomaly_dismissed).reduce((s, t) => s + Math.abs(t.amount), 0).toFixed(2)
    ),
  };

  return {
    id: 1,
    month,
    facts_json: JSON.stringify(facts),
    facts,
    text: `In ${month}, spending totals INR ${facts.total_spent.toFixed(2)} against INR ${facts.total_income.toFixed(2)} in income.`,
    actions,
    source: 'template',
    created_at: new Date().toISOString(),
  };
}

function budgetStatuses(state: StoredState, month: string): BudgetStatus[] {
  const forecast = computeForecast(state.transactions, month);
  return state.budgets
    .filter((b) => b.month === month)
    .map((b) => {
      const spent = state.transactions
        .filter((t) => t.date.startsWith(month) && t.type === 'expense' && t.category === b.category)
        .reduce((s, t) => s + Math.abs(t.amount), 0);
      const pred = forecast.by_category.find((c) => c.category === b.category)?.predicted_month_end ?? spent;
      const pct = b.limit_amount > 0 ? Number(((spent / b.limit_amount) * 100).toFixed(1)) : 0;
      const projPct = b.limit_amount > 0 ? Number(((pred / b.limit_amount) * 100).toFixed(1)) : 0;
      return {
        ...b,
        spent_amount: Number(spent.toFixed(2)),
        predicted_amount: Number(pred.toFixed(2)),
        percent_used: pct,
        projected_percent: projPct,
        status: spent > b.limit_amount ? 'exceeded' : pct >= 85 || pred > b.limit_amount ? 'warning' : 'ok',
      };
    });
}

export const localStore = {
  async previewImport(file: File): Promise<ImportPreviewResponse> {
    if (!file.name.toLowerCase().endsWith('.csv')) {
      throw new Error('On static hosting (Netlify), please upload a .csv file. Excel (.xlsx) requires the Express backend.');
    }
    const text = await file.text();
    const { headers, records } = parseCsvText(text);
    if (headers.length === 0) {
      throw new Error('The uploaded CSV file is empty or missing headers.');
    }
    return {
      filename: file.name,
      headers,
      suggestedMapping: inferMapping(headers),
      totalRows: records.length,
      sampleRows: records.slice(0, 5),
    };
  },

  async importFile(file: File, mapping?: ColumnMapping): Promise<ImportSummary> {
    if (!file.name.toLowerCase().endsWith('.csv')) {
      throw new Error('On static hosting (Netlify), please upload a .csv file.');
    }
    const text = await file.text();
    const { headers, records } = parseCsvText(text);
    const map = mapping ?? inferMapping(headers);
    if (!map) {
      throw new Error('Could not detect Date, Description, and Amount columns.');
    }

    const state = loadState();
    const existingKeys = new Set(
      state.transactions.map((t) => `${t.date}|${t.description.toLowerCase()}|${Math.round(t.amount * 100)}|${t.account}`)
    );
    const intraCounts = new Map<string, number>();
    let nextId = state.transactions.reduce((m, t) => Math.max(m, t.id), 0) + 1;
    let imported = 0;
    let skipped = 0;
    const errors: Array<{ row: number; message: string }> = [];

    records.forEach((rec, idx) => {
      const date = parseDate(rec[map.date]);
      const desc = String(rec[map.description] ?? '').trim();
      if (!date || !desc) {
        errors.push({ row: idx + 2, message: 'Invalid date or description' });
        return;
      }

      let rawAmt: number | null = null;
      if (map.amount && String(rec[map.amount] ?? '').trim() !== '') {
        rawAmt = parseAmount(rec[map.amount]);
      } else {
        const dr = map.debit ? parseAmount(rec[map.debit]) : null;
        const cr = map.credit ? parseAmount(rec[map.credit]) : null;
        rawAmt = dr ? -Math.abs(dr) : cr ? Math.abs(cr) : null;
      }
      if (rawAmt === null || rawAmt === 0) {
        errors.push({ row: idx + 2, message: 'Invalid or zero amount' });
        return;
      }

      const merchant = extractMerchant(desc);
      const account = maskAccount(map.account ? String(rec[map.account] ?? '') : 'Checking');
      const matched = state.overrides[merchant.toLowerCase()] ?? matchRule(`${merchant} ${desc}`);

      let type: TransactionType = rawAmt > 0 ? 'income' : 'expense';
      let amount = rawAmt;
      let category: Category = matched ?? (rawAmt > 0 ? 'Income' : 'Other');

      if (category === 'Transfers') {
        type = 'transfer';
      } else if (category !== 'Income' && rawAmt > 0) {
        type = 'expense';
        amount = -Math.abs(rawAmt);
      } else if (category === 'Income') {
        type = 'income';
        amount = Math.abs(rawAmt);
      }

      const base = `${date}|${desc.toLowerCase()}|${Math.round(amount * 100)}|${account}`;
      const seq = (intraCounts.get(base) ?? 0) + 1;
      intraCounts.set(base, seq);
      if (seq === 1 && existingKeys.has(base)) {
        skipped++;
        return;
      }

      state.transactions.push({
        id: nextId++,
        date,
        description: desc,
        merchant,
        amount: Number(amount.toFixed(2)),
        type,
        account,
        category,
        confidence: matched ? 0.94 : 0.7,
        categorization_source: matched ? 'rule' : 'fallback',
        is_anomaly: false,
        anomaly_reason: null,
        anomaly_dismissed: false,
        import_batch_id: 1,
        created_at: new Date().toISOString(),
      });
      imported++;
    });

    const anomalies = flagAnomalies(state.transactions);
    saveTransactions(state.transactions);

    return {
      batch_id: 1,
      filename: file.name,
      total_rows: records.length,
      imported_count: imported,
      skipped_duplicates: skipped,
      anomalies_detected: anomalies,
      errors,
    };
  },

  getDashboard(params?: { month?: string; account?: string }): DashboardSummary {
    const state = loadState();
    const filtered =
      params?.account && params.account !== 'all'
        ? state.transactions.filter((t) => t.account === params.account)
        : state.transactions;
    const month = params?.month || latestMonthOf(filtered);
    const prevMonth = addMonths(month, -1);

    const sum = (ym: string) => {
      const spent = filtered
        .filter((t) => t.date.startsWith(ym) && t.type === 'expense')
        .reduce((s, t) => s + Math.abs(t.amount), 0);
      const income = filtered
        .filter((t) => t.date.startsWith(ym) && t.type === 'income')
        .reduce((s, t) => s + Math.abs(t.amount), 0);
      return {
        spent: Number(spent.toFixed(2)),
        income: Number(income.toFixed(2)),
        net: Number((income - spent).toFixed(2)),
      };
    };

    const curr = sum(month);
    const prev = sum(prevMonth);
    const pct = (a: number, b: number) => (Math.abs(b) > 0.01 ? Number((((a - b) / Math.abs(b)) * 100).toFixed(1)) : null);
    const forecast = computeForecast(filtered, month);

    const trend = Array.from({ length: 12 }, (_, idx) => {
      const m = addMonths(month, idx - 11);
      const s = sum(m);
      return { month: m, spent: s.spent, income: s.income };
    });

    const catMap = new Map<Category, number>();
    for (const t of filtered) {
      if (t.date.startsWith(month) && t.type === 'expense') {
        catMap.set(t.category, (catMap.get(t.category) ?? 0) + Math.abs(t.amount));
      }
    }
    const breakdown = Array.from(catMap.entries())
      .map(([category, amt]) => ({
        category,
        amount: Number(amt.toFixed(2)),
        share_pct: curr.spent > 0 ? Number(((amt / curr.spent) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    const recent = filtered
      .filter((t) => t.date.startsWith(month))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .slice(0, 8);

    const alerts = filtered.filter((t) => t.is_anomaly && !t.anomaly_dismissed).slice(0, 10);

    return {
      month,
      currency: 'INR',
      accounts: Array.from(new Set(state.transactions.map((t) => t.account))).sort(),
      kpis: {
        total_spent: curr.spent,
        spent_mom_pct: pct(curr.spent, prev.spent),
        total_income: curr.income,
        income_mom_pct: pct(curr.income, prev.income),
        net_cash_flow: curr.net,
        net_mom_pct: pct(curr.net, prev.net),
        predicted_month_end_spend: forecast.month_end_predicted,
        predicted_vs_last_month_pct: pct(forecast.month_end_predicted, prev.spent),
      },
      spending_trend: trend,
      category_breakdown: breakdown,
      forecast,
      recent_transactions: recent,
      active_alerts: alerts,
      today_insight: filtered.length > 0 ? buildInsight(filtered, month) : null,
      goals: state.goals,
      budgets: budgetStatuses(state, month),
    };
  },

  getTransactions(params?: {
    month?: string;
    category?: string;
    account?: string;
    search?: string;
    anomaliesOnly?: boolean;
    limit?: number;
  }): { transactions: Transaction[]; total: number } {
    const state = loadState();
    let list = state.transactions.slice();
    if (params?.month) list = list.filter((t) => t.date.startsWith(params.month!));
    if (params?.category && params.category !== 'all') list = list.filter((t) => t.category === params.category);
    if (params?.account && params.account !== 'all') list = list.filter((t) => t.account === params.account);
    if (params?.search) {
      const q = params.search.toLowerCase();
      list = list.filter((t) => t.description.toLowerCase().includes(q) || t.merchant.toLowerCase().includes(q));
    }
    if (params?.anomaliesOnly) list = list.filter((t) => t.is_anomaly && !t.anomaly_dismissed);
    list.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
    return { transactions: list.slice(0, params?.limit ?? 250), total: list.length };
  },

  dismissAnomaly(id: number, dismissed = true): { transaction: Transaction } {
    const state = loadState();
    const tx = state.transactions.find((t) => t.id === id);
    if (!tx) throw new Error('Transaction not found.');
    tx.anomaly_dismissed = dismissed;
    if (dismissed) tx.is_anomaly = false;
    saveTransactions(state.transactions);
    return { transaction: tx };
  },

  getBudgets(month: string): { month: string; budgets: BudgetStatus[] } {
    const state = loadState();
    return { month, budgets: budgetStatuses(state, month) };
  },

  upsertBudget(payload: { category: Category; month: string; limit_amount: number }): { budgets: BudgetStatus[] } {
    const state = loadState();
    const existing = state.budgets.find((b) => b.category === payload.category && b.month === payload.month);
    if (existing) {
      existing.limit_amount = payload.limit_amount;
    } else {
      const id = state.budgets.reduce((m, b) => Math.max(m, b.id), 0) + 1;
      state.budgets.push({ id, ...payload });
    }
    writeJson(STORAGE_KEYS.budgets, state.budgets);
    return { budgets: budgetStatuses(state, payload.month) };
  },

  deleteBudget(id: number): { deleted: boolean } {
    const state = loadState();
    state.budgets = state.budgets.filter((b) => b.id !== id);
    writeJson(STORAGE_KEYS.budgets, state.budgets);
    return { deleted: true };
  },

  getGoals(): { goals: Goal[] } {
    return { goals: loadState().goals };
  },

  createGoal(payload: { name: string; target_amount: number; saved_amount: number; target_date: string }): { goal: Goal } {
    const state = loadState();
    const id = state.goals.reduce((m, g) => Math.max(m, g.id), 0) + 1;
    const goal: Goal = { id, ...payload, created_at: new Date().toISOString() };
    state.goals.push(goal);
    writeJson(STORAGE_KEYS.goals, state.goals);
    return { goal };
  },

  updateGoal(id: number, payload: Partial<Goal>): { goal: Goal } {
    const state = loadState();
    const goal = state.goals.find((g) => g.id === id);
    if (!goal) throw new Error('Goal not found.');
    Object.assign(goal, payload);
    writeJson(STORAGE_KEYS.goals, state.goals);
    return { goal };
  },

  deleteGoal(id: number): { deleted: boolean } {
    const state = loadState();
    state.goals = state.goals.filter((g) => g.id !== id);
    writeJson(STORAGE_KEYS.goals, state.goals);
    return { deleted: true };
  },

  getReports(month: string): ReportsResponse {
    const state = loadState();
    const byMonth = new Map<string, { income: number; expense: number; tx_count: number }>();
    for (const t of state.transactions) {
      const m = t.date.slice(0, 7);
      const b = byMonth.get(m) ?? { income: 0, expense: 0, tx_count: 0 };
      b.tx_count++;
      if (t.type === 'income') b.income += Math.abs(t.amount);
      else if (t.type === 'expense') b.expense += Math.abs(t.amount);
      byMonth.set(m, b);
    }
    const monthlyTotals = Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([m, v]) => ({
        month: m,
        income: Number(v.income.toFixed(2)),
        expense: Number(v.expense.toFixed(2)),
        net: Number((v.income - v.expense).toFixed(2)),
        tx_count: v.tx_count,
      }));

    const merchMap = new Map<string, { merchant: string; category: Category; visits: number; total_spent: number }>();
    for (const t of state.transactions) {
      if (!t.date.startsWith(month) || t.type !== 'expense') continue;
      const key = `${t.merchant}|${t.category}`;
      const e = merchMap.get(key) ?? { merchant: t.merchant, category: t.category, visits: 0, total_spent: 0 };
      e.visits++;
      e.total_spent += Math.abs(t.amount);
      merchMap.set(key, e);
    }

    return {
      month,
      monthly_totals: monthlyTotals,
      top_merchants: Array.from(merchMap.values())
        .map((m) => ({ ...m, total_spent: Number(m.total_spent.toFixed(2)) }))
        .sort((a, b) => b.total_spent - a.total_spent)
        .slice(0, 10),
      recurring: detectRecurring(state.transactions, month),
      forecast_backtest: [{ model: '3-Month Moving Average', mae: 0, mape: 0 }],
      selected_model: '3-Month Moving Average',
    };
  },

  getInsights(month?: string): { latest: Insight | null; insights: Insight[] } {
    const state = loadState();
    if (state.transactions.length === 0) return { latest: null, insights: [] };
    const m = month || latestMonthOf(state.transactions);
    const ins = buildInsight(state.transactions, m);
    return { latest: ins, insights: [ins] };
  },

  chat(message: string, month?: string): { reply: string; source: 'local' } {
    const state = loadState();
    if (state.transactions.length === 0) {
      return {
        reply: 'No transactions are loaded yet. Please import a CSV bank statement to start analyzing your finances.',
        source: 'local',
      };
    }
    const m = month || latestMonthOf(state.transactions);
    const ins = buildInsight(state.transactions, m);
    const f = ins.facts;
    const fmt = (n: number) => `INR ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const q = message.toLowerCase().trim();

    if (/^(hi|hello|hey)\b/.test(q)) {
      return { reply: 'Hello. How may I assist you with your finances today?', source: 'local' };
    }
    if (q.includes('recurring') || q.includes('bill') || q.includes('subscription')) {
      if (f.recurring_items.length === 0) {
        return { reply: `No recurring obligations have been detected up through ${m} yet.`, source: 'local' };
      }
      const rows = f.recurring_items.map((r) => `| ${r.merchant} | ${r.category} | ${fmt(r.monthly_amount)} |`).join('\n');
      return {
        reply: `### Recurring Bills — ${m}\n\nYour recurring obligations total **${fmt(f.recurring_total)}** per month.\n\n| Merchant | Category | Amount |\n| --- | --- | ---: |\n${rows}\n\n**Key Takeaway:** Fixed recurring charges represent your baseline monthly outflow.`,
        source: 'local',
      };
    }
    if (q.includes('forecast') || q.includes('predict') || q.includes('month-end')) {
      return {
        reply: `### Month-End Forecast — ${m}\n\nActual spending to date is **${fmt(f.total_spent)}**. Projected month-end spending is **${fmt(f.predicted_month_end_spend)}**, including **${fmt(f.recurring_total)}** in recurring obligations.`,
        source: 'local',
      };
    }
    if (q.includes('anomal') || q.includes('unusual') || q.includes('flag') || q.includes('duplicate')) {
      return {
        reply:
          f.anomaly_count > 0
            ? `### Unusual Activity — ${m}\n\nI flagged **${f.anomaly_count}** unusual or duplicate transaction(s) totaling **${fmt(f.anomaly_total_amount)}**. Review them under **Transactions → Flagged only**.`
            : `### Unusual Activity — ${m}\n\nNo unusual or duplicate charges were detected in ${m}.`,
        source: 'local',
      };
    }
    if (q.includes('save') || q.includes('tip') || q.includes('reduce')) {
      const rows = ins.actions
        .map((a) => `| ${a.title} | ${a.category ?? 'General'} | ${fmt(a.estimated_monthly_savings)} |`)
        .join('\n');
      return {
        reply: `### Saving Opportunities — ${m}\n\nBased on your ${m} expense profile (**${fmt(f.total_spent)}** total), these targeted adjustments can improve cash flow.\n\n| Action | Category | Est. Monthly Savings |\n| --- | --- | ---: |\n${rows}`,
        source: 'local',
      };
    }
    const rows = f.top_categories.map((c) => `| ${c.category} | ${c.share_pct}% | ${fmt(c.spent)} |`).join('\n');
    return {
      reply: `### Spending Breakdown — ${m}\n\nTotal spending for ${m} is **${fmt(f.total_spent)}** against **${fmt(f.total_income)}** in income.\n\n| Category | Share | Amount |\n| --- | ---: | ---: |\n${rows}\n\n**Key Takeaway:** Net cash flow for ${m} stands at **${fmt(f.net_cash_flow)}**.`,
      source: 'local',
    };
  },

  getSettings(): AppSettings {
    return loadState().settings;
  },

  updateSettings(patch: Partial<{ currency: string; llm_consent: boolean }>): AppSettings {
    const state = loadState();
    Object.assign(state.settings, patch, { currency: 'INR' });
    writeJson(STORAGE_KEYS.settings, state.settings);
    return state.settings;
  },

  clearAllData(): { cleared: boolean } {
    localStorage.removeItem(STORAGE_KEYS.txs);
    localStorage.removeItem(STORAGE_KEYS.budgets);
    localStorage.removeItem(STORAGE_KEYS.goals);
    localStorage.removeItem(STORAGE_KEYS.overrides);
    return { cleared: true };
  },
};
