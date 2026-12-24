import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { loadConfig } from '../server/src/config.js';
import { createDatabase, ensureDefaultSettings } from '../server/src/db/database.js';
import { generateSyntheticTransactions } from '../server/src/services/syntheticData.js';
import { importTransactionsFromBuffer } from '../server/src/services/transactionService.js';
import { upsertBudget, createGoal } from '../server/src/services/budgetGoalService.js';
import { generateAndStoreInsight } from '../server/src/services/insightsEngine.js';

async function main() {
  const config = loadConfig();
  const dataDir = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const now = new Date();
  const currentMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  const syntheticRows = generateSyntheticTransactions({
    seed: 20261224,
    months: 15,
    endYearMonth: currentMonth,
  });

  // 1. Write clean CSV (no ground-truth labels)
  const csvPath = path.join(dataDir, 'sample-transactions.csv');
  const csvLines = [
    'Date,Description,Amount,Account',
    ...syntheticRows.map((r) => {
      const escapedDesc = r.description.includes(',') ? `"${r.description}"` : r.description;
      return `${r.date},${escapedDesc},${r.amount.toFixed(2)},${r.account}`;
    }),
  ];
  fs.writeFileSync(csvPath, csvLines.join('\n'), 'utf8');

  // 2. Write clean XLSX (no ground-truth labels)
  const xlsxPath = path.join(dataDir, 'sample-transactions.xlsx');
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Transactions');
  sheet.addRow(['Date', 'Description', 'Amount', 'Account']);
  for (const r of syntheticRows) {
    sheet.addRow([r.date, r.description, r.amount, r.account]);
  }
  await wb.xlsx.writeFile(xlsxPath);

  // 3. Write ground-truth manifest separately for offline model evaluation
  const truthPath = path.join(dataDir, 'sample-eval-truth.json');
  fs.writeFileSync(
    truthPath,
    JSON.stringify(
      syntheticRows.map((r, i) => ({
        index: i,
        date: r.date,
        description: r.description,
        amount: r.amount,
        trueCategory: r.trueCategory,
        isTrueAnomaly: r.isTrueAnomaly,
        trueAnomalyType: r.trueAnomalyType,
      })),
      null,
      2
    ),
    'utf8'
  );

  // 4. Reset and seed SQLite database
  if (fs.existsSync(config.dbPath)) {
    fs.unlinkSync(config.dbPath);
  }
  const db = createDatabase(config.dbPath);
  ensureDefaultSettings(db, config.defaultCurrency);

  const csvBuffer = fs.readFileSync(csvPath);
  const summary = await importTransactionsFromBuffer(db, csvBuffer, 'sample-transactions.csv');

  // Seed realistic monthly budgets for the current month
  const defaultBudgets: Array<{ category: 'Groceries' | 'Dining' | 'Shopping' | 'Transport' | 'Entertainment' | 'Utilities'; limit: number }> = [
    { category: 'Groceries', limit: 600 },
    { category: 'Dining', limit: 300 },
    { category: 'Shopping', limit: 450 },
    { category: 'Transport', limit: 250 },
    { category: 'Entertainment', limit: 150 },
    { category: 'Utilities', limit: 280 },
  ];
  for (const b of defaultBudgets) {
    upsertBudget(db, { category: b.category, month: currentMonth, limit_amount: b.limit });
  }

  // Seed savings goals
  createGoal(db, {
    name: 'Emergency Fund (6 Months)',
    target_amount: 15000,
    saved_amount: 9400,
    target_date: `${now.getUTCFullYear() + 1}-09-01`,
  });
  createGoal(db, {
    name: 'Summer Vacation',
    target_amount: 3200,
    saved_amount: 1850,
    target_date: `${now.getUTCFullYear() + 1}-06-15`,
  });
  createGoal(db, {
    name: 'Laptop Upgrade',
    target_amount: 1800,
    saved_amount: 1320,
    target_date: `${now.getUTCFullYear() + 1}-03-01`,
  });

  await generateAndStoreInsight(db, currentMonth, config.defaultCurrency, { useLlm: false });
  db.close();

  console.log(`Seeded SpendWise AI database at ${config.dbPath}`);
  console.log(
    `Imported ${summary.imported_count} transactions, detected ${summary.anomalies_detected} anomalies.`
  );
  console.log(`Sample CSV written to ${csvPath}`);
  console.log(`Sample XLSX written to ${xlsxPath}`);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
