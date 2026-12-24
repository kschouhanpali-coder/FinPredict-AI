import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard,
  Landmark,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { CATEGORIES, type Transaction } from '@spendwise/shared';
import { api } from '../api/client';
import { useAppContext } from '../hooks/useAppContext';
import { formatMoney } from '../utils/format';

const CATEGORY_BADGE_STYLES: Record<string, string> = {
  Groceries: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Dining: 'bg-amber-50 text-amber-800 border-amber-200',
  Transport: 'bg-sky-50 text-sky-800 border-sky-200',
  Shopping: 'bg-violet-50 text-violet-800 border-violet-200',
  Subscriptions: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  Utilities: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  Rent: 'bg-slate-100 text-slate-800 border-slate-300',
  Health: 'bg-rose-50 text-rose-800 border-rose-200',
  Education: 'bg-blue-50 text-blue-800 border-blue-200',
  Entertainment: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200',
  Travel: 'bg-teal-50 text-teal-800 border-teal-200',
  Transfers: 'bg-slate-100 text-slate-700 border-slate-200',
  Income: 'bg-green-50 text-green-800 border-green-200',
  Other: 'bg-stone-100 text-stone-700 border-stone-200',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TX';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

export function TransactionsPage() {
  const { selectedMonth, selectedAccount, currency, refreshToken, triggerRefresh } = useAppContext();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [anomaliesOnly, setAnomaliesOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getTransactions({
        month: anomaliesOnly ? undefined : selectedMonth,
        account: selectedAccount,
        category: categoryFilter,
        search: search.trim() || undefined,
        anomaliesOnly,
        limit: 250,
      })
      .then((res) => {
        if (!active) return;
        setTransactions(res.transactions);
        setTotal(res.total);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load transactions.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedMonth, selectedAccount, categoryFilter, search, anomaliesOnly, refreshToken]);

  const stats = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    let flagged = 0;
    for (const tx of transactions) {
      if (tx.amount >= 0) inflow += tx.amount;
      else outflow += Math.abs(tx.amount);
      if (tx.is_anomaly) flagged++;
    }
    return { inflow, outflow, flagged };
  }, [transactions]);

  const handleDismissAnomaly = async (tx: Transaction) => {
    await api.dismissAnomaly(tx.id, true);
    triggerRefresh();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Transactions</h1>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3.5 rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(15,61,46,0.06)] ring-1 ring-slate-900/5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/70">
            <ArrowDownLeft className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Inflow</div>
            <div className="text-lg font-bold text-emerald-700 tabular-nums">
              {formatMoney(stats.inflow, currency)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(15,61,46,0.06)] ring-1 ring-slate-900/5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700 ring-1 ring-slate-200">
            <ArrowUpRight className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Outflow</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">
              {formatMoney(stats.outflow, currency)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(15,61,46,0.06)] ring-1 ring-slate-900/5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-200/80">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Flagged Alerts</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums">{stats.flagged}</div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-3.5 shadow-[0_1px_3px_rgba(15,61,46,0.06)] ring-1 ring-slate-900/5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search merchant or description..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pr-3 pl-9 text-sm text-slate-800 transition placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm font-medium text-slate-700 transition focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
        >
          <option value="all">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-amber-50/50">
          <input
            type="checkbox"
            checked={anomaliesOnly}
            onChange={(e) => setAnomaliesOnly(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          Flagged only
        </label>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700 ring-1 ring-rose-200">{error}</div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgba(15,61,46,0.06)] ring-1 ring-slate-900/5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
              <tr>
                <th className="px-5 py-3.5">Date</th>
                <th className="px-5 py-3.5">Merchant</th>
                <th className="px-5 py-3.5">Account</th>
                <th className="px-5 py-3.5">Category</th>
                <th className="px-5 py-3.5 text-right">Amount</th>
                <th className="px-5 py-3.5">Alert</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-sm text-slate-400">
                    Loading transactions…
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-sm text-slate-400">
                    No matching transactions found.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const badgeStyle =
                    CATEGORY_BADGE_STYLES[tx.category] ?? 'bg-slate-100 text-slate-700 border-slate-200';
                  const isCard = tx.account.toLowerCase().includes('card');

                  return (
                    <tr
                      key={tx.id}
                      className={`transition-colors ${
                        tx.is_anomaly ? 'bg-amber-50/50 hover:bg-amber-50/80' : 'hover:bg-emerald-50/35'
                      }`}
                    >
                      <td className="px-5 py-3.5 whitespace-nowrap text-xs font-medium text-slate-500 tabular-nums">
                        {tx.date}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-[11px] font-bold ${badgeStyle}`}
                          >
                            {getInitials(tx.merchant)}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900">{tx.merchant}</div>
                            {tx.description.toLowerCase() !== tx.merchant.toLowerCase() && (
                              <div className="max-w-xs truncate text-xs text-slate-500">
                                {tx.description}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                          {isCard ? (
                            <CreditCard className="h-3.5 w-3.5 text-slate-500" />
                          ) : (
                            <Landmark className="h-3.5 w-3.5 text-slate-500" />
                          )}
                          {tx.account}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${badgeStyle}`}
                        >
                          {tx.category}
                        </span>
                      </td>
                      <td
                        className={`px-5 py-3.5 text-right whitespace-nowrap font-bold tabular-nums ${
                          tx.amount >= 0 ? 'text-emerald-600' : 'text-slate-900'
                        }`}
                      >
                        {tx.amount >= 0 ? '+' : ''}
                        {formatMoney(tx.amount, currency)}
                      </td>
                      <td className="px-5 py-3.5">
                        {tx.is_anomaly ? (
                          <div className="flex flex-col gap-1">
                            <span className="inline-flex w-fit items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              <AlertTriangle className="h-3 w-3 shrink-0" /> Flagged
                            </span>
                            <span className="max-w-[210px] text-[11px] leading-snug text-slate-600">
                              {tx.anomaly_reason}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDismissAnomaly(tx)}
                              className="w-fit rounded-lg bg-white px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shadow-2xs ring-1 ring-slate-200 transition hover:bg-emerald-50"
                            >
                              This is normal
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
