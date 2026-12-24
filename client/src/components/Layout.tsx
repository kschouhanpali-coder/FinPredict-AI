import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  LayoutDashboard,
  Menu,
  PiggyBank,
  ReceiptText,
  Sparkles,
  Target,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAppContext } from '../hooks/useAppContext';
import { BrandLogo } from './BrandLogo';
import { ImportModal } from './ImportModal';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/transactions', label: 'Transactions', icon: ReceiptText },
  { to: '/budgets', label: 'Budgets', icon: PiggyBank },
  { to: '/goals', label: 'Savings Goals', icon: Target },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/insights', label: 'AI Assistant', icon: Sparkles },
];

export function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const { triggerRefresh } = useAppContext();

  return (
    <div className="flex min-h-screen text-slate-900">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[2px] lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col bg-gradient-to-b from-[#0A2C21] via-[#0F3D2E] to-[#134B39] text-white shadow-xl transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <div className="flex items-center gap-3">
            <BrandLogo size={38} className="shrink-0 shadow-md shadow-emerald-950/35" />
            <div>
              <div className="text-[15px] font-bold tracking-tight text-white">FinPredict AI</div>
              <div className="text-[10px] font-medium tracking-wide text-emerald-200/80 uppercase">
                Financial Predictor
              </div>
            </div>
          </div>
          <button
            type="button"
            className="rounded-lg p-1 text-emerald-100 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-4 pt-5 pb-2 text-[10px] font-semibold tracking-wider text-emerald-200/50 uppercase">
          Workspace
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-emerald-400/18 text-white shadow-inner ring-1 ring-emerald-300/30'
                    : 'text-emerald-100/70 hover:bg-white/6 hover:text-white'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-white/10 p-4">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-300 px-4 py-2.5 text-sm font-semibold text-[#0B3024] shadow-md shadow-emerald-950/25 transition hover:brightness-105"
          >
            <Upload className="h-4 w-4" />
            Import CSV / Excel
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm('Remove all transactions, budgets, goals, and insights?')) return;
              await api.clearAllData();
              triggerRefresh();
            }}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/8 px-3 py-2 text-xs font-medium text-emerald-100/85 ring-1 ring-white/10 transition hover:bg-rose-500/20 hover:text-rose-200 hover:ring-rose-400/30"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All Data
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200/70 bg-white/85 px-4 backdrop-blur-md lg:hidden">
          <button
            type="button"
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-bold text-[#0F3D2E]">FinPredict AI</span>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => triggerRefresh()}
      />
    </div>
  );
}
