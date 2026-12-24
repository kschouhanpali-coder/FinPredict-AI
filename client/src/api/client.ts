import type {
  AppSettings,
  BacktestMetric,
  BudgetStatus,
  Category,
  ColumnMapping,
  DashboardSummary,
  ForecastResult,
  Goal,
  ImportSummary,
  Insight,
  Transaction,
} from '@spendwise/shared';
import { localStore } from './localStore';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/+$/, '');

// Automatically switches to browser-local mode when deployed on static hosting (e.g. Netlify)
// where no Express /api server is available.
let useLocalMode = false;

class ApiUnavailableError extends Error {
  constructor() {
    super('Backend API unavailable');
    this.name = 'ApiUnavailableError';
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  if (useLocalMode) throw new ApiUnavailableError();

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${url}`, init);
  } catch {
    useLocalMode = true;
    throw new ApiUnavailableError();
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (res.status === 404 || res.status === 405 || contentType.includes('text/html')) {
      useLocalMode = true;
      throw new ApiUnavailableError();
    }
    throw new Error(`Request failed (${res.status})`);
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

async function withFallback<T>(remote: () => Promise<T>, fallback: () => T | Promise<T>): Promise<T> {
  if (useLocalMode) return await fallback();
  try {
    return await remote();
  } catch (err) {
    if (err instanceof ApiUnavailableError) {
      return await fallback();
    }
    throw err;
  }
}

export interface ImportPreviewResponse {
  filename: string;
  headers: string[];
  suggestedMapping: ColumnMapping | null;
  totalRows: number;
  sampleRows: Array<Record<string, unknown>>;
}

export interface ReportsResponse {
  month: string;
  monthly_totals: Array<{ month: string; income: number; expense: number; net: number; tx_count: number }>;
  top_merchants: Array<{ merchant: string; category: Category; visits: number; total_spent: number }>;
  recurring: Array<{
    merchantKey: string;
    merchantLabel: string;
    category: Category;
    monthlyAmount: number;
    typicalDay: number;
    monthsSeen: string[];
  }>;
  forecast_backtest: BacktestMetric[];
  selected_model: string;
}

export const api = {
  getDashboard(params?: { month?: string; account?: string }): Promise<DashboardSummary> {
    const qs = new URLSearchParams();
    if (params?.month) qs.set('month', params.month);
    if (params?.account && params.account !== 'all') qs.set('account', params.account);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return withFallback(
      () => requestJson<DashboardSummary>(`/api/dashboard${suffix}`),
      () => localStore.getDashboard(params)
    );
  },

  previewImport(file: File): Promise<ImportPreviewResponse> {
    const fd = new FormData();
    fd.append('file', file);
    return withFallback(
      () =>
        requestJson<ImportPreviewResponse>('/api/import/preview', {
          method: 'POST',
          body: fd,
        }),
      () => localStore.previewImport(file)
    );
  },

  importFile(file: File, mapping?: ColumnMapping): Promise<ImportSummary> {
    const fd = new FormData();
    fd.append('file', file);
    if (mapping) {
      fd.append('mapping', JSON.stringify(mapping));
    }
    return withFallback(
      () =>
        requestJson<ImportSummary>('/api/import', {
          method: 'POST',
          body: fd,
        }),
      () => localStore.importFile(file, mapping)
    );
  },

  getTransactions(params?: {
    month?: string;
    category?: string;
    account?: string;
    search?: string;
    anomaliesOnly?: boolean;
    limit?: number;
  }): Promise<{ transactions: Transaction[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.month) qs.set('month', params.month);
    if (params?.category && params.category !== 'all') qs.set('category', params.category);
    if (params?.account && params.account !== 'all') qs.set('account', params.account);
    if (params?.search) qs.set('search', params.search);
    if (params?.anomaliesOnly) qs.set('anomaliesOnly', 'true');
    if (params?.limit) qs.set('limit', String(params.limit));
    return withFallback(
      () => requestJson(`/api/transactions?${qs.toString()}`),
      () => localStore.getTransactions(params)
    );
  },

  updateTransactionCategory(
    id: number,
    category: Category,
    applyToMerchant: boolean
  ): Promise<{ transaction: Transaction }> {
    return requestJson(`/api/transactions/${id}/category`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, applyToMerchant }),
    });
  },

  dismissAnomaly(id: number, dismissed = true): Promise<{ transaction: Transaction }> {
    return withFallback(
      () =>
        requestJson(`/api/anomalies/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dismissed }),
        }),
      () => localStore.dismissAnomaly(id, dismissed)
    );
  },

  getAnomalies(includeDismissed = false): Promise<{ anomalies: Transaction[] }> {
    return withFallback(
      () => requestJson(`/api/anomalies?includeDismissed=${includeDismissed}`),
      () => ({ anomalies: localStore.getTransactions({ anomaliesOnly: !includeDismissed }).transactions })
    );
  },

  getForecast(params?: { month?: string; account?: string }): Promise<{ forecast: ForecastResult }> {
    const qs = new URLSearchParams();
    if (params?.month) qs.set('month', params.month);
    if (params?.account && params.account !== 'all') qs.set('account', params.account);
    return withFallback(
      () => requestJson(`/api/forecast?${qs.toString()}`),
      () => ({ forecast: localStore.getDashboard(params).forecast })
    );
  },

  getBudgets(month: string): Promise<{ month: string; budgets: BudgetStatus[] }> {
    return withFallback(
      () => requestJson(`/api/budgets?month=${encodeURIComponent(month)}`),
      () => localStore.getBudgets(month)
    );
  },

  upsertBudget(payload: {
    category: Category;
    month: string;
    limit_amount: number;
  }): Promise<{ budgets: BudgetStatus[] }> {
    return withFallback(
      () =>
        requestJson('/api/budgets', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localStore.upsertBudget(payload)
    );
  },

  deleteBudget(id: number): Promise<{ deleted: boolean }> {
    return withFallback(
      () => requestJson(`/api/budgets/${id}`, { method: 'DELETE' }),
      () => localStore.deleteBudget(id)
    );
  },

  getGoals(): Promise<{ goals: Goal[] }> {
    return withFallback(
      () => requestJson('/api/goals'),
      () => localStore.getGoals()
    );
  },

  createGoal(payload: {
    name: string;
    target_amount: number;
    saved_amount: number;
    target_date: string;
  }): Promise<{ goal: Goal }> {
    return withFallback(
      () =>
        requestJson('/api/goals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localStore.createGoal(payload)
    );
  },

  updateGoal(
    id: number,
    payload: Partial<{ name: string; target_amount: number; saved_amount: number; target_date: string }>
  ): Promise<{ goal: Goal }> {
    return withFallback(
      () =>
        requestJson(`/api/goals/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localStore.updateGoal(id, payload)
    );
  },

  deleteGoal(id: number): Promise<{ deleted: boolean }> {
    return withFallback(
      () => requestJson(`/api/goals/${id}`, { method: 'DELETE' }),
      () => localStore.deleteGoal(id)
    );
  },

  getInsights(month?: string): Promise<{ latest: Insight | null; insights: Insight[] }> {
    const qs = month ? `?month=${encodeURIComponent(month)}` : '';
    return withFallback(
      () => requestJson(`/api/insights${qs}`),
      () => localStore.getInsights(month)
    );
  },

  generateInsight(payload: { month?: string; useLlm: boolean }): Promise<{ insight: Insight }> {
    return withFallback(
      () =>
        requestJson('/api/insights/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => {
        const res = localStore.getInsights(payload.month);
        if (!res.latest) throw new Error('Import transactions first to generate insights.');
        return { insight: res.latest };
      }
    );
  },

  chatWithAssistant(payload: {
    message: string;
    month?: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  }): Promise<{
    reply: string;
    source: 'groq' | 'local';
    actions?: Insight['actions'];
  }> {
    return withFallback(
      () =>
        requestJson('/api/assistant/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localStore.chat(payload.message, payload.month)
    );
  },

  getReports(month: string): Promise<ReportsResponse> {
    return withFallback(
      () => requestJson(`/api/reports?month=${encodeURIComponent(month)}`),
      () => localStore.getReports(month)
    );
  },

  getSettings(): Promise<AppSettings> {
    return withFallback(
      () => requestJson('/api/settings'),
      () => localStore.getSettings()
    );
  },

  updateSettings(payload: Partial<{ currency: string; llm_consent: boolean }>): Promise<AppSettings> {
    return withFallback(
      () =>
        requestJson('/api/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }),
      () => localStore.updateSettings(payload)
    );
  },

  clearAllData(): Promise<{ cleared: boolean }> {
    return withFallback(
      () => requestJson('/api/data/clear', { method: 'DELETE' }),
      () => localStore.clearAllData()
    );
  },
};
