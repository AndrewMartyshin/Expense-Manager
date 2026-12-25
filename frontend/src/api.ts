import { filterParams, periodParams } from './model';
import type { Balance, Category, Filters, Period, SummaryItem, Transaction, TransactionInput, Transfer, TransferInput, Wallet } from './model';

interface FieldIssue {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(message: string, public fields: FieldIssue[] = [], public status?: number) {
    super(message);
  }
}

export interface WalletApi {
  list(signal: AbortSignal): Promise<Wallet[]>;
  create(name: string): Promise<Wallet>;
  transfers(signal: AbortSignal): Promise<Transfer[]>;
  transfer(input: TransferInput & { idempotency_key: string }): Promise<Transfer>;
}

export interface Api {
  wallets?: WalletApi;
  settings?: {
    get(signal: AbortSignal): Promise<{ prevent_overdraft: boolean }>;
    update(preventOverdraft: boolean): Promise<{ prevent_overdraft: boolean }>;
  };
  importCsv?(file: File): Promise<{ count: number }>;
  categories(signal: AbortSignal): Promise<Category[]>;
  transactions(filters: Filters, signal: AbortSignal): Promise<{ items: Transaction[]; count: number }>;
  balance(signal: AbortSignal): Promise<Balance>;
  summary(period: Period, signal: AbortSignal): Promise<{ items: SummaryItem[]; count: number }>;
  add(input: TransactionInput): Promise<Transaction>;
  updateCategory(id: string, category: string): Promise<void>;
  remove(id: string): Promise<void>;
}

const authErrors: Record<string, string> = {
  invalid_name: 'Укажите имя длиной до 80 символов.',
  invalid_email: 'Введите корректный адрес электронной почты.',
  invalid_password: 'Пароль должен содержать не менее 12 символов и занимать не более 72 байт.',
  email_taken: 'Аккаунт с этим адресом уже существует.',
  invalid_credentials: 'Неверная почта или пароль.',
  session_required: 'Сессия завершена. Войдите снова.',
  invalid_token_name: 'Укажите имя токена длиной до 80 символов.',
  invalid_token_scope: 'Выберите права токена.',
  invalid_csv_header: 'Проверьте заголовок CSV по образцу.',
  invalid_csv_size: 'Файл должен содержать от 1 до 1000 операций и занимать не более 2 МБ.',
  invalid_csv_row: 'Проверьте дату, тип, категорию, счёт и сумму в указанной строке.',
  'invalid category': 'Выберите категорию для типа этой операции.',
  insufficient_funds: 'Недостаточно средств на счёте. Овердрафт отключён.',
  negative_balance: 'Сначала пополните счета с отрицательным балансом.',
  transaction_key_conflict: 'Этот запрос уже использован для другой операции.',
  invalid_opening_wallets: 'Проверьте названия и остатки счетов.',
  invalid_wallet: 'Выберите доступный счёт.',
  invalid_wallet_name: 'Укажите название длиной до 80 символов.',
  wallet_name_taken: 'Счёт с таким названием уже есть.',
  invalid_transfer: 'Укажите два разных счёта и сумму перевода.',
  transfer_key_conflict: 'Этот перевод уже был отправлен с другими данными.',
  token_not_found: 'Этот токен уже отозван.',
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
    if (response.status === 404 && options?.method === 'DELETE' && path.startsWith('/ui/transactions/')) {
      throw new ApiError('Эта транзакция уже удалена.', [], response.status);
    }
    const fallback = response.status === 400
      ? 'Проверьте введённые данные.'
      : 'Сервер не смог обработать запрос. Попробуйте ещё раз.';
    const code = body?.error;
    let message = typeof code === 'string' && Object.hasOwn(authErrors, code) ? authErrors[code] : fallback;
    if (code === 'invalid_csv_row' && Number.isInteger(body?.row)) message += ` Строка ${body.row}.`;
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
  onboarding: (signal: AbortSignal) => request<{ pending: boolean }>('/auth/onboarding', { signal }),
  completeOnboarding: (wallets: { name: string; balance_minor: number }[]) =>
    request<{ pending: boolean }>('/auth/onboarding', json({ wallets })),
};

export type TokenScope = 'read' | 'read_write';

export interface APIToken {
  id: number;
  name: string;
  scope: TokenScope;
  created_at: string;
  expires_at: string;
}

export interface TokenApi {
  list(signal: AbortSignal): Promise<APIToken[]>;
  create(input: { name: string; scope: TokenScope }): Promise<APIToken & { token: string }>;
  revoke(id: number): Promise<void>;
}

export function createHttpApi(profileId: number, onUnauthorized: () => void): Api & { tokens: TokenApi } {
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
    importCsv: (file) => privateRequest('/ui/transactions/import', {
      method: 'POST', headers: { 'Content-Type': 'text/csv; charset=utf-8' }, body: file,
    }),
    settings: {
      get: (signal) => privateRequest('/settings', { signal }),
      update: (preventOverdraft) => privateRequest('/settings', {
        ...json({ prevent_overdraft: preventOverdraft }), method: 'PATCH',
      }),
    },
    wallets: {
      list: (signal) => privateRequest('/wallets', { signal }),
      create: (name) => privateRequest('/wallets', json({ name })),
      transfers: (signal) => privateRequest('/transfers', { signal }),
      transfer: (input) => privateRequest('/transfers', json(input)),
    },
    tokens: {
      list: (signal) => privateRequest('/auth/tokens', { signal }),
      create: (input) => privateRequest('/auth/tokens', json(input)),
      revoke: (id) => privateRequest(`/auth/tokens/${id}`, { method: 'DELETE' }),
    },
    categories: (signal) => privateRequest('/categories', { signal }),
    transactions: (filters, signal) => {
      const params = filterParams(filters);
      params.set('sort', filters.sort);
      return privateRequest(`/ui/transactions?${params}`, { signal });
    },
    balance: (signal) => privateRequest('/ui/balance', { signal }),
    summary: (period, signal) => privateRequest(`/ui/summary?${periodParams(period)}`, { signal }),
    add: (input) => privateRequest('/ui/transactions', json(input)),
    updateCategory: (id, category) => privateRequest(`/ui/transactions/${encodeURIComponent(id)}/category`, {
      ...json({ category }), method: 'PATCH',
    }),
    remove: (id) => privateRequest(`/ui/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}

export const isDemo = import.meta.env.DEV && import.meta.env.MODE === 'demo';
