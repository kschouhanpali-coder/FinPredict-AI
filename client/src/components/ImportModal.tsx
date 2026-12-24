import React, { useEffect, useRef, useState } from 'react';
import { Upload, X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { ColumnMapping, ImportSummary } from '@spendwise/shared';
import { api, type ImportPreviewResponse } from '../api/client';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (summary: ImportSummary) => void;
}

export function ImportModal({ open, onClose, onImported }: ImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({
    date: '',
    description: '',
    amount: '',
    debit: '',
    credit: '',
    account: '',
  });
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setError(null);
    setSummary(null);
    setLoading(false);
    setDragging(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (loading) return;
    reset();
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        reset();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  const inspectFile = async (selected: File) => {
    setError(null);
    setSummary(null);
    setFile(selected);
    setLoading(true);
    try {
      const prev = await api.previewImport(selected);
      setPreview(prev);
      setMapping({
        date: prev.suggestedMapping?.date || '',
        description: prev.suggestedMapping?.description || '',
        amount: prev.suggestedMapping?.amount || '',
        debit: prev.suggestedMapping?.debit || '',
        credit: prev.suggestedMapping?.credit || '',
        account: prev.suggestedMapping?.account || '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect file.');
      setPreview(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    await inspectFile(selected);
  };

  const handleDrop = async (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (!dropped) return;
    await inspectFile(dropped);
  };

  const handleImport = async () => {
    if (!file) return;
    if (!mapping.date || !mapping.description || (!mapping.amount && !mapping.debit && !mapping.credit)) {
      setError('Please map Date, Description, and either Amount or Debit/Credit columns.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const cleanMapping: ColumnMapping = {
        date: mapping.date,
        description: mapping.description,
        ...(mapping.amount ? { amount: mapping.amount } : {}),
        ...(mapping.debit ? { debit: mapping.debit } : {}),
        ...(mapping.credit ? { credit: mapping.credit } : {}),
        ...(mapping.account ? { account: mapping.account } : {}),
      };
      const result = await api.importFile(file, cleanMapping);
      setSummary(result);
      onImported(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-[#0F3D2E] p-2 text-emerald-300">
              <Upload className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Import Transactions</h2>
              <p className="text-xs text-slate-500">Upload a CSV or Excel (.xlsx) bank statement</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close import modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {!summary ? (
            <>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
                  dragging
                    ? 'border-emerald-500 bg-emerald-50'
                    : 'border-emerald-200 bg-emerald-50/40 hover:border-emerald-400'
                }`}
              >
                <Upload className="h-6 w-6 text-[#0F3D2E]" />
                <span className="mt-2 text-sm font-medium text-slate-800">
                  {file ? file.name : 'Choose or drag & drop a .csv or .xlsx file'}
                </span>
                <span className="mt-1 text-xs text-slate-500">
                  Repeat imports are automatically deduplicated; intra-file duplicates are preserved for anomaly checks.
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              {preview && (
                <div className="space-y-3 rounded-xl bg-slate-50 p-4">
                  <div className="text-xs font-semibold text-slate-700">
                    Column Mapping ({preview.totalRows} rows detected)
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {(['date', 'description', 'amount', 'debit', 'credit', 'account'] as const).map((field) => (
                      <label key={field} className="block text-xs">
                        <span className="mb-1 block font-medium text-slate-600 capitalize">
                          {field} {field === 'date' || field === 'description' ? '*' : ''}
                        </span>
                        <select
                          value={mapping[field] || ''}
                          onChange={(e) => setMapping((prev) => ({ ...prev, [field]: e.target.value }))}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
                        >
                          <option value="">— None —</option>
                          {preview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>

                  {preview.sampleRows.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-100 text-slate-600">
                          <tr>
                            {preview.headers.slice(0, 6).map((h) => (
                              <th key={h} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {preview.sampleRows.slice(0, 3).map((row, idx) => (
                            <tr key={idx}>
                              {preview.headers.slice(0, 6).map((h) => (
                                <td key={h} className="px-2.5 py-1.5 whitespace-nowrap text-slate-700">
                                  {String(row[h] ?? '')}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="rounded-xl bg-emerald-50 p-4 text-emerald-900">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                Import complete: {summary.filename}
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-3 text-center text-sm">
                <div className="rounded-lg bg-white p-2.5 shadow-xs">
                  <dt className="text-xs text-slate-500">Imported</dt>
                  <dd className="text-lg font-bold text-emerald-700">{summary.imported_count}</dd>
                </div>
                <div className="rounded-lg bg-white p-2.5 shadow-xs">
                  <dt className="text-xs text-slate-500">Duplicates Skipped</dt>
                  <dd className="text-lg font-bold text-slate-700">{summary.skipped_duplicates}</dd>
                </div>
                <div className="rounded-lg bg-white p-2.5 shadow-xs">
                  <dt className="text-xs text-slate-500">Anomalies Flagged</dt>
                  <dd className="text-lg font-bold text-amber-600">{summary.anomalies_detected}</dd>
                </div>
              </dl>
              {summary.errors.length > 0 && (
                <div className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
                  {summary.errors.length} row(s) skipped due to parsing errors.
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            disabled={loading}
            onClick={handleClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            {summary ? 'Done' : 'Cancel'}
          </button>
          {!summary && (
            <button
              type="button"
              disabled={
                !file ||
                !preview ||
                loading ||
                !mapping.date ||
                !mapping.description ||
                (!mapping.amount && !mapping.debit && !mapping.credit)
              }
              onClick={handleImport}
              className="rounded-lg bg-[#0F3D2E] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#175943] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? 'Processing…' : 'Import Transactions'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

