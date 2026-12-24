import { linearRegression, linearRegressionLine, median, standardDeviation } from 'simple-statistics';
import {
  EXPENSE_CATEGORIES,
  type BacktestMetric,
  type Category,
  type ForecastCategoryPoint,
  type ForecastResult,
  type TransactionType,
} from '@spendwise/shared';
import { normalizeMerchantKey } from './categorizer.js';

export interface ForecastTxInput {
  date: string;
  merchant: string;
  amount: number;
  type: TransactionType;
  category: Category;
}

export interface RecurringMerchant {
  merchantKey: string;
  merchantLabel: string;
  category: Category;
  monthlyAmount: number;
  typicalDay: number;
  monthsSeen: string[];
}

function addMonths(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split('-');
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function daysInYearMonth(ym: string): number {
  const [yStr, mStr] = ym.split('-');
  return new Date(Date.UTC(Number(yStr), Number(mStr), 0)).getUTCDate();
}

function mean(vals: number[]): number {
  if (vals.length === 0) return 0;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export function detectRecurringMerchants(
  transactions: ForecastTxInput[],
  referenceMonth?: string
): RecurringMerchant[] {
  const expenses = transactions.filter(
    (t) =>
      t.type === 'expense' &&
      t.category !== 'Income' &&
      t.category !== 'Transfers' &&
      (!referenceMonth || t.date.slice(0, 7) <= referenceMonth)
  );

  const byMerchant = new Map<
    string,
    { label: string; category: Category; entries: Array<{ ym: string; day: number; amount: number }> }
  >();

  for (const tx of expenses) {
    const key = normalizeMerchantKey(tx.merchant);
    const entry = byMerchant.get(key) ?? {
      label: tx.merchant,
      category: tx.category,
      entries: [],
    };
    entry.entries.push({
      ym: tx.date.slice(0, 7),
      day: Number(tx.date.slice(8, 10)) || 1,
      amount: Math.abs(tx.amount),
    });
    byMerchant.set(key, entry);
  }

  const recurring: RecurringMerchant[] = [];

  for (const [key, data] of byMerchant) {
    // Group by month so multiple charges in a month don't masquerade as recurring unless consistent across months
    const monthTotals = new Map<string, number>();
    const days: number[] = [];
    for (const e of data.entries) {
      monthTotals.set(e.ym, (monthTotals.get(e.ym) ?? 0) + e.amount);
      days.push(e.day);
    }

    const monthsSeen = Array.from(monthTotals.keys()).sort();
    if (monthsSeen.length < 2) continue;

    // Require at most ~1-2 charges per month and low amount variance across months
    const monthlyAmounts = monthsSeen.map((m) => monthTotals.get(m)!);
    const avgAmt = mean(monthlyAmounts);
    const stdAmt = monthlyAmounts.length > 1 ? standardDeviation(monthlyAmounts) : 0;
    const cv = avgAmt > 0 ? stdAmt / avgAmt : 1;

    // Day-of-month consistency (handles wrap-around loosely via standard deviation <= 5)
    const dayStd = days.length > 1 ? standardDeviation(days) : 0;
    const avgChargesPerMonth = data.entries.length / monthsSeen.length;

    const isKnownRecurringCategory =
      data.category === 'Rent' || data.category === 'Subscriptions' || data.category === 'Utilities';

    if (avgChargesPerMonth <= 1.5 && cv <= (isKnownRecurringCategory ? 0.25 : 0.12) && dayStd <= 5) {
      recurring.push({
        merchantKey: key,
        merchantLabel: data.label,
        category: data.category,
        monthlyAmount: Number(median(monthlyAmounts).toFixed(2)),
        typicalDay: Math.round(median(days)),
        monthsSeen,
      });
    }
  }

  return recurring.sort((a, b) => b.monthlyAmount - a.monthlyAmount);
}

function predictThreeMonthAverage(history: number[]): number {
  if (history.length === 0) return 0;
  const tail = history.slice(-3);
  return Math.max(0, mean(tail));
}

function predictLinearRegression(history: number[]): number {
  if (history.length < 2) return predictThreeMonthAverage(history);
  const pairs: Array<[number, number]> = history.map((v, idx) => [idx, v]);
  const line = linearRegressionLine(linearRegression(pairs));
  return Math.max(0, line(history.length));
}

function predictHoltExponential(history: number[], alpha = 0.45, beta = 0.15): number {
  if (history.length === 0) return 0;
  if (history.length === 1) return Math.max(0, history[0]!);
  let level = history[0]!;
  let trend = history[1]! - history[0]!;
  for (let i = 1; i < history.length; i++) {
    const val = history[i]!;
    const prevLevel = level;
    level = alpha * val + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
  }
  return Math.max(0, level + trend);
}

type ModelFn = (history: number[]) => number;

const CANDIDATE_MODELS: Array<{ name: string; fn: ModelFn }> = [
  { name: '3-Month Moving Average', fn: predictThreeMonthAverage },
  { name: 'Linear Regression', fn: predictLinearRegression },
  { name: 'Holt Exponential Smoothing', fn: predictHoltExponential },
];

export function runRollingBacktest(series: number[]): {
  selectedModel: string;
  metrics: BacktestMetric[];
  residualStd: number;
} {
  // Need at least 4 completed months so we have >=3 training months for at least 1 test month
  if (series.length < 4) {
    const avg = predictThreeMonthAverage(series);
    const std = series.length >= 2 ? standardDeviation(series) : avg * 0.25;
    return {
      selectedModel: '3-Month Moving Average',
      metrics: [{ model: '3-Month Moving Average', mae: 0, mape: 0 }],
      residualStd: Math.max(std, avg * 0.15),
    };
  }

  const metrics: BacktestMetric[] = [];
  const residualsByModel = new Map<string, number[]>();

  for (const candidate of CANDIDATE_MODELS) {
    const absErrors: number[] = [];
    const pctErrors: number[] = [];
    const residuals: number[] = [];

    // Strictly expanding window: predict month t using ONLY indices 0..t-1 (zero leakage!)
    for (let t = 3; t < series.length; t++) {
      const trainSlice = series.slice(0, t);
      const actual = series[t]!;
      const pred = candidate.fn(trainSlice);
      const err = actual - pred;
      residuals.push(err);
      absErrors.push(Math.abs(err));
      if (actual > 1e-6) {
        pctErrors.push(Math.abs(err) / actual);
      }
    }

    const mae = Number(mean(absErrors).toFixed(2));
    const mape = Number((mean(pctErrors) * 100).toFixed(2));
    metrics.push({ model: candidate.name, mae, mape });
    residualsByModel.set(candidate.name, residuals);
  }

  const baseline = metrics.find((m) => m.model === '3-Month Moving Average')!;
  let best = baseline;

  // Keep alternative model ONLY if it achieves strictly lower MAE than the 3-month average baseline
  for (const m of metrics) {
    if (m.model !== baseline.model && m.mae < baseline.mae) {
      if (m.mae < best.mae) best = m;
    }
  }

  const chosenResiduals = residualsByModel.get(best.model) ?? [];
  const residualStd =
    chosenResiduals.length >= 2
      ? standardDeviation(chosenResiduals)
      : Math.max(best.mae * 1.25, mean(series) * 0.1);

  return {
    selectedModel: best.model,
    metrics,
    residualStd,
  };
}

export function forecastSpending(
  transactions: ForecastTxInput[],
  options?: { targetMonth?: string; referenceDate?: string }
): ForecastResult {
  const allDates = transactions.map((t) => t.date).sort();
  const latestDate = options?.referenceDate || allDates[allDates.length - 1] || new Date().toISOString().slice(0, 10);
  const currentMonth = options?.targetMonth || latestDate.slice(0, 7);
  const nextMonth = addMonths(currentMonth, 1);

  // Exclude transactions after currentMonth so no future data leaks into forecasts
  const visible = transactions.filter((t) => t.date.slice(0, 7) <= currentMonth);
  const monthSet = new Set(visible.map((t) => t.date.slice(0, 7)));
  const monthsSorted = Array.from(monthSet).sort();

  const completedMonths = monthsSorted.filter((m) => m < currentMonth);
  const monthsOfHistory = completedMonths.length;

  const recurringMerchants = detectRecurringMerchants(visible, currentMonth);
  const recurringKeys = new Set(recurringMerchants.map((r) => r.merchantKey));
  const recurringTotal = Number(
    recurringMerchants.reduce((acc, r) => acc + r.monthlyAmount, 0).toFixed(2)
  );

  // Build monthly aggregates for completed months
  const monthlyExpense = new Map<string, number>();
  const monthlyIncome = new Map<string, number>();
  const monthlyVariableExpense = new Map<string, number>();

  for (const m of monthsSorted) {
    monthlyExpense.set(m, 0);
    monthlyIncome.set(m, 0);
    monthlyVariableExpense.set(m, 0);
  }

  for (const tx of visible) {
    const ym = tx.date.slice(0, 7);
    if (tx.type === 'income') {
      monthlyIncome.set(ym, (monthlyIncome.get(ym) ?? 0) + Math.abs(tx.amount));
    } else if (tx.type === 'expense') {
      const absAmt = Math.abs(tx.amount);
      monthlyExpense.set(ym, (monthlyExpense.get(ym) ?? 0) + absAmt);
      if (!recurringKeys.has(normalizeMerchantKey(tx.merchant))) {
        monthlyVariableExpense.set(ym, (monthlyVariableExpense.get(ym) ?? 0) + absAmt);
      }
    }
  }

  const completedVariableSeries = completedMonths.map((m) => monthlyVariableExpense.get(m) ?? 0);
  const completedIncomeSeries = completedMonths.map((m) => monthlyIncome.get(m) ?? 0);

  const backtest = runRollingBacktest(completedVariableSeries);
  const modelFn =
    CANDIDATE_MODELS.find((c) => c.name === backtest.selectedModel)?.fn ?? predictThreeMonthAverage;

  const lowHistory = monthsOfHistory < 3;
  const confidence: 'low' | 'medium' | 'high' = lowHistory
    ? 'low'
    : monthsOfHistory >= 9
      ? 'high'
      : 'medium';
  const confidenceNote = lowHistory
    ? 'Low confidence: fewer than 3 completed months of history; falling back to simple average.'
    : `Selected "${backtest.selectedModel}" via expanding-window rolling backtest across ${monthsOfHistory} completed months.`;

  // Next month prediction = fixed recurring + model variable prediction
  const variablePredNext = lowHistory
    ? predictThreeMonthAverage(
        completedVariableSeries.length > 0
          ? completedVariableSeries
          : [monthlyVariableExpense.get(currentMonth) ?? 0]
      )
    : modelFn(completedVariableSeries);

  const nextMonthPredicted = Number((recurringTotal + variablePredNext).toFixed(2));
  const margin = Math.max(backtest.residualStd * 1.28, nextMonthPredicted * (lowHistory ? 0.25 : 0.08));
  const nextMonthLow = Number(Math.max(recurringTotal * 0.9, nextMonthPredicted - margin).toFixed(2));
  const nextMonthHigh = Number((nextMonthPredicted + margin).toFixed(2));

  // Current month month-end prediction:
  const currentMonthTxs = visible.filter((t) => t.date.slice(0, 7) === currentMonth);
  const actualToDate = Number(
    currentMonthTxs
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + Math.abs(t.amount), 0)
      .toFixed(2)
  );

  // Determine which recurring merchants already posted in currentMonth
  const postedRecurringKeys = new Set(
    currentMonthTxs
      .filter((t) => t.type === 'expense' && recurringKeys.has(normalizeMerchantKey(t.merchant)))
      .map((t) => normalizeMerchantKey(t.merchant))
  );
  const remainingRecurring = recurringMerchants
    .filter((r) => !postedRecurringKeys.has(r.merchantKey))
    .reduce((acc, r) => acc + r.monthlyAmount, 0);

  const currentVarActual = currentMonthTxs
    .filter((t) => t.type === 'expense' && !recurringKeys.has(normalizeMerchantKey(t.merchant)))
    .reduce((acc, t) => acc + Math.abs(t.amount), 0);

  // Progress through currentMonth
  const currentMonthDates = currentMonthTxs.map((t) => Number(t.date.slice(8, 10)) || 1);
  const maxDayObserved = currentMonthDates.length > 0 ? Math.max(...currentMonthDates) : 15;
  const totalDays = daysInYearMonth(currentMonth);
  const remainingFraction = Math.max(0, (totalDays - maxDayObserved) / totalDays);

  // Blend model variable forecast for remaining days with observed variable spend
  const remainingVariable =
    completedVariableSeries.length > 0
      ? variablePredNext * remainingFraction
      : currentVarActual * (remainingFraction / Math.max(0.1, 1 - remainingFraction));

  const monthEndPredicted = Number(
    Math.max(actualToDate, actualToDate + remainingRecurring + remainingVariable).toFixed(2)
  );
  const currentMargin = Math.max(
    margin * Math.max(0.25, remainingFraction),
    monthEndPredicted * 0.04
  );
  const monthEndLow = Number(Math.max(actualToDate, monthEndPredicted - currentMargin).toFixed(2));
  const monthEndHigh = Number((monthEndPredicted + currentMargin).toFixed(2));

  // Per-category forecasts
  const byCategory: ForecastCategoryPoint[] = [];
  for (const cat of EXPENSE_CATEGORIES) {
    const catRecurring = recurringMerchants
      .filter((r) => r.category === cat)
      .reduce((acc, r) => acc + r.monthlyAmount, 0);

    const catCompletedVar = completedMonths.map((m) =>
      visible
        .filter(
          (t) =>
            t.date.slice(0, 7) === m &&
            t.type === 'expense' &&
            t.category === cat &&
            !recurringKeys.has(normalizeMerchantKey(t.merchant))
        )
        .reduce((acc, t) => acc + Math.abs(t.amount), 0)
    );

    const catActual = currentMonthTxs
      .filter((t) => t.type === 'expense' && t.category === cat)
      .reduce((acc, t) => acc + Math.abs(t.amount), 0);

    const catBacktest = runRollingBacktest(catCompletedVar);
    const catModelFn =
      CANDIDATE_MODELS.find((c) => c.name === catBacktest.selectedModel)?.fn ??
      predictThreeMonthAverage;
    const catVarPred = lowHistory
      ? predictThreeMonthAverage(catCompletedVar.length > 0 ? catCompletedVar : [catActual])
      : catModelFn(catCompletedVar);

    const catNext = Number((catRecurring + catVarPred).toFixed(2));
    const catRemainingRec = recurringMerchants
      .filter((r) => r.category === cat && !postedRecurringKeys.has(r.merchantKey))
      .reduce((acc, r) => acc + r.monthlyAmount, 0);

    const catMonthEnd = Number(
      Math.max(catActual, catActual + catRemainingRec + catVarPred * remainingFraction).toFixed(2)
    );
    const catBand = Math.max(catBacktest.residualStd, catNext * 0.12);

    if (catActual > 0 || catNext > 0) {
      byCategory.push({
        category: cat,
        actual_to_date: Number(catActual.toFixed(2)),
        predicted_month_end: catMonthEnd,
        next_month: catNext,
        low: Number(Math.max(0, catNext - catBand).toFixed(2)),
        high: Number((catNext + catBand).toFixed(2)),
        recurring_amount: Number(catRecurring.toFixed(2)),
        variable_amount: Number(catVarPred.toFixed(2)),
        model_used: lowHistory ? '3-Month Moving Average' : catBacktest.selectedModel,
        confidence,
      });
    }
  }

  byCategory.sort((a, b) => b.next_month - a.next_month);

  // Cash flow series: last 6 completed months + current month (if partial/forecast) + nextMonth forecast
  const predictedIncome = Number(predictThreeMonthAverage(completedIncomeSeries).toFixed(2));
  const recentHistoryMonths = completedMonths.slice(-6);
  const cashFlowSeries: ForecastResult['cash_flow_series'] = recentHistoryMonths.map((m) => {
    const inc = Number((monthlyIncome.get(m) ?? 0).toFixed(2));
    const exp = Number((monthlyExpense.get(m) ?? 0).toFixed(2));
    return {
      month: m,
      income: inc,
      expense: exp,
      net: Number((inc - exp).toFixed(2)),
      is_forecast: false,
    };
  });

  const currentIncomeActual = Number((monthlyIncome.get(currentMonth) ?? 0).toFixed(2));
  const currentExpectedIncome = Math.max(currentIncomeActual, predictedIncome);
  cashFlowSeries.push({
    month: currentMonth,
    income: Number(currentExpectedIncome.toFixed(2)),
    expense: monthEndPredicted,
    net: Number((currentExpectedIncome - monthEndPredicted).toFixed(2)),
    is_forecast: true,
  });
  cashFlowSeries.push({
    month: nextMonth,
    income: predictedIncome,
    expense: nextMonthPredicted,
    net: Number((predictedIncome - nextMonthPredicted).toFixed(2)),
    is_forecast: true,
  });

  return {
    current_month: currentMonth,
    next_month: nextMonth,
    months_of_history: monthsOfHistory,
    confidence,
    confidence_note: confidenceNote,
    actual_to_date: actualToDate,
    month_end_predicted: monthEndPredicted,
    month_end_low: monthEndLow,
    month_end_high: monthEndHigh,
    next_month_predicted: nextMonthPredicted,
    next_month_low: nextMonthLow,
    next_month_high: nextMonthHigh,
    recurring_total: recurringTotal,
    variable_predicted_next_month: Number(variablePredNext.toFixed(2)),
    selected_model: lowHistory ? '3-Month Moving Average' : backtest.selectedModel,
    backtest_comparison: backtest.metrics,
    by_category: byCategory,
    cash_flow_series: cashFlowSeries,
  };
}
