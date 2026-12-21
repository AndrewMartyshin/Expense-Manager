export type TransactionType = 'income' | 'expense';

export interface Category {
  code: string;
  name: string;
  type: TransactionType;
}

export interface TransactionInput {
  idempotency_key?: string;
  wallet_id?: number;
  type: TransactionType;
  category: string;
  date: string;
  amount_minor: number;
}

export interface Transaction extends TransactionInput {
  id: string;
  created_at: string;
}

export interface Period {
  date_from: string;
  date_to: string;
}

export interface Wallet {
  id: number;
  name: string;
  balance_minor: number;
  is_default: boolean;
}

export interface TransferInput {
  from_wallet_id: number;
  to_wallet_id: number;
  amount_minor: number;
  date: string;
}

export interface Transfer extends TransferInput {
  id: number;
}

export interface Filters extends Period {
  wallet_id?: string;
  category: string;
  sort: 'asc' | 'desc';
}

export interface Balance {
  income_minor: number;
  expense_minor: number;
  balance_minor: number;
}

export type SummaryItem = Pick<TransactionInput, 'type' | 'category' | 'amount_minor'>;

export const defaultFilters: Filters = {
  date_from: '',
  date_to: '',
  category: '',
  sort: 'desc',
};

export const typeLabel: Record<TransactionType, string> = {
  income: 'Доход',
  expense: 'Расход',
};

const currency = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
});

const day = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const moscowDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });

export function formatMoney(amountMinor: number) {
  return currency.format(amountMinor / 100);
}

export function formatDate(date: string) {
  return day.format(new Date(`${date}T00:00:00Z`));
}

export function today() {
  return moscowDate.format(new Date());
}

export function isCalendarDate(value: string) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseAmount(value: string) {
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(value)) return null;

  const [rubles, kopecks = ''] = value.split(/[,.]/);
  const amountMinor = Number(rubles + kopecks.padEnd(2, '0'));
  return amountMinor > 0 && amountMinor <= 1_000_000_000 ? amountMinor : null;
}

export function periodParams(period: Period) {
  const params = new URLSearchParams();
  if (period.date_from) params.set('date_from', period.date_from);
  if (period.date_to) params.set('date_to', period.date_to);
  return params;
}

export function filterParams(filters: Filters) {
  const params = periodParams(filters);
  if (filters.wallet_id) params.set('wallet_id', filters.wallet_id);
  if (filters.category) params.set('category', filters.category);
  if (filters.sort === 'asc') params.set('sort', filters.sort);
  return params;
}

export function readFilters(search: string): Filters {
  const params = new URLSearchParams(search);
  const dateFrom = params.get('date_from') ?? '';
  const dateTo = params.get('date_to') ?? '';
  const walletId = params.get('wallet_id') ?? '';

  return {
    wallet_id: /^[1-9]\d{0,18}$/.test(walletId) ? walletId : undefined,
    date_from: isCalendarDate(dateFrom) ? dateFrom : '',
    date_to: isCalendarDate(dateTo) ? dateTo : '',
    category: params.get('category') ?? '',
    sort: params.get('sort') === 'asc' ? 'asc' : 'desc',
  };
}

// Dates are calculated in UTC from today's Moscow calendar date.
export function presetPeriod(preset: 'week' | 'month' | 'previous', anchor = today()): Period {
  const end = new Date(anchor + 'T00:00:00Z');
  const start = new Date(end);
  if (preset === 'previous') {
    start.setUTCDate(1);
    end.setUTCDate(0);
    start.setUTCMonth(start.getUTCMonth() - 1);
  } else if (preset === 'week') {
    start.setUTCDate(start.getUTCDate() - 6);
  } else {
    start.setUTCMonth(start.getUTCMonth() - 1, 1);
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(Number(anchor.slice(8, 10)), last));
  }
  return { date_from: start.toISOString().slice(0, 10), date_to: end.toISOString().slice(0, 10) };
}
