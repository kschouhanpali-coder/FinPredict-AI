// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from '../src/hooks/useAppContext';
import { KpiCard } from '../src/components/KpiCard';
import { Layout } from '../src/components/Layout';

describe('FinPredict AI UI components', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          currency: 'USD',
          llm_consent: false,
          llm_configured: false,
          llm_provider: null,
          llm_model: null,
        }),
      })
    );
  });

  it('renders KPI card with formatted currency and month-over-month trend', () => {
    render(
      <KpiCard
        title="Total Spent"
        value={2450.5}
        currency="USD"
        changePct={-6.4}
        invertTrendColor
      />
    );
    expect(screen.getByText('Total Spent')).toBeInTheDocument();
    expect(screen.getByText('$2,450.50')).toBeInTheDocument();
    expect(screen.getByText('-6.4%')).toBeInTheDocument();
  });

  it('renders sidebar navigation items', () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/" element={<div>Dashboard Content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AppProvider>
    );
    expect(screen.getAllByText('FinPredict AI').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Transactions')).toBeInTheDocument();
    expect(screen.getByText('Budgets')).toBeInTheDocument();
    expect(screen.getByText('Savings Goals')).toBeInTheDocument();
    expect(screen.getByText('Reports')).toBeInTheDocument();
    expect(screen.getByText('AI Assistant')).toBeInTheDocument();
  });
});
