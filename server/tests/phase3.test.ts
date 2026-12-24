import { describe, it, expect } from 'vitest';
import { detectAnomalies, type AnomalyCandidate } from '../src/ml/anomalyDetector.js';
import { detectRecurringMerchants, forecastSpending } from '../src/ml/forecaster.js';
import { computeAnomalyMetrics } from '../src/ml/metrics.js';
import { generateSyntheticTransactions } from '../src/services/syntheticData.js';

describe('Phase 3: Forecasting and anomaly detection', () => {
  it('separates recurring fixed charges and runs leak-free rolling backtest', () => {
    const synth = generateSyntheticTransactions({ seed: 20261224, months: 15, endYearMonth: '2026-12' });
    const txs = synth.map((r) => ({
      date: r.date,
      merchant: r.description,
      amount: r.amount,
      type: r.trueType,
      category: r.trueCategory,
    }));

    const recurring = detectRecurringMerchants(txs, '2026-12');
    const recurringNames = recurring.map((r) => r.merchantLabel.toLowerCase());
    expect(recurringNames.some((n) => n.includes('oakwood'))).toBe(true);
    expect(recurringNames.some((n) => n.includes('netflix'))).toBe(true);

    const forecast = forecastSpending(txs, { targetMonth: '2026-12' });
    expect(forecast.months_of_history).toBe(14);
    expect(forecast.confidence).toBe('high');
    expect(forecast.backtest_comparison.length).toBe(3);
    expect(forecast.month_end_predicted).toBeGreaterThanOrEqual(forecast.actual_to_date);
    expect(forecast.next_month_low).toBeLessThanOrEqual(forecast.next_month_predicted);
    expect(forecast.next_month_high).toBeGreaterThanOrEqual(forecast.next_month_predicted);
    expect(forecast.cash_flow_series.some((p) => p.is_forecast)).toBe(true);

    // Ensure future data after targetMonth does NOT alter targetMonth forecast
    const withFutureLeak = [
      ...txs,
      {
        date: '2027-02-15',
        merchant: 'HUGE FUTURE PURCHASE',
        amount: -99999,
        type: 'expense' as const,
        category: 'Shopping' as const,
      },
    ];
    const forecastWithFuture = forecastSpending(withFutureLeak, { targetMonth: '2026-12' });
    expect(forecastWithFuture.month_end_predicted).toBe(forecast.month_end_predicted);
    expect(forecastWithFuture.next_month_predicted).toBe(forecast.next_month_predicted);
  });

  it('falls back to simple average with low confidence when < 3 completed months exist', () => {
    const shortTxs = [
      { date: '2026-10-05', merchant: 'Rent', amount: -1500, type: 'expense' as const, category: 'Rent' as const },
      { date: '2026-10-12', merchant: 'Grocery', amount: -200, type: 'expense' as const, category: 'Groceries' as const },
      { date: '2026-11-05', merchant: 'Rent', amount: -1500, type: 'expense' as const, category: 'Rent' as const },
      { date: '2026-11-12', merchant: 'Grocery', amount: -220, type: 'expense' as const, category: 'Groceries' as const },
      { date: '2026-12-05', merchant: 'Rent', amount: -1500, type: 'expense' as const, category: 'Rent' as const },
    ];

    const forecast = forecastSpending(shortTxs, { targetMonth: '2026-12' });
    expect(forecast.months_of_history).toBe(2);
    expect(forecast.confidence).toBe('low');
    expect(forecast.selected_model).toBe('3-Month Moving Average');
    expect(forecast.confidence_note.toLowerCase()).toContain('low confidence');
  });

  it('flags 48h duplicates, large first-time merchants, and merchant outliers with plain reasons', () => {
    const synth = generateSyntheticTransactions({ seed: 20261224, months: 15, endYearMonth: '2026-12' });
    const candidates: AnomalyCandidate[] = synth.map((r, idx) => ({
      id: idx + 1,
      date: r.date,
      description: r.description,
      merchant: r.description,
      amount: r.amount,
      type: r.trueType,
      account: r.account,
      category: r.trueCategory,
      anomaly_dismissed: false,
    }));

    const results = detectAnomalies(candidates);
    const yTrue = synth.map((r) => r.isTrueAnomaly);
    const yPred = results.map((r) => r.isAnomaly);

    const metrics = computeAnomalyMetrics(yTrue, yPred);
    expect(metrics.recall).toBeGreaterThanOrEqual(0.75);
    expect(metrics.precision).toBeGreaterThanOrEqual(0.6);

    const flagged = results.filter((r) => r.isAnomaly);
    expect(flagged.every((f) => typeof f.reason === 'string' && f.reason.length > 10)).toBe(true);

    // Dismissing an anomaly clears its active flag
    const dismissedCandidates = candidates.map((c) =>
      c.id === flagged[0]!.id ? { ...c, anomaly_dismissed: true } : c
    );
    const afterDismiss = detectAnomalies(dismissedCandidates);
    expect(afterDismiss.find((r) => r.id === flagged[0]!.id)!.isAnomaly).toBe(false);
  });
});
