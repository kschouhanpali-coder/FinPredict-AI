import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { EXPENSE_CATEGORIES, type BudgetStatus, type Category } from '@spendwise/shared';
import { api } from '../api/client';
import { useAppContext } from '../hooks/useAppContext';
import { formatMoney, formatShortMonth } from '../utils/format';

export function BudgetsPage() {
  const { selectedMonth, currency, refreshToken, triggerRefresh } = useAppContext();
  const [budgets, setBudgets] = useState<BudgetStatus[]>([]);
  const [category, setCategory] = useState<Category>('Groceries');
  const [limitAmount, setLimitAmount] = useState('500');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getBudgets(selectedMonth)
      .then((res) => {
        if (active) setBudgets(res.budgets);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load budgets.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedMonth, refreshToken]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(limitAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError('Budget limit must be a positive number.');
      return;
    }
    setError(null);
    const res = await api.upsertBudget({
      category,
      month: selectedMonth,
      limit_amount: numeric,
    });
    setBudgets(res.budgets);
    triggerRefresh();
  };

  const handleDelete = async (id: number) => {
    await api.deleteBudget(id);
    setBudgets((prev) => prev.filter((b) => b.id !== id));
    triggerRefresh();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Budgets</h1>

      <form
        onSubmit={handleSave}
        className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5"
      >
        <label className="text-xs font-medium text-slate-600">
          Category
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as Category)}
            className="mt-1 block rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">
          Monthly Limit ({currency})
          <input
            type="number"
            min="1"
            step="0.01"
            value={limitAmount}
            onChange={(e) => setLimitAmount(e.target.value)}
            className="mt-1 block w-40 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <button
          type="submit"
          className="rounded-lg bg-[#0F3D2E] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#175943]"
        >
          Save Budget
        </button>
        {error && <span className="text-xs text-rose-600">{error}</span>}
      </form>

      {loading ? (
        <div className="h-40 animate-pulse rounded-2xl bg-white shadow-sm" />
      ) : budgets.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 shadow-sm ring-1 ring-slate-900/5">
          No budgets configured yet. Add one above.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {budgets.map((b) => {
            const barColor =
              b.status === 'exceeded'
                ? 'bg-rose-500'
                : b.status === 'warning'
                  ? 'bg-amber-500'
                  : 'bg-emerald-500';
            return (
              <div
                key={b.id}
                className="group relative overflow-hidden rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(15,61,46,0.06),0_1px_2px_rgba(15,61,46,0.04)] ring-1 ring-slate-900/5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-6px_rgba(15,61,46,0.12)]"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">{b.category}</h3>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      Spent <span className="font-semibold text-slate-700">{formatMoney(b.spent_amount, currency)}</span> of{' '}
                      {formatMoney(b.limit_amount, currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(b.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                    aria-label={`Delete ${b.category} budget`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${Math.min(100, b.percent_used)}%` }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{b.percent_used}% used</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      b.status === 'exceeded'
                        ? 'bg-rose-50 text-rose-700'
                        : b.status === 'warning'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    Projected: {formatMoney(b.predicted_amount, currency)} ({b.projected_percent}%)
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
