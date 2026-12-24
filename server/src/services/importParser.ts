import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import crypto from 'node:crypto';
import type { ColumnMapping, TransactionType } from '@spendwise/shared';
import { maskAccountNumber, maskDigitsInText } from '../db/masking.js';
import { matchMerchantRule } from '../ml/merchantRules.js';

export interface ParsedTransactionRow {
  rowNumber: number;
  date: string; // YYYY-MM-DD
  description: string;
  merchant: string;
  amount: number; // Negative for expense, positive for income
  type: TransactionType;
  account: string;
  importHash: string;
}

export interface FileParseResult {
  headers: string[];
  mapping: ColumnMapping;
  rows: ParsedTransactionRow[];
  errors: Array<{ row: number; message: string }>;
}

const DATE_CANDIDATES = ['date', 'transaction date', 'posted date', 'trans date', 'tx_date', 'value date'];
const DESC_CANDIDATES = ['description', 'memo', 'narration', 'details', 'merchant', 'payee', 'particulars'];
const AMOUNT_CANDIDATES = ['amount', 'amt', 'value', 'transaction amount', 'total'];
const DEBIT_CANDIDATES = ['debit', 'withdrawal', 'outflow', 'spent', 'debit amount'];
const CREDIT_CANDIDATES = ['credit', 'deposit', 'inflow', 'received', 'credit amount'];
const TYPE_CANDIDATES = ['type', 'transaction type', 'dr/cr', 'direction'];
const ACCOUNT_CANDIDATES = ['account', 'account number', 'card', 'card number', 'source'];
const MERCHANT_CANDIDATES = ['merchant', 'vendor', 'payee', 'store'];

function findHeader(headers: string[], candidates: string[]): string | undefined {
  const lowerMap = new Map(headers.map((h) => [h.trim().toLowerCase(), h]));
  for (const c of candidates) {
    const exact = lowerMap.get(c);
    if (exact) return exact;
  }
  for (const h of headers) {
    const low = h.trim().toLowerCase();
    if (candidates.some((c) => low.includes(c))) {
      return h;
    }
  }
  return undefined;
}

export function inferColumnMapping(headers: string[]): ColumnMapping {
  const date = findHeader(headers, DATE_CANDIDATES);
  const description = findHeader(headers, DESC_CANDIDATES);
  const amount = findHeader(headers, AMOUNT_CANDIDATES);
  const debit = findHeader(headers, DEBIT_CANDIDATES);
  const credit = findHeader(headers, CREDIT_CANDIDATES);
  const type = findHeader(headers, TYPE_CANDIDATES);
  const account = findHeader(headers, ACCOUNT_CANDIDATES);
  const merchant = findHeader(headers, MERCHANT_CANDIDATES);

  if (!date) {
    throw new Error(`Could not detect a date column. Found headers: ${headers.join(', ')}`);
  }
  if (!description) {
    throw new Error(`Could not detect a description column. Found headers: ${headers.join(', ')}`);
  }
  if (!amount && !debit && !credit) {
    throw new Error(
      `Could not detect an amount or debit/credit column. Found headers: ${headers.join(', ')}`
    );
  }

  return {
    date,
    description,
    amount,
    debit: amount ? undefined : debit,
    credit: amount ? undefined : credit,
    type,
    account,
    merchant: merchant && merchant !== description ? merchant : undefined,
  };
}

export function parseDateString(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getUTCFullYear();
    const m = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const d = String(raw.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const str = String(raw ?? '').trim();
  if (!str) return null;

  // YYYY-MM-DD or YYYY/MM/DD (optionally with time)
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  // MM/DD/YYYY or DD/MM/YYYY (disambiguate when one > 12; default MM/DD/YYYY)
  const slashMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += 2000;

    let month = a;
    let day = b;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    }
    if (isValidCalendarDate(y, month, day)) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getUTCFullYear();
    const m = parsed.getUTCMonth() + 1;
    const d = parsed.getUTCDate();
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function parseNumericAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;

  const isAccountingNegative = /^\(.*\)$/.test(str);
  const cleaned = str
    .replace(/[()]/g, '')
    .replace(/[$€£¥₹,\s]/g, '')
    .replace(/^[A-Z]{3}/i, '');

  if (!cleaned || !/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }
  const val = Number(cleaned);
  if (!Number.isFinite(val)) return null;
  return isAccountingNegative ? -Math.abs(val) : val;
}

