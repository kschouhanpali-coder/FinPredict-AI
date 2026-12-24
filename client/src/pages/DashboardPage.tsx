import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardSummary } from '@spendwise/shared';
import { api } from '../api/client';
import { KpiCard } from '../components/KpiCard';
import { useAppContext } from '../hooks/useAppContext';
import { CATEGORY_COLORS, formatMoney, formatShortMonth } from '../utils/format';

export function DashboardPage() {
  const {
    selectedMonth,
    selectedAccount,
    setAccounts,
    currency,
    refreshToken,
    triggerRefresh,
  } = useAppContext();

  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getDashboard({ account: selectedAccount })
      .then((res) => {
        if (!active) return;
        setData(res);
        setAccounts(res.accounts);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedMonth, selectedAccount, refreshToken, setAccounts]);

  const handleDismissAlert = async (id: number) => {
    await api.dismissAnomaly(id, true);
    triggerRefresh();
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-white p-5 shadow-sm" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl bg-white shadow-sm" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl bg-rose-50 p-6 text-rose-800 ring-1 ring-rose-200">
        <div className="font-semibold">Unable to load dashboard</div>
        <p className="mt-1 text-sm">{error}</p>
      </div>
    );
  }

  if (!data) return null;

  const activeCurrency = data.currency || currency;
  const cashFlowChartData = data.forecast.cash_flow_series.map((p) => ({
    ...p,
    label: `${formatShortMonth(p.month)}${p.is_forecast ? ' *' : ''}`,
  }));

  const isEmpty =
    data.kpis.total_spent === 0 &&
    data.kpis.total_income === 0 &&
    data.recent_transactions.length === 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Financial Overview</h1>
      </div>

      {isEmpty && (
        <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-900/5">
          <p className="text-sm font-medium text-slate-700">
            No transactions found for {formatShortMonth(selectedMonth)}.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Upload your own bank CSV or Excel statement using &ldquo;Import CSV / Excel&rdquo; in the sidebar.
          </p>
        </div>
      )}

      {/* Top Row: KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Total Spent"
          value={data.kpis.total_spent}
          currency={activeCurrency}
          changePct={data.kpis.spent_mom_pct}
          invertTrendColor
        />
        <KpiCard
          title="Total Income"
          value={data.kpis.total_income}
          currency={activeCurrency}
          changePct={data.kpis.income_mom_pct}
        />
        <KpiCard
          title="Net Cash Flow"
          value={data.kpis.net_cash_flow}
          currency={activeCurrency}
          changePct={data.kpis.net_mom_pct}
        />
        <KpiCard
          title="Predicted Month-End"
          value={data.kpis.predicted_month_end_spend}
          currency={activeCurrency}
          changePct={data.kpis.predicted_vs_last_month_pct}
          invertTrendColor
          subtitle={`Range: ${formatMoney(data.forecast.month_end_low, activeCurrency)} – ${formatMoney(
            data.forecast.month_end_high,
            activeCurrency
          )}`}
        />
      </div>

      {/* Middle Row: Trend Line + Category Donut */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Spending Trend</h2>
              <p className="text-xs text-slate-500">Monthly expenses vs income (12-month window)</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.spending_trend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="month"
                  tickFormatter={formatShortMonth}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                />
                <YAxis
                  domain={[0, 'auto']}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  tickFormatter={(v) => `${Math.round(v)}`}
                />
                <Tooltip
                  formatter={(val) => formatMoney(Number(val), activeCurrency)}
                  labelFormatter={(lbl) => formatShortMonth(String(lbl))}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="income"
                  name="Income"
                  stroke="#10B981"
                  strokeWidth={2.5}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="spent"
                  name="Spending"
                  stroke="#0F3D2E"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
          <h2 className="text-base font-semibold text-slate-900">Category Breakdown</h2>
          <p className="text-xs text-slate-500">Share of expenses in {formatShortMonth(data.month)}</p>
          {data.category_breakdown.length > 0 ? (
            <>
              <div className="mt-2 h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.category_breakdown}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={2}
                    >
                      {data.category_breakdown.map((entry) => (
                        <Cell
                          key={entry.category}
                          fill={CATEGORY_COLORS[entry.category] ?? '#94A3B8'}
                        />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => formatMoney(Number(val), activeCurrency)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 max-h-28 space-y-1.5 overflow-y-auto text-xs">
                {data.category_breakdown.slice(0, 6).map((c) => (
                  <div key={c.category} className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-slate-700">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: CATEGORY_COLORS[c.category] ?? '#94A3B8' }}
                      />
                      {c.category}
                    </span>
                    <span className="font-medium text-slate-900">
                      {formatMoney(c.amount, activeCurrency)} ({c.share_pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="flex h-48 items-center justify-center text-xs text-slate-400">
              No expense data for this month.
            </div>
          )}
        </div>
      </div>

      {/* Cash Flow Chart with Forecast Marked */}
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Cash Flow &amp; Forecast</h2>
            <p className="text-xs text-slate-500">
              Actual completed months vs projected months (* indicates forecast). Next month estimate:{' '}
              <span className="font-semibold text-slate-800">
                {formatMoney(data.forecast.next_month_predicted, activeCurrency)}
              </span>{' '}
              ({formatMoney(data.forecast.next_month_low, activeCurrency)} –{' '}
              {formatMoney(data.forecast.next_month_high, activeCurrency)})
            </p>
          </div>
          {data.forecast.confidence === 'low' && (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
              {data.forecast.confidence_note}
            </span>
          )}
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={cashFlowChartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
              <YAxis domain={[0, 'auto']} tick={{ fontSize: 11, fill: '#64748B' }} />
              <Tooltip formatter={(val) => formatMoney(Number(val), activeCurrency)} />
              <Legend />
              <Bar dataKey="income" name="Income" radius={[6, 6, 0, 0]}>
                {cashFlowChartData.map((entry) => (
                  <Cell
                    key={`inc-${entry.month}`}
                    fill={entry.is_forecast ? '#6EE7B7' : '#10B981'}
                  />
                ))}
              </Bar>
              <Bar dataKey="expense" name="Expense" radius={[6, 6, 0, 0]}>
                {cashFlowChartData.map((entry) => (
                  <Cell
                    key={`exp-${entry.month}`}
                    fill={entry.is_forecast ? '#4B7F6E' : '#0F3D2E'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Bottom Row: Recent Transactions, Insight, Alerts, Goals */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Recent Transactions */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Recent Transactions</h2>
            <Link
              to="/transactions"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {data.recent_transactions.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No recent transactions.</p>
            ) : (
              data.recent_transactions.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-800">{tx.merchant}</div>
                    <div className="text-xs text-slate-500">
                      {tx.date} · {tx.category}
                    </div>
                  </div>
                  <div
                    className={`shrink-0 pl-3 font-semibold ${
                      tx.amount >= 0 ? 'text-emerald-600' : 'text-slate-900'
                    }`}
                  >
                    {tx.amount >= 0 ? '+' : ''}
                    {formatMoney(tx.amount, activeCurrency)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Today's Insight */}
        <div className="rounded-2xl bg-gradient-to-br from-[#0A2C21] via-[#0F3D2E] to-[#175943] p-5 text-white shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-emerald-300">
              <Sparkles className="h-4 w-4" />
              <h2 className="text-base font-semibold text-white">Today&apos;s Insight</h2>
            </div>
            <Link
              to="/insights"
              className="text-xs font-medium text-emerald-200 transition hover:text-white"
            >
              Open AI Assistant
            </Link>
          </div>
          {data.today_insight ? (
            <>
              <p className="text-sm leading-relaxed text-emerald-50/90">
                For <span className="font-semibold text-white">{formatShortMonth(data.month)}</span>, spending totals{' '}
                <span className="font-semibold text-white tabular-nums">
                  {formatMoney(data.kpis.total_spent, activeCurrency)}
                </span>
                {data.kpis.spent_mom_pct !== null && Math.abs(data.kpis.spent_mom_pct) >= 0.1
                  ? ` (${data.kpis.spent_mom_pct > 0 ? '+' : ''}${data.kpis.spent_mom_pct.toFixed(1)}% vs prior month)`
                  : ' (flat vs prior month)'}{' '}
                against{' '}
                <span className="font-semibold text-white tabular-nums">
                  {formatMoney(data.kpis.total_income, activeCurrency)}
                </span>{' '}
                in income, with net cash flow of{' '}
                <span className="font-semibold text-emerald-300 tabular-nums">
                  {formatMoney(data.kpis.net_cash_flow, activeCurrency)}
                </span>.
              </p>

              <div className="mt-3.5 grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-white/10 px-3 py-2 ring-1 ring-white/10">
                  <div className="text-[10px] font-semibold tracking-wider text-emerald-200/80 uppercase">
                    Month-End
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
                    {formatMoney(data.forecast.month_end_predicted, activeCurrency)}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 px-3 py-2 ring-1 ring-white/10">
                  <div className="text-[10px] font-semibold tracking-wider text-emerald-200/80 uppercase">
                    Recurring
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
                    {formatMoney(data.forecast.recurring_total, activeCurrency)}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 px-3 py-2 ring-1 ring-white/10">
                  <div className="text-[10px] font-semibold tracking-wider text-emerald-200/80 uppercase">
                    Savings Idea
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-emerald-300 tabular-nums">
                    {formatMoney(
                      data.today_insight.actions
                        .slice(0, 3)
                        .reduce((sum, a) => sum + a.estimated_monthly_savings, 0),
                      activeCurrency
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-3.5 space-y-2">
                {data.today_insight.actions.slice(0, 3).map((act, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-3 rounded-xl bg-white/10 px-3.5 py-2.5 text-xs ring-1 ring-white/10 backdrop-blur-xs"
                  >
                    <span className="font-medium text-white">{act.title}</span>
                    <span className="shrink-0 rounded-full bg-emerald-400/20 px-2.5 py-0.5 font-semibold text-emerald-200 tabular-nums">
                      Save {formatMoney(act.estimated_monthly_savings, activeCurrency)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-emerald-100/80">
              Import transactions to unlock personalized saving recommendations.
            </p>
          )}
        </div>

        {/* Alerts */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <h2 className="text-base font-semibold text-slate-900">
                Unusual Activity Alerts ({data.active_alerts.length})
              </h2>
            </div>
          </div>
          {data.active_alerts.length === 0 ? (
            <div className="flex items-center gap-2 py-6 text-xs text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              No active anomaly alerts right now.
            </div>
          ) : (
            <div className="space-y-2.5">
              {data.active_alerts.slice(0, 4).map((alert) => (
                <div
                  key={alert.id}
                  className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {alert.merchant} · {formatMoney(Math.abs(alert.amount), activeCurrency)}
                    </span>
                    <span className="text-slate-500">{alert.date}</span>
                  </div>
                  <p className="mt-1 text-slate-700">{alert.anomaly_reason}</p>
                  <button
                    type="button"
                    onClick={() => handleDismissAlert(alert.id)}
                    className="mt-2 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-800 shadow-xs ring-1 ring-slate-200 hover:bg-emerald-50"
                  >
                    This is normal
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Savings Goals Progress */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-emerald-600" />
              <h2 className="text-base font-semibold text-slate-900">Savings Goals</h2>
            </div>
            <Link
              to="/goals"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-900"
            >
              Manage <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {data.goals.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">No savings goals yet.</p>
          ) : (
            <div className="space-y-4">
              {data.goals.slice(0, 3).map((g) => {
                const pct = Math.min(100, Math.round((g.saved_amount / g.target_amount) * 100));
                return (
                  <div key={g.id}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{g.name}</span>
                      <span className="text-slate-500">
                        {formatMoney(g.saved_amount, activeCurrency)} /{' '}
                        {formatMoney(g.target_amount, activeCurrency)} ({pct}%)
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
