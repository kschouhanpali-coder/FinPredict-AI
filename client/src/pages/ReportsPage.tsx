import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, type ReportsResponse } from '../api/client';
import { useAppContext } from '../hooks/useAppContext';
import { formatMoney, formatShortMonth } from '../utils/format';

export function ReportsPage() {
  const { selectedMonth, currency, refreshToken } = useAppContext();
  const [report, setReport] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getReports(selectedMonth)
      .then((res) => {
        if (active) setReport(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedMonth, refreshToken]);

  if (loading || !report) {
    return <div className="h-64 animate-pulse rounded-2xl bg-white shadow-sm" />;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Reports</h1>

      {/* Historical Bar Chart */}
      <div className="rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(15,61,46,0.06),0_1px_2px_rgba(15,61,46,0.04)] ring-1 ring-slate-900/5">
        <h2 className="text-base font-semibold text-slate-900">Monthly Income vs Expenses</h2>
        <div className="mt-4 h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={report.monthly_totals}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="month" tickFormatter={formatShortMonth} tick={{ fontSize: 11 }} />
              <YAxis domain={[0, 'auto']} tick={{ fontSize: 11 }} />
              <Tooltip
                formatter={(v) => formatMoney(Number(v), currency)}
                labelFormatter={(l) => formatShortMonth(String(l))}
              />
              <Legend />
              <Bar dataKey="income" name="Income" fill="#10B981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="expense" name="Expenses" fill="#0F3D2E" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Backtest Comparison */}
        <div className="rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(15,61,46,0.06),0_1px_2px_rgba(15,61,46,0.04)] ring-1 ring-slate-900/5">
          <h2 className="text-base font-semibold text-slate-900">Forecast Rolling Backtest</h2>
          <p className="text-xs text-slate-500">
            Selected model: <span className="font-semibold text-emerald-700">{report.selected_model}</span>
          </p>
          <table className="mt-3 w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs text-slate-500 uppercase">
              <tr>
                <th className="py-2">Model</th>
                <th className="py-2 text-right">MAE</th>
                <th className="py-2 text-right">MAPE</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.forecast_backtest.map((m) => (
                <tr key={m.model} className={m.model === report.selected_model ? 'bg-emerald-50/60 font-medium' : ''}>
                  <td className="py-2.5 text-slate-800">{m.model}</td>
                  <td className="py-2.5 text-right">{formatMoney(m.mae, currency)}</td>
                  <td className="py-2.5 text-right">{m.mape.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[11px] text-slate-500">
            Alternative models replace the 3-month moving average baseline only when they achieve lower MAE on expanding-window rolling backtests.
          </p>
        </div>

        {/* Recurring Payments */}
        <div className="rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(15,61,46,0.06),0_1px_2px_rgba(15,61,46,0.04)] ring-1 ring-slate-900/5">
          <h2 className="text-base font-semibold text-slate-900">Detected Recurring Payments</h2>
          <div className="mt-3 max-h-64 divide-y divide-slate-100 overflow-y-auto text-sm">
            {report.recurring.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No recurring payments detected yet.</p>
            ) : (
              report.recurring.map((r) => (
                <div key={r.merchantKey} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-medium text-slate-800">{r.merchantLabel}</div>
                    <div className="text-xs text-slate-500">
                      {r.category} · Day ~{r.typicalDay} · {r.monthsSeen.length} months
                    </div>
                  </div>
                  <div className="font-semibold text-slate-900">
                    {formatMoney(r.monthlyAmount, currency)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Top Merchants */}
      <div className="rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(15,61,46,0.06),0_1px_2px_rgba(15,61,46,0.04)] ring-1 ring-slate-900/5">
        <h2 className="text-base font-semibold text-slate-900">
          Top Merchants — {formatShortMonth(report.month)}
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 text-xs text-slate-500 uppercase">
              <tr>
                <th className="py-2">Merchant</th>
                <th className="py-2">Category</th>
                <th className="py-2 text-right">Charges</th>
                <th className="py-2 text-right">Total Spent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.top_merchants.map((m) => (
                <tr key={`${m.merchant}-${m.category}`}>
                  <td className="py-2.5 font-medium text-slate-800">{m.merchant}</td>
                  <td className="py-2.5 text-slate-500">{m.category}</td>
                  <td className="py-2.5 text-right text-slate-600">{m.visits}</td>
                  <td className="py-2.5 text-right font-semibold text-slate-900">
                    {formatMoney(m.total_spent, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