export function extractMerchant(description: string, explicitMerchant?: string): string {
  const source = (explicitMerchant && explicitMerchant.trim()) || description;
  let cleaned = maskDigitsInText(source)
    .replace(/\b(POS|DEBIT|CREDIT|PURCHASE|ACH|WIRE|CARD|CHECKCARD|SQ \*|TST\*|PP\*)\b/gi, ' ')
    .replace(/#\d+/g, ' ')
    .replace(/\*\d+/g, ' ')
    .replace(/\b\d{2,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) cleaned = description.trim();

  // Title case up to 4 words for readable merchant label
  return cleaned
    .split(' ')
    .slice(0, 4)
    .map((w) => (w.length > 1 ? w[0]!.toUpperCase() + w.slice(1).toLowerCase() : w.toUpperCase()))
    .join(' ');
}

function resolveTypeAndAmount(
  rawAmount: unknown,
  rawDebit: unknown,
  rawCredit: unknown,
  rawType: unknown,
  description: string
): { amount: number; type: TransactionType } | null {
  let amount: number | null = null;
  if (rawAmount !== undefined && rawAmount !== null && String(rawAmount).trim() !== '') {
    amount = parseNumericAmount(rawAmount);
  } else {
    const debit = parseNumericAmount(rawDebit);
    const credit = parseNumericAmount(rawCredit);
    if (debit && debit !== 0) {
      amount = -Math.abs(debit);
    } else if (credit && credit !== 0) {
      amount = Math.abs(credit);
    } else if (debit === 0 || credit === 0) {
      amount = 0;
    }
  }

  if (amount === null || amount === 0) {
    return null;
  }

  const typeHint = String(rawType ?? '').trim().toLowerCase();
  const descLow = description.toLowerCase();

  let type: TransactionType;
  if (typeHint.includes('transfer') || /\b(transfer|zelle|venmo transfer|ach transfer|internal transfer)\b/.test(descLow)) {
    type = 'transfer';
  } else if (
    typeHint === 'credit' ||
    typeHint === 'income' ||
    typeHint === 'cr' ||
    typeHint === 'deposit'
  ) {
    type = 'income';
    amount = Math.abs(amount);
  } else if (
    typeHint === 'debit' ||
    typeHint === 'expense' ||
    typeHint === 'dr' ||
    typeHint === 'withdrawal'
  ) {
    type = 'expense';
    amount = -Math.abs(amount);
  } else {
    // No explicit type column: inspect merchant rules when amounts are positive
    // so positive-amount expense exports (e.g. "Uber Trip, 35.59") normalize cleanly.
    const ruleHit = amount > 0 ? matchMerchantRule(description, description) : null;
    if (ruleHit && ruleHit.category === 'Transfers') {
      type = 'transfer';
    } else if (ruleHit && ruleHit.category !== 'Income') {
      type = 'expense';
      amount = -Math.abs(amount);
    } else {
      type = amount > 0 ? 'income' : 'expense';
    }
  }

  return { amount: Number(amount.toFixed(2)), type };
}

export async function readSpreadsheetRows(
  buffer: Buffer,
  filename: string
): Promise<{ headers: string[]; records: Array<Record<string, unknown>> }> {
  const ext = filename.toLowerCase().split('.').pop() || '';
  if (ext === 'csv') {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const records = parseCsv(text, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    }) as Array<Record<string, unknown>>;

    const headers = records.length > 0 ? Object.keys(records[0]!) : [];
    return { headers, records };
  }

  if (ext === 'xlsx' || ext === 'xls') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) {
      throw new Error('Excel workbook contains no worksheets.');
    }

    const headers: string[] = [];
    const records: Array<Record<string, unknown>> = [];

    sheet.eachRow((row, rowNumber) => {
      const values = row.values as unknown[];
      if (rowNumber === 1) {
        for (let i = 1; i < values.length; i++) {
          headers.push(String(values[i] ?? `Column_${i}`).trim());
        }
      } else {
        const record: Record<string, unknown> = {};
        let hasValue = false;
        headers.forEach((header, idx) => {
          const cellVal = values[idx + 1];
          const unwrapped =
            cellVal && typeof cellVal === 'object' && 'result' in cellVal
              ? (cellVal as { result: unknown }).result
              : cellVal;
          if (unwrapped !== undefined && unwrapped !== null && String(unwrapped).trim() !== '') {
            hasValue = true;
          }
          record[header] = unwrapped ?? '';
        });
        if (hasValue) records.push(record);
      }
    });

    return { headers, records };
  }

  throw new Error('Unsupported file type. Please upload a .csv or .xlsx file.');
}

