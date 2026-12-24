export const CATEGORIES = [
  'Groceries',
  'Dining',
  'Transport',
  'Shopping',
  'Subscriptions',
  'Utilities',
  'Rent',
  'Health',
  'Education',
  'Entertainment',
  'Travel',
  'Transfers',
  'Income',
  'Other',
] as const;

export type Category = (typeof CATEGORIES)[number];

export const EXPENSE_CATEGORIES = CATEGORIES.filter(
  (c) => c !== 'Income' && c !== 'Transfers'
) as readonly Exclude<Category, 'Income' | 'Transfers'>[];

export type TransactionType = 'expense' | 'income' | 'transfer';

export type CategorizationSource = 'override' | 'rule' | 'classifier' | 'llm' | 'fallback';

export interface Transaction {
  id: number;
  date: string; // YYYY-MM-DD
  description: string;
  merchant: string;
  amount: number; // Negative for expenses, positive for income
  type: TransactionType;
  account: string; // Masked account label e.g. ****4821
  category: Category;
  confidence: number; // 0..1
  categorization_source: CategorizationSource;
  is_anomaly: boolean;
  anomaly_reason: string | null;
  anomaly_dismissed: boolean;
  import_batch_id: number | null;
  created_at: string;
}

export interface CategoryOverride {
  merchant: string;
  category: Category;
  updated_at: string;
}

export interface Budget {
  id: number;
  category: Category;
  month: string; // YYYY-MM
  limit_amount: number;
}

export interface BudgetStatus extends Budget {
  spent_amount: number;
  predicted_amount: number;
  percent_used: number;
  projected_percent: number;
  status: 'ok' | 'warning' | 'exceeded';
}

export interface Goal {
  id: number;
  name: string;
  target_amount: number;
  saved_amount: number;
  target_date: string; // YYYY-MM-DD
  created_at: string;
}

export interface InsightAction {
  title: string;
  detail: string;
  estimated_monthly_savings: number;
  category?: Category;
}

export interface InsightFacts {
  month: string;
  currency: string;
  total_spent: number;
  total_income: number;
  net_cash_flow: number;
  predicted_month_end_spend: number;
  mom_spend_change_pct: number | null;
  top_categories: Array<{
    category: Category;
    spent: number;
    share_pct: number;
    mom_change_pct: number | null;
  }>;
  recurring_total: number;
  recurring_items: Array<{
    merchant: string;
    category: Category;
    monthly_amount: number;
  }>;
  budget_warnings: Array<{
    category: Category;
    limit_amount: number;
    spent_amount: number;
    predicted_amount: number;
  }>;
  anomaly_count: number;
  anomaly_total_amount: number;
}

export interface Insight {
  id: number;
  month: string;
  facts_json: string;
  facts: InsightFacts;
  text: string;
  actions: InsightAction[];
  source: 'template' | 'llm';
  created_at: string;
}

export interface ForecastCategoryPoint {
  category: Category;
  actual_to_date: number;
  predicted_month_end: number;
  next_month: number;
  low: number;
  high: number;
  recurring_amount: number;
  variable_amount: number;
  model_used: string;
  confidence: 'low' | 'medium' | 'high';
}

export interface BacktestMetric {
  model: string;
  mae: number;
  mape: number;
}

export interface ForecastResult {
  current_month: string;
  next_month: string;
  months_of_history: number;
  confidence: 'low' | 'medium' | 'high';
  confidence_note: string;
  actual_to_date: number;
  month_end_predicted: number;
  month_end_low: number;
  month_end_high: number;
  next_month_predicted: number;
  next_month_low: number;
  next_month_high: number;
  recurring_total: number;
  variable_predicted_next_month: number;
  selected_model: string;
  backtest_comparison: BacktestMetric[];
  by_category: ForecastCategoryPoint[];
  cash_flow_series: Array<{
    month: string;
    income: number;
    expense: number;
    net: number;
    is_forecast: boolean;
  }>;
}

export interface ColumnMapping {
  date: string;
  description: string;
  amount?: string;
  debit?: string;
  credit?: string;
  type?: string;
  account?: string;
  merchant?: string;
}

export interface ImportSummary {
  batch_id: number;
  filename: string;
  total_rows: number;
  imported_count: number;
  skipped_duplicates: number;
  anomalies_detected: number;
  errors: Array<{ row: number; message: string }>;
}

export interface AppSettings {
  currency: string;
  llm_consent: boolean;
  llm_configured: boolean;
  llm_provider: string | null;
  llm_model: string | null;
}

export interface DashboardSummary {
  month: string;
  currency: string;
  accounts: string[];
  kpis: {
    total_spent: number;
    spent_mom_pct: number | null;
    total_income: number;
    income_mom_pct: number | null;
    net_cash_flow: number;
    net_mom_pct: number | null;
    predicted_month_end_spend: number;
    predicted_vs_last_month_pct: number | null;
  };
  spending_trend: Array<{
    month: string;
    spent: number;
    income: number;
  }>;
  category_breakdown: Array<{
    category: Category;
    amount: number;
    share_pct: number;
  }>;
  forecast: ForecastResult;
  recent_transactions: Transaction[];
  active_alerts: Transaction[];
  today_insight: Insight | null;
  goals: Goal[];
  budgets: BudgetStatus[];
}
