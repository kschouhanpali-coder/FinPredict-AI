import { TrendingDown, TrendingUp } from 'lucide-react';
import { formatMoney } from '../utils/format';

interface KpiCardProps {
  title: string;
  value: number;
  currency: string;
  changePct: number | null;
  changeLabel?: string;
  invertTrendColor?: boolean;
  subtitle?: string;
}

export function KpiCard({
  title,
  value,
  currency,
  changePct,
  changeLabel = 'vs last month',
  invertTrendColor = false,
  subtitle,
}: KpiCardProps) {
  const hasChange = changePct !== null && Number.isFinite(changePct);
  const isPositive = hasChange && changePct >= 0;
  const isGood = invertTrendColor ? !isPositive : isPositive;

  return (
    <div className="group relative overflow-hidden rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(15,61,46,0.06),0_1px_2px_rgba(15,61,46,0.04)] ring-1 ring-slate-900/5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_-6px_rgba(15,61,46,0.12)]">
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#0F3D2E] via-emerald-500 to-emerald-300 opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
      <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{title}</div>
      <div className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
        {formatMoney(value, currency)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {hasChange ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${
              isGood
                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200/80'
                : 'bg-rose-50 text-rose-700 ring-rose-200/80'
            }`}
          >
            {isPositive ? (
              <TrendingUp className="h-3 w-3" />
            ) : (
              <TrendingDown className="h-3 w-3" />
            )}
            {isPositive ? '+' : ''}
            {changePct.toFixed(1)}%
          </span>
        ) : (
          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-500">
            No prior month
          </span>
        )}
        <span className="text-slate-500">{subtitle ?? changeLabel}</span>
      </div>
    </div>
  );
}
