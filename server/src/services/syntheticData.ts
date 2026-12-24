import type { Category, TransactionType } from '@spendwise/shared';

export interface SyntheticRow {
  date: string;
  description: string;
  amount: number;
  account: string;
  trueCategory: Category;
  trueType: TransactionType;
  isTrueAnomaly: boolean;
  trueAnomalyType: 'amount_outlier' | 'duplicate_48h' | 'large_first_time' | null;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(randRange(rng, min, max + 1));
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

function formatDate(year: number, monthIndex0: number, day: number): string {
  const dt = new Date(Date.UTC(year, monthIndex0, day));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

interface MerchantTemplate {
  descriptions: string[];
  category: Category;
  min: number;
  max: number;
  account: string;
}

const VARIABLE_TEMPLATES: MerchantTemplate[] = [
  {
    descriptions: [
      'TRADER JOES #104',
      'WHOLE FOODS MARKET #22',
      'KROGER GROCERY #418',
      'COSTCO WHOLESALE #112',
      'SAFEWAY STORE #883',
      'ALDI FOODS #54',
    ],
    category: 'Groceries',
    min: 38,
    max: 145,
    account: 'Checking 4821',
  },
  {
    descriptions: [
      'STARBUCKS COFFEE #8821',
      'CHIPOTLE MEXICAN GRILL',
      'SWEETGREEN DOWNTOWN',
      'PANERA BREAD #319',
      'DOORDASH*THAI BISTRO',
      'BLUE BOTTLE COFFEE',
      'OLIVE GARDEN #1204',
    ],
    category: 'Dining',
    min: 7,
    max: 54,
    account: 'Credit Card 9914',
  },
  {
    descriptions: [
      'UBER *TRIP HELP.UBER.COM',
      'LYFT *RIDE',
      'SHELL OIL 574421',
      'CHEVRON STATION #092',
      'METRO TRANSIT PASS',
      'PARKMOBILE PARKING',
    ],
    category: 'Transport',
    min: 14,
    max: 68,
    account: 'Credit Card 9914',
  },
  {
    descriptions: [
      'AMAZON MKTPLACE PMTS',
      'TARGET STORE #0412',
      'UNIQLO USA RETAIL',
      'BEST BUY #0198',
      'APPLE STORE #R124',
      'IKEA HOME FURNISHINGS',
    ],
    category: 'Shopping',
    min: 24,
    max: 165,
    account: 'Credit Card 9914',
  },
  {
    descriptions: [
      'CVS PHARMACY #0214',
      'WALGREENS #1928',
      'CITY DENTAL CARE',
      'QUEST DIAGNOSTICS',
      'OPTOMETRY VISION CLINIC',
    ],
    category: 'Health',
    min: 18,
    max: 110,
    account: 'Checking 4821',
  },
  {
    descriptions: [
      'COURSERA.ORG COURSE',
      'UDEMY ONLINE COURSES',
      'UNIVERSITY BOOKSTORE',
      'OREILLY MEDIA BOOKS',
    ],
    category: 'Education',
    min: 22,
    max: 89,
    account: 'Credit Card 9914',
  },
  {
    descriptions: [
      'AMC THEATRES #441',
      'STEAM GAMES PURCHASE',
      'TICKETMASTER CONCERT',
      'REGAL CINEMAS',
    ],
    category: 'Entertainment',
    min: 16,
    max: 78,
    account: 'Credit Card 9914',
  },
  {
    descriptions: [
      'USPS POSTAGE RETAIL',
      'ACE HARDWARE #77',
      'SPARKLE DRY CLEANERS',
      'PETCO ANIMAL SUPPLIES',
    ],
    category: 'Other',
    min: 15,
    max: 65,
    account: 'Checking 4821',
  },
];

export function generateSyntheticTransactions(options?: {
  seed?: number;
  months?: number;
  endYearMonth?: string; // YYYY-MM
}): SyntheticRow[] {
  const seed = options?.seed ?? 20261224;
  const months = options?.months ?? 15;
  const now = new Date();
  const defaultEnd = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const endYM = options?.endYearMonth ?? defaultEnd;
  const [endYStr, endMStr] = endYM.split('-');
  const endYear = Number(endYStr);
  const endMonth0 = Number(endMStr) - 1;

  const rng = createRng(seed);
  const rows: SyntheticRow[] = [];

  for (let offset = months - 1; offset >= 0; offset--) {
    const dt = new Date(Date.UTC(endYear, endMonth0 - offset, 1));
    const y = dt.getUTCFullYear();
    const m0 = dt.getUTCMonth();
    const maxDay = daysInMonth(y, m0);

    // 1. Income: Bi-monthly salary + occasional freelance
    rows.push({
      date: formatDate(y, m0, 1),
      description: 'ACME CORP PAYROLL DIRECT DEP',
      amount: Number(randRange(rng, 2650, 2650).toFixed(2)),
      account: 'Checking 4821',
      trueCategory: 'Income',
      trueType: 'income',
      isTrueAnomaly: false,
      trueAnomalyType: null,
    });
    rows.push({
      date: formatDate(y, m0, 15),
      description: 'ACME CORP PAYROLL DIRECT DEP',
      amount: Number(randRange(rng, 2650, 2650).toFixed(2)),
      account: 'Checking 4821',
      trueCategory: 'Income',
      trueType: 'income',
      isTrueAnomaly: false,
      trueAnomalyType: null,
    });

    if (rng() < 0.4) {
      rows.push({
        date: formatDate(y, m0, randInt(rng, 18, Math.min(27, maxDay))),
        description: 'STRIPE PAYOUT FREELANCE DESIGN',
        amount: Number(randRange(rng, 380, 920).toFixed(2)),
        account: 'Checking 4821',
        trueCategory: 'Income',
        trueType: 'income',
        isTrueAnomaly: false,
        trueAnomalyType: null,
      });
    }

    // 2. Fixed recurring: Rent, Subscriptions, Utilities, Transfers
    rows.push({
      date: formatDate(y, m0, 2),
      description: 'OAKWOOD APARTMENTS RENT ACH',
      amount: -1650.0,
      account: 'Checking 4821',
      trueCategory: 'Rent',
      trueType: 'expense',
      isTrueAnomaly: false,
      trueAnomalyType: null,
    });

    const subscriptions = [
      { desc: 'NETFLIX.COM STREAMING', amt: -15.99, day: 5 },
      { desc: 'SPOTIFY PREMIUM USA', amt: -11.99, day: 8 },
      { desc: 'APPLE ICLOUD+ STORAGE', amt: -9.99, day: 11 },
      { desc: 'PLANET FITNESS CLUB FEES', amt: -24.99, day: 14 },
      { desc: 'ADOBE CREATIVE CLOUD', amt: -29.99, day: 19 },
    ];
    for (const sub of subscriptions) {
      rows.push({
        date: formatDate(y, m0, Math.min(sub.day, maxDay)),
        description: sub.desc,
        amount: sub.amt,
        account: 'Credit Card 9914',
        trueCategory: 'Subscriptions',
        trueType: 'expense',
        isTrueAnomaly: false,
        trueAnomalyType: null,
      });
    }

    // Utilities (slight seasonal bump in winter/summer)
    const climateMultiplier = m0 === 0 || m0 === 1 || m0 === 6 || m0 === 7 || m0 === 11 ? 1.25 : 1.0;
    rows.push({
      date: formatDate(y, m0, 9),
      description: 'CITY ELECTRIC POWER CO',
      amount: -Number((randRange(rng, 82, 112) * climateMultiplier).toFixed(2)),
      account: 'Checking 4821',
      trueCategory: 'Utilities',
      trueType: 'expense',
      isTrueAnomaly: false,
      trueAnomalyType: null,
    });
    rows.push({
      date: formatDate(y, m0, 16),
      description: 'COMCAST XFINITY INTERNET',
      amount: -69.99,
      account: 'Checking 4821',
      trueCategory: 'Utilities',
      trueType: 'expense',
      isTrueAnomaly: false,
      trueAnomalyType: null,
    });
    rows.push({
      date: formatDate(y, m0, 21),
      description: 'METRO WATER & SEWER BILL',
      amount: -Number(randRange(rng, 38, 52).toFixed(2)),
      account: 'Checking 4821',
      trueCategory: 'Utilities',
      trueType: 'expense',
      isTrueAnomaly: false,
      trueAnomalyType: null,
    });

    // Monthly savings transfer
    rows.push({
      date: formatDate(y, m0, 4),
      description: 'INTERNAL TRANSFER TO HIGH YIELD SAVINGS',
      amount: -400.0,
      account: 'Checking 4821',
      trueCategory: 'Transfers',
      trueType: 'transfer',
      isTrueAnomaly: false,
      trueAnomalyType: null,
    });

    // 3. Variable spending with holiday seasonality (Nov/Dec) & Summer travel
    const holidayBoost = m0 === 10 || m0 === 11 ? 1.38 : 1.0;
    const categoryCounts: Record<string, number> = {
      Groceries: 6,
      Dining: 8,
      Transport: 5,
      Shopping: m0 === 10 || m0 === 11 ? 5 : 3,
      Health: 1,
      Education: offset % 2 === 0 ? 1 : 0,
      Entertainment: 2,
      Other: 1,
    };

    for (const tpl of VARIABLE_TEMPLATES) {
      const count = categoryCounts[tpl.category] ?? 1;
      for (let i = 0; i < count; i++) {
        const boost = tpl.category === 'Shopping' ? holidayBoost : 1.0;
        const amt = -Number((randRange(rng, tpl.min, tpl.max) * boost).toFixed(2));
        rows.push({
          date: formatDate(y, m0, randInt(rng, 1, maxDay)),
          description: pick(rng, tpl.descriptions),
          amount: amt,
          account: tpl.account,
          trueCategory: tpl.category,
          trueType: 'expense',
          isTrueAnomaly: false,
          trueAnomalyType: null,
        });
      }
    }

    // Seasonal Travel in July, August, December
    if (m0 === 6 || m0 === 7 || m0 === 11) {
      rows.push({
        date: formatDate(y, m0, randInt(rng, 10, 22)),
        description: pick(rng, ['DELTA AIR LINES TICKET', 'AIRBNB STAY RESERVATION', 'MARRIOTT HOTELS']),
        amount: -Number(randRange(rng, 220, 460).toFixed(2)),
        account: 'Credit Card 9914',
        trueCategory: 'Travel',
        trueType: 'expense',
        isTrueAnomaly: false,
        trueAnomalyType: null,
      });
    }
  }

  // 4. Plant labeled anomalies across recent months (kept out of model features)
  const anomalyBaseMonth = new Date(Date.UTC(endYear, endMonth0 - 1, 1));
  const ay1 = anomalyBaseMonth.getUTCFullYear();
  const am1 = anomalyBaseMonth.getUTCMonth();

  const currentMonthDt = new Date(Date.UTC(endYear, endMonth0, 1));
  const ay0 = currentMonthDt.getUTCFullYear();
  const am0 = currentMonthDt.getUTCMonth();

  const anomalyBaseMonth2 = new Date(Date.UTC(endYear, endMonth0 - 2, 1));
  const ay2 = anomalyBaseMonth2.getUTCFullYear();
  const am2 = anomalyBaseMonth2.getUTCMonth();

  // Amount outliers for known merchants/categories
  rows.push(
    {
      date: formatDate(ay0, am0, 7),
      description: 'WHOLE FOODS MARKET #22',
      amount: -512.4,
      account: 'Checking 4821',
      trueCategory: 'Groceries',
      trueType: 'expense',
      isTrueAnomaly: true,
      trueAnomalyType: 'amount_outlier',
    },
    {
      date: formatDate(ay1, am1, 14),
      description: 'STARBUCKS COFFEE #8821',
      amount: -148.5,
      account: 'Credit Card 9914',
      trueCategory: 'Dining',
      trueType: 'expense',
      isTrueAnomaly: true,
      trueAnomalyType: 'amount_outlier',
    },
    {
      date: formatDate(ay2, am2, 19),
      description: 'SHELL OIL 574421',
      amount: -245.0,
      account: 'Credit Card 9914',
      trueCategory: 'Transport',
      trueType: 'expense',
      isTrueAnomaly: true,
      trueAnomalyType: 'amount_outlier',
    }
  );

  // Duplicate charges within 48 hours (second charge is the anomaly; or both flagged — let's mark the duplicate pair)
  rows.push(
    {
      date: formatDate(ay0, am0, 5),
      description: 'NETFLIX.COM STREAMING',
      amount: -15.99,
      account: 'Credit Card 9914',
      trueCategory: 'Subscriptions',
      trueType: 'expense',
      isTrueAnomaly: true,
      trueAnomalyType: 'duplicate_48h',
    },
    {
      date: formatDate(ay1, am1, 12),
      description: 'CHIPOTLE MEXICAN GRILL',
      amount: -21.45,
      account: 'Credit Card 9914',
      trueCategory: 'Dining',
      trueType: 'expense',
      isTrueAnomaly: false,
      trueAnomalyType: null,
    },
    {
      date: formatDate(ay1, am1, 13),
      description: 'CHIPOTLE MEXICAN GRILL',
      amount: -21.45,
      account: 'Credit Card 9914',
      trueCategory: 'Dining',
      trueType: 'expense',
      isTrueAnomaly: true,
      trueAnomalyType: 'duplicate_48h',
    }
  );

  // Large first-time merchants
  rows.push(
    {
      date: formatDate(ay0, am0, 12),
      description: 'LUXE TIMEPIECE EMPORIUM',
      amount: -1290.0,
      account: 'Credit Card 9914',
      trueCategory: 'Shopping',
      trueType: 'expense',
      isTrueAnomaly: true,
      trueAnomalyType: 'large_first_time',
    },
    {
      date: formatDate(ay1, am1, 22),
      description: 'APEX PRECISION AUTO REPAIR',
      amount: -785.0,
      account: 'Checking 4821',
      trueCategory: 'Transport',
      trueType: 'expense',
      isTrueAnomaly: true,
      trueAnomalyType: 'large_first_time',
    },
    {
      date: formatDate(ay2, am2, 25),
      description: 'GLOBAL GADGETS DIRECT',
      amount: -840.0,
      account: 'Credit Card 9914',
      trueCategory: 'Shopping',
      trueType: 'expense',
      isTrueAnomaly: true,
      trueAnomalyType: 'large_first_time',
    }
  );

  rows.sort((a, b) => a.date.localeCompare(b.date));
  return rows;
}
