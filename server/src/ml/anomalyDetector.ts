import { median } from 'simple-statistics';
import type { Category, TransactionType } from '@spendwise/shared';
import { SeededIsolationForest } from './isolationForest.js';
import { normalizeMerchantKey } from './categorizer.js';

export interface AnomalyCandidate {
  id: number;
  date: string;
  description: string;
  merchant: string;
  amount: number;
  type: TransactionType;
  account: string;
  category: Category;
  anomaly_dismissed?: boolean;
}

export interface AnomalyDetectionResult {
  id: number;
  isAnomaly: boolean;
  reason: string | null;
  score: number;
  flags: Array<'duplicate_48h' | 'large_first_time' | 'robust_z' | 'isolation_forest'>;
}

function computeMad(values: number[], med: number): number {
  if (values.length === 0) return 0;
  const deviations = values.map((v) => Math.abs(v - med));
  return median(deviations);
}

function daysBetween(dateA: string, dateB: string): number {
  const msA = Date.parse(`${dateA}T00:00:00Z`);
  const msB = Date.parse(`${dateB}T00:00:00Z`);
  return Math.abs(msA - msB) / (1000 * 60 * 60 * 24);
}

export function detectAnomalies(
  transactions: AnomalyCandidate[],
  options?: { seed?: number }
): AnomalyDetectionResult[] {
  const results = new Map<number, AnomalyDetectionResult>();
  for (const tx of transactions) {
    results.set(tx.id, {
      id: tx.id,
      isAnomaly: false,
      reason: null,
      score: 0,
      flags: [],
    });
  }

  // Only inspect expenses for spending anomalies (income/transfers follow different rules)
  const expenses = transactions
    .filter((t) => t.type === 'expense' && Math.abs(t.amount) > 0)
    .slice()
    .sort((a, b) => (a.date === b.date ? a.id - b.id : a.date.localeCompare(b.date)));

  if (expenses.length === 0) {
    return transactions.map((t) => results.get(t.id)!);
  }

  // Group amounts by merchant and category
  const byMerchant = new Map<string, number[]>();
  const byCategory = new Map<string, number[]>();
  const merchantCounts = new Map<string, number>();

  for (const tx of expenses) {
    const mKey = normalizeMerchantKey(tx.merchant);
    const absAmt = Math.abs(tx.amount);
    const mArr = byMerchant.get(mKey) ?? [];
    mArr.push(absAmt);
    byMerchant.set(mKey, mArr);

    const cArr = byCategory.get(tx.category) ?? [];
    cArr.push(absAmt);
    byCategory.set(tx.category, cArr);

    merchantCounts.set(mKey, (merchantCounts.get(mKey) ?? 0) + 1);
  }

  const merchantStats = new Map<string, { med: number; mad: number; count: number }>();
  for (const [mKey, vals] of byMerchant) {
    const med = median(vals);
    const mad = computeMad(vals, med);
    merchantStats.set(mKey, { med, mad, count: vals.length });
  }

  const categoryStats = new Map<string, { med: number; mad: number; count: number }>();
  for (const [cat, vals] of byCategory) {
    const med = median(vals);
    const mad = computeMad(vals, med);
    categoryStats.set(cat, { med, mad, count: vals.length });
  }

  // 1. Duplicate charges within 48 hours (same account, merchant, and amount)
  const lastSeenBySignature = new Map<string, AnomalyCandidate>();
  for (const tx of expenses) {
    const mKey = normalizeMerchantKey(tx.merchant);
    const sig = `${tx.account}|${mKey}|${Math.round(Math.abs(tx.amount) * 100)}`;
    const prev = lastSeenBySignature.get(sig);
    if (prev && daysBetween(tx.date, prev.date) <= 2) {
      const gapDays = Math.round(daysBetween(tx.date, prev.date));
      const res = results.get(tx.id)!;
      res.isAnomaly = true;
      res.flags.push('duplicate_48h');
      res.reason =
        gapDays === 0
          ? `Possible duplicate charge: identical ${Math.abs(tx.amount).toFixed(2)} charge at ${tx.merchant} on the same day (${tx.date}).`
          : `Possible duplicate charge: identical ${Math.abs(tx.amount).toFixed(2)} charge at ${tx.merchant} within ${gapDays * 24} hours of ${prev.date}.`;
      res.score = Math.max(res.score, 0.95);
    }
    lastSeenBySignature.set(sig, tx);
  }

  // 2. Large first-time merchant & 3. Robust z-score by merchant and category
  for (const tx of expenses) {
    const res = results.get(tx.id)!;
    const absAmt = Math.abs(tx.amount);
    const mKey = normalizeMerchantKey(tx.merchant);
    const mStat = merchantStats.get(mKey)!;
    const cStat = categoryStats.get(tx.category)!;

    // Large first-time merchant
    if (mStat.count === 1 && absAmt >= Math.max(350, cStat.med * 3.5)) {
      res.isAnomaly = true;
      res.flags.push('large_first_time');
      const multiple = cStat.med > 0 ? (absAmt / cStat.med).toFixed(1) : 'multiple';
      if (!res.reason) {
        res.reason = `Large first-time merchant charge (${absAmt.toFixed(2)} at ${tx.merchant}), ${multiple}x above typical ${tx.category} spend (${cStat.med.toFixed(2)} median).`;
      }
      res.score = Math.max(res.score, 0.9);
    }

    // Merchant robust z-score (when merchant has >= 4 transactions)
    if (mStat.count >= 4) {
      const effectiveMad = Math.max(mStat.mad, mStat.med * 0.12, 5);
      const robustZ = (0.6745 * (absAmt - mStat.med)) / effectiveMad;
      if (robustZ >= 3.5 && absAmt >= Math.max(50, mStat.med * 2.4)) {
        res.isAnomaly = true;
        res.flags.push('robust_z');
        const ratio = (absAmt / Math.max(1, mStat.med)).toFixed(1);
        if (!res.reason) {
          res.reason = `Unusually high amount for ${tx.merchant}: ${absAmt.toFixed(2)} is ${ratio}x your usual ${mStat.med.toFixed(2)} median (robust z-score ${robustZ.toFixed(1)}).`;
        }
        res.score = Math.max(res.score, Math.min(0.99, 0.65 + robustZ * 0.04));
        continue;
      }
    }

    // Category robust z-score (exclude Rent/Travel fixed large items from false positives unless truly extreme)
    if (cStat.count >= 6 && tx.category !== 'Rent') {
      const effectiveCatMad = Math.max(cStat.mad, cStat.med * 0.25, 10);
      const catZ = (0.6745 * (absAmt - cStat.med)) / effectiveCatMad;
      if (catZ >= 4.2 && absAmt >= Math.max(120, cStat.med * 3.0)) {
        res.isAnomaly = true;
        res.flags.push('robust_z');
        const ratio = (absAmt / Math.max(1, cStat.med)).toFixed(1);
        if (!res.reason) {
          res.reason = `Outlier in ${tx.category}: ${absAmt.toFixed(2)} at ${tx.merchant} is ${ratio}x the category median (${cStat.med.toFixed(2)}, robust z-score ${catZ.toFixed(1)}).`;
        }
        res.score = Math.max(res.score, Math.min(0.95, 0.6 + catZ * 0.04));
      }
    }
  }

  // 4. Isolation Forest multivariate outlier detection (seeded)
  if (expenses.length >= 20) {
    const features = expenses.map((tx) => {
      const absAmt = Math.abs(tx.amount);
      const mKey = normalizeMerchantKey(tx.merchant);
      const mStat = merchantStats.get(mKey)!;
      const cStat = categoryStats.get(tx.category)!;
      const dayOfMonth = Number(tx.date.slice(8, 10)) || 15;
      return [
        Math.log1p(absAmt),
        absAmt / Math.max(1, cStat.med),
        absAmt / Math.max(1, mStat.med),
        Math.log1p(mStat.count),
        dayOfMonth / 31,
      ];
    });

    const forest = new SeededIsolationForest(100, 256, options?.seed ?? 42);
    forest.fit(features);
    const scores = forest.scoreAll(features);

    expenses.forEach((tx, idx) => {
      const isoScore = scores[idx]!;
      const absAmt = Math.abs(tx.amount);
      const mKey = normalizeMerchantKey(tx.merchant);
      const mStat = merchantStats.get(mKey)!;
      const cStat = categoryStats.get(tx.category)!;

      // Require substantive monetary size & high isolation score to avoid noisy micro-flags
      if (isoScore >= 0.68 && absAmt >= Math.max(150, cStat.med * 2.5) && tx.category !== 'Rent') {
        const res = results.get(tx.id)!;
        res.isAnomaly = true;
        if (!res.flags.includes('isolation_forest')) {
          res.flags.push('isolation_forest');
        }
        res.score = Math.max(res.score, Number(isoScore.toFixed(3)));
        if (!res.reason) {
          res.reason = `Multivariate outlier detected by Isolation Forest (score ${isoScore.toFixed(2)}): ${absAmt.toFixed(2)} at ${tx.merchant} stands out from usual amount (${mStat.med.toFixed(2)}) and frequency (${mStat.count}x).`;
        }
      }
    });
  }

  return transactions.map((t) => {
    const res = results.get(t.id)!;
    if (t.anomaly_dismissed) {
      return { ...res, isAnomaly: false };
    }
    return res;
  });
}