export async function parseTransactionFile(
  buffer: Buffer,
  filename: string,
  customMapping?: ColumnMapping
): Promise<FileParseResult> {
  const { headers, records } = await readSpreadsheetRows(buffer, filename);
  if (headers.length === 0 || records.length === 0) {
    throw new Error('The uploaded file is empty or missing column headers.');
  }

  const mapping = customMapping ?? inferColumnMapping(headers);
  const rows: ParsedTransactionRow[] = [];
  const errors: Array<{ row: number; message: string }> = [];

  // Track intra-file duplicates so identical charges in the same file get distinct hashes
  // (#1, #2, ...) and are preserved for anomaly detection, while re-uploading the same file
  // produces matching hashes and is deduplicated against the database.
  const intraFileCounter = new Map<string, number>();

  records.forEach((record, index) => {
    const rowNumber = index + 2; // 1-indexed + header row
    const date = parseDateString(record[mapping.date]);
    if (!date) {
      errors.push({ row: rowNumber, message: `Invalid or missing date in column "${mapping.date}"` });
      return;
    }

    const rawDesc = String(record[mapping.description] ?? '').trim();
    if (!rawDesc) {
      errors.push({ row: rowNumber, message: `Missing description in column "${mapping.description}"` });
      return;
    }

    const description = maskDigitsInText(rawDesc);
    const resolved = resolveTypeAndAmount(
      mapping.amount ? record[mapping.amount] : undefined,
      mapping.debit ? record[mapping.debit] : undefined,
      mapping.credit ? record[mapping.credit] : undefined,
      mapping.type ? record[mapping.type] : undefined,
      description
    );

    if (!resolved) {
      errors.push({ row: rowNumber, message: 'Invalid or zero transaction amount' });
      return;
    }

    const account = maskAccountNumber(
      mapping.account ? String(record[mapping.account] ?? '') : 'Checking ****4821'
    );
    const explicitMerchant = mapping.merchant ? String(record[mapping.merchant] ?? '') : undefined;
    const merchant = extractMerchant(description, explicitMerchant);

    const baseKey = `${date}|${description.toLowerCase()}|${Math.round(resolved.amount * 100)}|${account}`;
    const seq = (intraFileCounter.get(baseKey) ?? 0) + 1;
    intraFileCounter.set(baseKey, seq);

    const importHash = crypto
      .createHash('sha256')
      .update(`${baseKey}|#${seq}`)
      .digest('hex');

    rows.push({
      rowNumber,
      date,
      description,
      merchant,
      amount: resolved.amount,
      type: resolved.type,
      account,
      importHash,
    });
  });

  return { headers, mapping, rows, errors };
}
