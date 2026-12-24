import { computeClassificationMetrics, computeAnomalyMetrics } from './metrics.js';
import { TransactionCategorizer } from './categorizer.js';
import { detectAnomalies } from './anomalyDetector.js';
import { forecastSpending } from './forecaster.js';
import { generateSyntheticTransactions } from '../services/syntheticData.js';
import { extractMerchant } from '../services/importParser.js';

async function main() {
  const synth = generateSyntheticTransactions({
    seed: 20261224,
    months: 15,
    endYearMonth: '2026-12',
  });

  // 1. Categorization evaluation (held-out last 30% of transactions)
  const splitIdx = Math.floor(synth.length * 0.7);
  const heldOut = synth.slice(splitIdx);
  const categorizer = new TransactionCategorizer();

  const yTrueCat: string[] = [];
  const yPredCat: string[] = [];
  const predictedCategories: Array<{ idx: number; category: ReturnType<typeof categorizer.classifyWithClassifier>['category'] }> = [];

  for (let i = 0; i < synth.length; i++) {
    const row = synth[i]!;
    const merchant = extractMerchant(row.description);
    const res = await categorizer.categorize(
      {
        description: row.description,
        merchant,
        type: row.trueType,
        amount: row.amount,
      },
      { skipLlm: true }
    );
    predictedCategories.push({ idx: i, category: res.category });
    if (i >= splitIdx) {
      yTrueCat.push(row.trueCategory);
      yPredCat.push(res.category);
    }
  }

  const catMetrics = computeClassificationMetrics(yTrueCat, yPredCat);

  // 2. Forecasting rolling backtest (strictly no future leakage)
  const txInputs = synth.map((r, i) => ({
    date: r.date,
    merchant: extractMerchant(r.description),
    amount: r.amount,
    type: r.trueType,
    category: predictedCategories[i]!.category,
  }));
  const forecast = forecastSpending(txInputs, { targetMonth: '2026-12' });

  // 3. Anomaly precision & recall against planted labels (labels never passed to detector)
  const anomalyInputs = synth.map((r, i) => ({
    id: i + 1,
    date: r.date,
    description: r.description,
    merchant: extractMerchant(r.description),
    amount: r.amount,
    type: r.trueType,
    account: r.account,
    category: predictedCategories[i]!.category,
  }));
  const anomalyPreds = detectAnomalies(anomalyInputs);
  const anomalyMetrics = computeAnomalyMetrics(
    synth.map((r) => r.isTrueAnomaly),
    anomalyPreds.map((p) => p.isAnomaly)
  );

  console.log('\n=== FinPredict AI Model Evaluation Report (15-month seeded synthetic dataset) ===\n');
  console.log(`Dataset size: ${synth.length} transactions (${heldOut.length} held-out for categorization)`);
  console.log('\n1) Auto-Categorization (Held-Out 30%):');
  console.log(`   Macro F1 : ${catMetrics.macroF1} (target >= 0.85)`);
  console.log(`   Accuracy : ${catMetrics.accuracy}`);

  console.log('\n2) Spending Forecast (Expanding-Window Rolling Backtest on Variable Spend):');
  console.log(`   Selected Model : ${forecast.selected_model}`);
  console.log(`   Confidence     : ${forecast.confidence} (${forecast.months_of_history} completed months)`);
  for (const m of forecast.backtest_comparison) {
    console.log(`   - ${m.model.padEnd(28)} MAE: $${m.mae.toFixed(2).padStart(7)} | MAPE: ${m.mape.toFixed(2)}%`);
  }

  console.log('\n3) Anomaly Detection (Planted Anomalies):');
  console.log(`   Precision : ${anomalyMetrics.precision} (TP=${anomalyMetrics.tp}, FP=${anomalyMetrics.fp})`);
  console.log(`   Recall    : ${anomalyMetrics.recall} (FN=${anomalyMetrics.fn})`);
  console.log(`   F1 Score  : ${anomalyMetrics.f1}`);
  console.log('\nNote: Synthetic-data evaluation scores overstate real-world accuracy on noisy bank feeds.\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
