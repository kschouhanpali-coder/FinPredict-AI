import type {
  Category,
  ColumnMapping,
  ImportSummary,
  Transaction,
} from '@spendwise/shared';
import type { DB } from '../db/database.js';
import type { LlmClient } from '../llm/client.js';
import { detectAnomalies, type AnomalyCandidate } from '../ml/anomalyDetector.js';
import { normalizeMerchantKey, TransactionCategorizer } from '../ml/categorizer.js';
import { parseTransactionFile } from './importParser.js';

interface RawTxRow {
  id: number;
  date: string;
  description: string;
  merchant: string;
  amount: number;
  type: 'expense' | 'income' | 'transfer';
  account: string;
  category: Category;
  confidence: number;
  categorization_source: Transaction['categorization_source'];
  is_anomaly: number;
  anomaly_reason: string | null;
  anomaly_dismissed: number;
  import_batch_id: number | null;
  created_at: string;
}

function mapTransactionRow(r: RawTxRow): Transaction {
  return {
    ...r,
    is_anomaly: r.is_anomaly === 1,
    anomaly_dismissed: r.anomaly_dismissed === 1,
  };
}

export function getSetting(db: DB, key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? fallback;
}

export function setSetting(db: DB, key: string, value: string): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, value);
}

export function rerunAnomalyDetection(db: DB): number {
  const all = db
    .prepare(
      `SELECT id, date, description, merchant, amount, type, account, category, anomaly_dismissed
       FROM transactions
       ORDER BY date ASC, id ASC`
    )
    .all() as Array<{
    id: number;
    date: string;
    description: string;
    merchant: string;
    amount: number;
    type: 'expense' | 'income' | 'transfer';
    account: string;
    category: Category;
    anomaly_dismissed: number;
  }>;

  const candidates: AnomalyCandidate[] = all.map((r) => ({
    ...r,
    anomaly_dismissed: r.anomaly_dismissed === 1,
  }));

  const detected = detectAnomalies(candidates);
  const updateStmt = db.prepare(
    'UPDATE transactions SET is_anomaly = ?, anomaly_reason = ? WHERE id = ?'
  );

  let count = 0;
  const tx = db.transaction(() => {
    for (const d of detected) {
      updateStmt.run(d.isAnomaly ? 1 : 0, d.reason, d.id);
      if (d.isAnomaly) count++;
    }
  });
  tx();

  return count;
}

