import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AppSettings } from '@spendwise/shared';
import { api } from '../api/client';

interface AppContextValue {
  currency: string;
  settings: AppSettings | null;
  selectedMonth: string;
  setSelectedMonth: (m: string) => void;
  selectedAccount: string;
  setSelectedAccount: (a: string) => void;
  accounts: string[];
  setAccounts: (a: string[]) => void;
  refreshToken: number;
  triggerRefresh: () => void;
  reloadSettings: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function fallbackMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>(fallbackMonth());
  const [selectedAccount, setSelectedAccount] = useState<string>('all');
  const [accounts, setAccounts] = useState<string[]>([]);
  const [refreshToken, setRefreshToken] = useState<number>(0);

  const reloadSettings = useCallback(async () => {
    try {
      const s = await api.getSettings();
      setSettings(s);
    } catch {
      // Keep defaults if API unavailable briefly
    }
  }, []);

  const syncLatestMonth = useCallback(async () => {
    try {
      // Calling without ?month lets the backend resolve the latest month that actually has transactions
      const dash = await api.getDashboard();
      if (dash.month) {
        setSelectedMonth(dash.month);
      }
      setAccounts(dash.accounts ?? []);
    } catch {
      // Keep current selection if API is temporarily unavailable
    }
  }, []);

  useEffect(() => {
    void reloadSettings();
    void syncLatestMonth();
  }, [reloadSettings, syncLatestMonth, refreshToken]);

  const triggerRefresh = useCallback(() => {
    setRefreshToken((n) => n + 1);
  }, []);

  return (
    <AppContext.Provider
      value={{
        currency: 'INR',
        settings,
        selectedMonth,
        setSelectedMonth,
        selectedAccount,
        setSelectedAccount,
        accounts,
        setAccounts,
        refreshToken,
        triggerRefresh,
        reloadSettings,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used inside AppProvider');
  return ctx;
}
