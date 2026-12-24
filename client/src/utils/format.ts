export function formatMoney(amount: number, currency = 'INR'): string {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function formatShortMonth(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return ym;
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

export const CATEGORY_COLORS: Record<string, string> = {
  Groceries: '#10B981',
  Dining: '#059669',
  Transport: '#0F3D2E',
  Shopping: '#34D399',
  Subscriptions: '#6EE7B7',
  Utilities: '#047857',
  Rent: '#064E3B',
  Health: '#14B8A6',
  Education: '#2DD4BF',
  Entertainment: '#A7F3D0',
  Travel: '#0D9488',
  Transfers: '#94A3B8',
  Income: '#22C55E',
  Other: '#CBD5E1',
};