export async function importTransactionsFromBuffer(
  db: DB,
  buffer: Buffer,
  filename: string,
  options?: {
    mapping?: ColumnMapping;
    llmClient?: LlmClient;
    categorizer?: TransactionCategorizer;
  }
): Promise<ImportSummary> {
  const parsed = await parseTransactionFile(buffer, filename, options?.mapping);
  const categorizer = options?.categorizer ?? new TransactionCategorizer();
  categorizer.loadOverridesFromDb(db);

  const llmConsent = getSetting(db, 'llm_consent', 'false') === 'true';

  // Deduplicate strictly against previously imported transactions (cross-file),
  // preserving intra-file duplicates because each duplicate in a single file has its own sequence hash.
  const checkExisting = db.prepare('SELECT 1 FROM transactions WHERE import_hash = ? LIMIT 1');

  const rowsToInsert: Array<{
    date: string;
    description: string;
    merchant: string;
    amount: number;
    type: 'expense' | 'income' | 'transfer';
    account: string;
    category: Category;
    confidence: number;
    source: string;
    importHash: string;
  }> = [];

  let skippedDuplicates = 0;

  for (const row of parsed.rows) {
    const exists = checkExisting.get(row.importHash);
    if (exists) {
      skippedDuplicates++;
      continue;
    }

    const cat = await categorizer.categorize(
      {
        description: row.description,
        merchant: row.merchant,
        type: row.type,
        amount: row.amount,
      },
      { llmClient: options?.llmClient, llmConsent }
    );

    rowsToInsert.push({
      date: row.date,
      description: row.description,
      merchant: row.merchant,
      amount: row.amount,
      type: row.type,
      account: row.account,
      category: cat.category,
      confidence: cat.confidence,
      source: cat.source,
      importHash: row.importHash,
    });
  }

  const batchInfo = db
    .prepare(
      'INSERT INTO import_batches (filename, imported_count, skipped_duplicates) VALUES (?, ?, ?)'
    )
    .run(filename, rowsToInsert.length, skippedDuplicates);
  const batchId = Number(batchInfo.lastInsertRowid);

  const insertStmt = db.prepare(`
    INSERT INTO transactions (
      date, description, merchant, amount, type, account,
      category, confidence, categorization_source, import_hash, import_batch_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertAll = db.transaction(() => {
    for (const r of rowsToInsert) {
      insertStmt.run(
        r.date,
        r.description,
        r.merchant,
        r.amount,
        r.type,
        r.account,
        r.category,
        r.confidence,
        r.source,
        r.importHash,
        batchId
      );
    }
  });
  insertAll();

  const anomaliesDetected = rerunAnomalyDetection(db);

  return {
    batch_id: batchId,
    filename,
    total_rows: parsed.rows.length + parsed.errors.length,
    imported_count: rowsToInsert.length,
    skipped_duplicates: skippedDuplicates,
    anomalies_detected: anomaliesDetected,
    errors: parsed.errors,
  };
}

export function queryTransactions(
  db: DB,
  filters: {
    month?: string;
    startDate?: string;
    endDate?: string;
    category?: Category;
    account?: string;
    search?: string;
    anomaliesOnly?: boolean;
    limit?: number;
    offset?: number;
  }
): { transactions: Transaction[]; total: number } {
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.month) {
    where.push("substr(date, 1, 7) = ?");
    params.push(filters.month);
  }
  if (filters.startDate) {
    where.push('date >= ?');
    params.push(filters.startDate);
  }
  if (filters.endDate) {
    where.push('date <= ?');
    params.push(filters.endDate);
  }
  if (filters.category) {
    where.push('category = ?');
    params.push(filters.category);
  }
  if (filters.account && filters.account !== 'all') {
    where.push('account = ?');
    params.push(filters.account);
  }
  if (filters.search) {
    where.push('(LOWER(description) LIKE ? OR LOWER(merchant) LIKE ?)');
    const q = `%${filters.search.toLowerCase()}%`;
    params.push(q, q);
  }
  if (filters.anomaliesOnly) {
    where.push('is_anomaly = 1 AND anomaly_dismissed = 0');
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM transactions ${whereSql}`)
    .get(...params) as { cnt: number };

  const limit = filters.limit ?? 200;
  const offset = filters.offset ?? 0;

  const rows = db
    .prepare(
      `SELECT id, date, description, merchant, amount, type, account, category, confidence,
              categorization_source, is_anomaly, anomaly_reason, anomaly_dismissed,
              import_batch_id, created_at
       FROM transactions
       ${whereSql}
       ORDER BY date DESC, id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as RawTxRow[];

  return {
    transactions: rows.map(mapTransactionRow),
    total: totalRow.cnt,
  };
}

export function updateTransactionCategory(
  db: DB,
  txId: number,
  category: Category,
  applyToMerchant: boolean,
  categorizer: TransactionCategorizer
): Transaction | null {
  const existing = db
    .prepare('SELECT id, merchant FROM transactions WHERE id = ?')
    .get(txId) as { id: number; merchant: string } | undefined;

  if (!existing) return null;

  if (applyToMerchant) {
    categorizer.setOverride(db, existing.merchant, category);
    const merchantKey = normalizeMerchantKey(existing.merchant);
    db.prepare(
      `UPDATE transactions
       SET category = ?, confidence = 1.0, categorization_source = 'override'
       WHERE LOWER(TRIM(merchant)) = ?`
    ).run(category, merchantKey);
  } else {
    db.prepare(
      `UPDATE transactions
       SET category = ?, confidence = 1.0, categorization_source = 'override'
       WHERE id = ?`
    ).run(category, txId);
  }

  rerunAnomalyDetection(db);

  const updated = db
    .prepare(
      `SELECT id, date, description, merchant, amount, type, account, category, confidence,
              categorization_source, is_anomaly, anomaly_reason, anomaly_dismissed,
              import_batch_id, created_at
       FROM transactions WHERE id = ?`
    )
    .get(txId) as RawTxRow;

  return mapTransactionRow(updated);
}

export function setAnomalyDismissed(
  db: DB,
  txId: number,
  dismissed: boolean
): Transaction | null {
  const existing = db.prepare('SELECT id FROM transactions WHERE id = ?').get(txId);
  if (!existing) return null;

  db.prepare(
    'UPDATE transactions SET anomaly_dismissed = ?, is_anomaly = CASE WHEN ? = 1 THEN 0 ELSE is_anomaly END WHERE id = ?'
  ).run(dismissed ? 1 : 0, dismissed ? 1 : 0, txId);

  if (!dismissed) {
    rerunAnomalyDetection(db);
  }

  const row = db
    .prepare(
      `SELECT id, date, description, merchant, amount, type, account, category, confidence,
              categorization_source, is_anomaly, anomaly_reason, anomaly_dismissed,
              import_batch_id, created_at
       FROM transactions WHERE id = ?`
    )
    .get(txId) as RawTxRow;

  return mapTransactionRow(row);
}
