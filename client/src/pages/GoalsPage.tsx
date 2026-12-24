import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Goal } from '@spendwise/shared';
import { api } from '../api/client';
import { useAppContext } from '../hooks/useAppContext';
import { formatMoney } from '../utils/format';

export function GoalsPage() {
  const { currency, refreshToken, triggerRefresh } = useAppContext();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [savedAmount, setSavedAmount] = useState('0');
  const [targetDate, setTargetDate] = useState('2027-06-30');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getGoals()
      .then((res) => {
        if (active) setGoals(res.goals);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load goals.');
      });
    return () => {
      active = false;
    };
  }, [refreshToken]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || Number(targetAmount) <= 0) {
      setError('Enter a goal name and positive target amount.');
      return;
    }
    setError(null);
    const res = await api.createGoal({
      name: name.trim(),
      target_amount: Number(targetAmount),
      saved_amount: Number(savedAmount || 0),
      target_date: targetDate,
    });
    setGoals((prev) => [...prev, res.goal]);
    setName('');
    setTargetAmount('');
    setSavedAmount('0');
    triggerRefresh();
  };

  const handleContribute = async (goal: Goal, delta: number) => {
    const nextSaved = Math.min(goal.target_amount * 2, goal.saved_amount + delta);
    const res = await api.updateGoal(goal.id, { saved_amount: nextSaved });
    setGoals((prev) => prev.map((g) => (g.id === goal.id ? res.goal : g)));
    triggerRefresh();
  };

  const handleDelete = async (id: number) => {
    await api.deleteGoal(id);
    setGoals((prev) => prev.filter((g) => g.id !== id));
    triggerRefresh();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Savings Goals</h1>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5 sm:grid-cols-5 sm:items-end"
      >
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">
          Goal Name
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Emergency Fund"
            className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <label className="text-xs font-medium text-slate-600">
          Target ({currency})
          <input
            type="number"
            min="1"
            step="0.01"
            value={targetAmount}
            onChange={(e) => setTargetAmount(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <label className="text-xs font-medium text-slate-600">
          Target Date
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
          />
        </label>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F3D2E] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#175943]"
        >
          <Plus className="h-4 w-4" /> Add Goal
        </button>
        {error && <p className="text-xs text-rose-600 sm:col-span-5">{error}</p>}
      </form>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {goals.map((g) => {
          const pct = Math.min(100, Math.round((g.saved_amount / g.target_amount) * 100));
          const remaining = Math.max(0, g.target_amount - g.saved_amount);
          return (
            <div
              key={g.id}
              className="group relative overflow-hidden rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(15,61,46,0.06),0_1px_2px_rgba(15,61,46,0.04)] ring-1 ring-slate-900/5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-6px_rgba(15,61,46,0.12)]"
            >
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#0F3D2E] via-emerald-500 to-teal-300 opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{g.name}</h3>
                  <p className="text-xs text-slate-500">Target date: {g.target_date}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(g.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                  aria-label={`Delete ${g.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-4 text-xl font-bold text-slate-900">
                {formatMoney(g.saved_amount, currency)}{' '}
                <span className="text-sm font-normal text-slate-500">
                  / {formatMoney(g.target_amount, currency)}
                </span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                <span>{pct}% complete</span>
                <span>{formatMoney(remaining, currency)} left</span>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => handleContribute(g, 100)}
                  className="flex-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  + {formatMoney(100, currency)}
                </button>
                <button
                  type="button"
                  onClick={() => handleContribute(g, 500)}
                  className="flex-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  + {formatMoney(500, currency)}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
