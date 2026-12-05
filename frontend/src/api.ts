import { filterParams, periodParams } from './model';
import type { Balance, Category, Filters, Period, SummaryItem, Transaction, TransactionInput } from './model';

interface FieldIssue {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(message: string, public fields: FieldIssue[] = []) {
    super(message);
  }
}

export interface Api {
  categories(signal: AbortSignal): Promise<Category[]>;
  transactions(filters: Filters, signal: AbortSignal): Promise<{ items: Transaction[]; count: number }>;
  balance(signal: AbortSignal): Promise<Balance>;
  summary(period: Period, signal: AbortSignal): Promise<{ items: SummaryItem[] }>;
  add(input: TransactionInput): Promise<Transaction>;
  remove(id: string): Promise<void>;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    throw new ApiError('Не удалось связаться с сервером. Попробуйте ещё раз.');
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const fields: FieldIssue[] = Array.isArray(body?.fields) ? body.fields : [];
    if (response.status === 404 && options?.method === 'DELETE') {
      throw new ApiError('Эта транзакция уже удалена.');
    }
    const message = response.status === 400
      ? 'Проверьте введённые данные.'
      : 'Сервер не смог обработать запрос. Попробуйте ещё раз.';
    throw new ApiError(message, fields);
  }

  if (response.status === 204) return undefined as T;

  try {
    return await response.json();
  } catch {
    throw new ApiError('Сервер вернул ответ в неожиданном формате.');
  }
}

const httpApi: Api = {
  categories: (signal) => request('/categories', { signal }),
  transactions: (filters, signal) => {
    const params = filterParams(filters);
    params.set('sort', filters.sort);
    return request(`/ui/transactions?${params}`, { signal });
  },
  balance: (signal) => request('/ui/balance', { signal }),
  summary: (period, signal) => request(`/ui/summary?${periodParams(period)}`, { signal }),
  add: (input) => request('/ui/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }),
  remove: (id) => request(`/ui/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const isDemo = import.meta.env.DEV && import.meta.env.MODE === 'demo';

export async function loadApi() {
  if (isDemo) return (await import('./demo')).demoApi;
  return httpApi;
}
