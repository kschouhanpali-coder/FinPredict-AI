import type { Category } from '@spendwise/shared';

export interface MerchantRule {
  category: Category;
  patterns: RegExp[];
  confidence: number;
}

export const MERCHANT_RULES: MerchantRule[] = [
  {
    category: 'Income',
    confidence: 0.97,
    patterns: [
      /\b(payroll|salary|direct dep|direct deposit|paycheck|stripe payout|client payment|freelance|dividend|interest earned|tax refund|reimbursement|cashback|stipend|bonus)\b/i,
    ],
  },
  {
    category: 'Transfers',
    confidence: 0.96,
    patterns: [
      /\b(internal transfer|transfer to|transfer from|zelle|venmo cashout|wire transfer|high yield savings|ach transfer)\b/i,
    ],
  },
  {
    category: 'Rent',
    confidence: 0.97,
    patterns: [
      /\b(rent|apartments|property mgmt|landlord|lease payment|housing authority|oakwood apartments)\b/i,
    ],
  },
  {
    category: 'Subscriptions',
    confidence: 0.95,
    patterns: [
      /\b(netflix|spotify|icloud|adobe|planet fitness|gym|membership|hulu|disney\+|disney plus|youtube premium|chatgpt|openai|notion|dropbox|patreon|audible|subscription)\b/i,
    ],
  },
  {
    category: 'Utilities',
    confidence: 0.94,
    patterns: [
      /\b(electric|electricity|electricity board|power co|city power|water & sewer|water bill|gas utility|comcast|xfinity|verizon|at&t|t-mobile|airtel|jio|vodafone|bsnl|mobile bill|recharge bill|internet|broadband|fiber|fibernet|trash|sanitation|cowork)\b/i,
    ],
  },
  {
    category: 'Groceries',
    confidence: 0.94,
    patterns: [
      /\b(trader joe'?s?|whole foods|kroger|costco|safeway|aldi|publix|wegmans|heb|sprouts|grocery|grocers|supermarket|fresh market|freshmart|green basket|organic basket|daily needs|bigbasket|blinkit|zepto|instamart|dmart|reliance fresh|kirana|mart)\b/i,
    ],
  },
  {
    category: 'Dining',
    confidence: 0.93,
    patterns: [
      /\b(starbucks|chipotle|sweetgreen|panera|doordash|ubereats|grubhub|swiggy|zomato|bistro|cafe|coffee|restaurant|pizza|burger|sushi|noodle|noodle house|ramen|olive garden|mcdonald|kfc|domino|chick-fil-a|diner|bakery|tea house|biryani)\b/i,
    ],
  },
  {
    category: 'Transport',
    confidence: 0.93,
    patterns: [
      /\b(uber|lyft|ola|rapido|shell|fuel|petrol|petrol pump|diesel|indian oil|bharat petroleum|hpcl|bpcl|chevron|exxon|bp gas|mobil|metro transit|metro card|metro recharge|subway pass|parkmobile|parking|toll|auto repair|jiffy lube|car wash|irctc|train|bus ticket)\b/i,
    ],
  },
  {
    category: 'Travel',
    confidence: 0.93,
    patterns: [
      /\b(delta air|united airlines|american airlines|southwest|airbnb|marriott|hilton|hyatt|expedia|booking\.com|hotel|resort|airline|flight)\b/i,
    ],
  },
  {
    category: 'Health',
    confidence: 0.93,
    patterns: [
      /\b(cvs pharmacy|walgreens|rite aid|pharmacy|dental|dentist|clinic|hospital|quest diagnostics|labcorp|optometry|medical|doctor|therapy)\b/i,
    ],
  },
  {
    category: 'Education',
    confidence: 0.93,
    patterns: [
      /\b(coursera|udemy|edx|university|college|bookstore|oreilly|tuition|textbook|khan|pluralsight)\b/i,
    ],
  },
  {
    category: 'Entertainment',
    confidence: 0.92,
    patterns: [
      /\b(amc theatre|regal cinema|cinema|cinemas|ticketmaster|steam games|playstation|xbox|nintendo|concert|museum|bowling|arcade)\b/i,
    ],
  },
  {
    category: 'Shopping',
    confidence: 0.9,
    patterns: [
      /\b(amazon|flipkart|myntra|meesho|ajio|nykaa|target|walmart|uniqlo|best buy|apple store|ikea|nordstrom|nike|zara|macys|boutique|emporium|gadgets|home depot|lowes|store)\b/i,
    ],
  },
];

export function matchMerchantRule(
  description: string,
  merchant: string
): { category: Category; confidence: number } | null {
  const haystack = `${merchant} ${description}`;
  for (const rule of MERCHANT_RULES) {
    if (rule.patterns.some((rx) => rx.test(haystack))) {
      return { category: rule.category, confidence: rule.confidence };
    }
  }
  return null;
}
