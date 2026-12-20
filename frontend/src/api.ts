import { filterParams, periodParams } from './model';
import type { Balance, Category, Filters, Period, SummaryItem, Transaction, TransactionInput } from './model';

interface FieldIssue {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(message: string, public fields: FieldIssue[] = [], public status?: number) {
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

const authErrors: Record<string, string> = {
  invalid_name: 'Укажите имя длиной до 80 символов.',
  invalid_email: 'Введите корректный адрес электронной почты.',
  invalid_password: 'Пароль должен содержать не менее 12 символов и занимать не более 72 байт.',
  email_taken: 'Аккаунт с этим адресом уже существует.',
  invalid_credentials: 'Неверная почта или пароль.',
  session_required: 'Сессия завершена. Войдите снова.',
};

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
      throw new ApiError('Эта транзакция уже удалена.', [], response.status);
    }
    const fallback = response.status === 400
      ? 'Проверьте введённые данные.'
      : 'Сервер не смог обработать запрос. Попробуйте ещё раз.';
    const code = body?.error;
    const message = typeof code === 'string' && Object.hasOwn(authErrors, code) ? authErrors[code] : fallback;
    throw new ApiError(message, fields, response.status);
  }

  if (response.status === 204) return undefined as T;

  try {
    return await response.json();
  } catch {
    throw new ApiError('Сервер вернул ответ в неожиданном формате.');
  }
}

function json(input: object): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  };
}

export interface User {
  id: number;
  name: string;
  email: string;
}

export const authApi = {
  me: (signal: AbortSignal) => request<User>('/auth/me', { signal }),
  login: (input: { email: string; password: string }) => request<User>('/auth/login', json(input)),
  register: (input: { name: string; email: string; password: string }) => request<User>('/auth/register', json(input)),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
};

export function createHttpApi(profileId: number, onUnauthorized: () => void): Api {
  async function privateRequest<T>(path: string, options?: RequestInit): Promise<T> {
    const headers = new Headers(options?.headers);
    headers.set('X-Expense-Profile', String(profileId));
    try {
      return await request<T>(path, { ...options, headers });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && !options?.signal?.aborted) {
        onUnauthorized();
      }
      throw error;
    }
  }

  return {
    categories: (signal) => privateRequest('/categories', { signal }),
    transactions: (filters, signal) => {
      const params = filterParams(filters);
      params.set('sort', filters.sort);
      return privateRequest(`/ui/transactions?${params}`, { signal });
    },
    balance: (signal) => privateRequest('/ui/balance', { signal }),
    summary: (period, signal) => privateRequest(`/ui/summary?${periodParams(period)}`, { signal }),
    add: (input) => privateRequest('/ui/transactions', json(input)),
    remove: (id) => privateRequest(`/ui/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}

export const isDemo = import.meta.env.DEV && import.meta.env.MODE === 'demo';
