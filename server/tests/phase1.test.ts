import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { createDatabase, ensureDefaultSettings } from '../src/db/database.js';
import { maskAccountNumber, maskDigitsInText } from '../src/db/masking.js';
import {
  parseDateString,
  parseNumericAmount,
  parseTransactionFile,
} from '../src/services/importParser.js';
import { generateSyntheticTransactions } from '../src/services/syntheticData.js';

describe('Phase 1: Database, masking, parsing, and synthetic data', () => {
  it('masks account numbers and long digit strings', () => {
    expect(maskAccountNumber('1234567890124821')).toBe('****4821');
    expect(maskAccountNumber('Checking 4821')).toBe('Checking ****4821');
    expect(maskAccountNumber('****9914')).toBe('****9914');
    expect(maskDigitsInText('CARD 4111222233334444 PURCHASE')).toBe('CARD ****4444 PURCHASE');
  });

  it('creates SQLite tables and default settings in memory', () => {
    const db = createDatabase(':memory:');
    ensureDefaultSettings(db, 'USD');
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;
    const names = tables.map((t) => t.name);
    expect(names).toContain('transactions');
    expect(names).toContain('category_overrides');
    expect(names).toContain('budgets');
    expect(names).toContain('goals');
    expect(names).toContain('insights');
    expect(names).toContain('settings');

    const currency = db
      .prepare("SELECT value FROM settings WHERE key = 'currency'")
      .get() as { value: string };
    expect(currency.value).toBe('USD');
    db.close();
  });

  it('parses diverse dates and amounts accurately', () => {
    expect(parseDateString('2026-12-24')).toBe('2026-12-24');
    expect(parseDateString('12/24/2026')).toBe('2026-12-24');
    expect(parseDateString('24/12/2026')).toBe('2026-12-24');
    expect(parseDateString('not-a-date')).toBeNull();

    expect(parseNumericAmount('$1,234.56')).toBe(1234.56);
    expect(parseNumericAmount('(45.20)')).toBe(-45.2);
    expect(parseNumericAmount('-89.99')).toBe(-89.99);
    expect(parseNumericAmount('abc')).toBeNull();
  });

  it('parses CSV preserving intra-file duplicates while keeping deterministic hashes for cross-file dedupe', async () => {
    const csv = [
      'Date,Description,Amount,Account',
      '2026-11-10,STARBUCKS COFFEE #12,-6.50,Credit Card 9914',
      '2026-11-10,STARBUCKS COFFEE #12,-6.50,Credit Card 9914',
      '2026-11-11,ACME PAYROLL,2500.00,Checking 4821',
      'bad-date,BROKEN ROW,10.00,Checking 4821',
    ].join('\n');

    const first = await parseTransactionFile(Buffer.from(csv, 'utf8'), 'nov.csv');
    expect(first.rows).toHaveLength(3);
    expect(first.errors).toHaveLength(1);
    expect(first.rows[0]!.importHash).not.toBe(first.rows[1]!.importHash);
    expect(first.rows[0]!.account).toBe('Credit Card ****9914');

    const second = await parseTransactionFile(Buffer.from(csv, 'utf8'), 'nov-reupload.csv');
    expect(second.rows[0]!.importHash).toBe(first.rows[0]!.importHash);
    expect(second.rows[1]!.importHash).toBe(first.rows[1]!.importHash);
  });

  it('parses XLSX files with debit and credit columns', async () => {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Statement');
    sheet.addRow(['Posted Date', 'Details', 'Debit', 'Credit']);
    sheet.addRow(['2026-12-01', 'TRADER JOES #104', '84.32', '']);
    sheet.addRow(['2026-12-01', 'PAYROLL DEPOSIT', '', '2650.00']);

    const arrayBuffer = await wb.xlsx.writeBuffer();
    const parsed = await parseTransactionFile(Buffer.from(arrayBuffer), 'dec.xlsx');
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]!.amount).toBe(-84.32);
    expect(parsed.rows[0]!.type).toBe('expense');
    expect(parsed.rows[1]!.amount).toBe(2650);
    expect(parsed.rows[1]!.type).toBe('income');
  });

  it('generates 15 months of deterministic synthetic data with planted anomalies', () => {
    const a = generateSyntheticTransactions({ seed: 42, months: 15, endYearMonth: '2026-12' });
    const b = generateSyntheticTransactions({ seed: 42, months: 15, endYearMonth: '2026-12' });
    expect(a.length).toBeGreaterThan(450);
    expect(a).toEqual(b);

    const anomalies = a.filter((r) => r.isTrueAnomaly);
    expect(anomalies.length).toBeGreaterThanOrEqual(8);
  });
});
