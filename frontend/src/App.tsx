import overviewIcon from './icons/house.svg?url';
import transactionsIcon from './icons/list.svg?url';
import walletsIcon from './icons/wallet.svg?url';
import analyticsIcon from './icons/chart-no-axes-combined.svg?url';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, isDemo } from './api';
import type { Api } from './api';
import { Brand, CashChart, CategoryChart, Icon, Recent, TransactionTrend } from './Dashboard';
import { Advisor, YearReview } from './Advisor';
import { FiltersForm } from './FiltersForm';
import { defaultFilters, filterParams, formatDate, formatMoney, presetPeriod, readFilters, typeLabel } from './model';
import type { Filters, SummaryItem, Transaction, TransactionType } from './model';
import { AddTransaction, DeleteTransaction, Dialog, EditCategory } from './TransactionDialogs';
import { ImportDialog } from './ImportDialog';
import { TransferTable, WalletDialog, WalletTable } from './Wallets';

type Resource<T> = { data?: T; error?: string };
type CachedResource<T> = Resource<T> & { revision: number; loadedAt: number };

const cacheLifetimeMs = 30_000;
const cacheEntries = 8;

function useResource<T>(
  load: ((signal: AbortSignal) => Promise<T>) | undefined,
  revision: number,
  key = '',
  maxAge = cacheLifetimeMs,
): Resource<T> {
  const [cache, setCache] = useState(() => new Map<string, CachedResource<T>>());
  const getCached = useEffectEvent((key: string) => cache.get(key));

  useEffect(() => {
    if (!load) return;
    const cached = getCached(key);
    if (cached?.revision === revision && cached.data !== undefined && !cached.error &&
        Date.now() - cached.loadedAt < maxAge) return;

    const controller = new AbortController();
    function store(result: Resource<T>) {
      if (controller.signal.aborted) return;
      setCache((current) => {
        const next = new Map(current);
        next.delete(key);
        next.set(key, { ...result, revision, loadedAt: Date.now() });
        if (next.size > cacheEntries) next.delete(next.keys().next().value!);
        return next;
      });
    }
    load(controller.signal).then((data) => store({ data })).catch((error) => {
      store({ error: error instanceof ApiError ? error.message : 'Не удалось загрузить данные.' });
    });
    return () => controller.abort();
  }, [load, revision, key, maxAge]);

  const entry = cache.get(key);
  return load && entry?.revision === revision ? entry : {};
}

function Result<T>({ state, retry, children }: {
  state: Resource<T>;
  retry: () => void;
  children: (data: T) => ReactNode;
}) {
  if (state.error) {
    return (
      <div className="load-error">
        <p className="error" role="alert">{state.error}</p>
        <button type="button" className="text-button" onClick={retry}>Повторить</button>
      </div>
    );
  }
  if (state.data === undefined) return <p className="muted empty" role="status">Загрузка…</p>;
  return children(state.data);
}

function SummaryTable({ type, items, categoryName }: {
  type: TransactionType;
  items: SummaryItem[];
  categoryName: (code: string) => string;
}) {
  return (
    <div className="summary-group">
      <h3>{type === 'income' ? 'Доходы' : 'Расходы'}</h3>
      {items.length === 0 ? <p className="muted empty">Нет операций за этот период.</p> : (
        <table>
          <thead><tr><th scope="col">Категория</th><th scope="col" className="amount">Сумма</th></tr></thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.category}>
                <td>{categoryName(item.category)}</td>
                <td className="amount">{formatMoney(item.amount_minor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

type OpenDialog = { kind: 'add' | 'wallet' | 'transfer' | 'import' } | { kind: 'delete' | 'edit-category'; transaction: Transaction } | { kind: 'top-up'; walletId: number };
type Theme = 'light' | 'dark';

const pages = {
  overview: { label: 'Обзор', icon: 'home' },
  transactions: { label: 'Транзакции', icon: 'list' },
  wallets: { label: 'Счета', icon: 'wallet' },
  analytics: { label: 'Аналитика', icon: 'chart' },
} as const;

type Page = keyof typeof pages;
const pageKeys = Object.keys(pages) as Page[];

function readPage(search: string, walletsEnabled: boolean): Page {
  const params = new URLSearchParams(search);
  const page = pageKeys.find((key) => key === params.get('view'));
  if (page && (page !== 'wallets' || walletsEnabled)) return page;
  return filterParams(readFilters(search)).size ? 'transactions' : 'overview';
}

export function App({ api, account }: { api: Api; account?: ReactNode }) {
  const walletsEnabled = Boolean(api.wallets);
  const [page, setPage] = useState(() => readPage(window.location.search, walletsEnabled));
  const [percentDigits, setPercentDigits] = useState(() => {
    try {
      const saved = localStorage.getItem('expense-percent-digits');
      return saved === '1' || saved === '2' ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });

  function changePercentDigits(value: string) {
    setPercentDigits(Number(value));
    try {
      localStorage.setItem('expense-percent-digits', value);
    } catch {
      // Keep the setting for this session if storage is unavailable.
    }
  }

  const [theme, setTheme] = useState<Theme>(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const [filters, setFilters] = useState(() => {
    const current = readFilters(window.location.search);
    return readPage(window.location.search, walletsEnabled) === 'analytics' && !current.date_from && !current.date_to
      ? { ...current, ...presetPeriod('month') } : current;
  });
  const [filterFormKey, setFilterFormKey] = useState(0);
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [notice, setNotice] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [preventOverdraft, setPreventOverdraft] = useState<boolean | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [settingsRevision, setSettingsRevision] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('expense-theme', theme);
    } catch {
      // Theme still applies when storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice, revision]);

  useEffect(() => {
    function restoreLocation() {
      setNotice('');
      setPage(readPage(window.location.search, walletsEnabled));
      const restored = readFilters(window.location.search);
      setFilters(readPage(window.location.search, walletsEnabled) === 'analytics' && !restored.date_from && !restored.date_to
        ? { ...restored, ...presetPeriod('month') } : restored);
      setFilterFormKey((current) => current + 1);
    }
    window.addEventListener('popstate', restoreLocation);
    return () => window.removeEventListener('popstate', restoreLocation);
  }, [walletsEnabled]);

  const { date_from, date_to } = page === 'overview' ? defaultFilters : filters;
  const { category, wallet_id, sort } = page === 'transactions' ? filters : defaultFilters;
  const transactionKey = filterParams({ date_from, date_to, category, wallet_id, sort }).toString();
  const summaryKey = JSON.stringify([date_from, date_to]);
  const loadTransactions = useCallback(
    (signal: AbortSignal) => api.transactions({ date_from, date_to, category, wallet_id, sort }, signal),
    [api, date_from, date_to, category, wallet_id, sort],
  );
  const loadSummary = useCallback((signal: AbortSignal) => api.summary({ date_from, date_to }, signal), [api, date_from, date_to]);
  const loadYear = useCallback((signal: AbortSignal) =>
    api.summary({ date_from: '2026-01-01', date_to: '2026-12-31' }, signal), [api]);
  const year = useResource(page === 'analytics' ? loadYear : undefined, revision);
  const categories = useResource(api.categories, revision);
  const balance = useResource(page === 'overview' ? api.balance : undefined, revision);
  const transactions = useResource(page === 'overview' || page === 'transactions' || page === 'analytics' ? loadTransactions : undefined, revision, transactionKey);
  const summary = useResource(page === 'overview' || page === 'analytics' ? loadSummary : undefined, revision, summaryKey);
  const wallets = useResource(api.wallets?.list, revision);
  const transfers = useResource(page === 'wallets' ? api.wallets?.transfers : undefined, revision);
  const settings = useResource(settingsOpen ? api.settings?.get : undefined, settingsRevision, '', 0);

  useEffect(() => {
    if (settings.data) setPreventOverdraft(settings.data.prevent_overdraft);
  }, [settings.data]);

  useEffect(() => {
    const icons: Record<Page, string> = { overview: overviewIcon, transactions: transactionsIcon, wallets: walletsIcon, analytics: analyticsIcon };
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.type = 'image/svg+xml';
    link.href = icons[page];
  }, [page]);

  async function changeOverdraft(preventOverdraft: boolean) {
    if (!api.settings || settingsBusy) return;
    setSettingsBusy(true);
    setSettingsError('');
    setPreventOverdraft(preventOverdraft);
    try {
      await api.settings.update(preventOverdraft);
      setSettingsRevision((current) => current + 1);
    } catch (error) {
      setPreventOverdraft(settings.data?.prevent_overdraft ?? null);
      setSettingsError(error instanceof ApiError ? error.message : 'Не удалось сохранить настройку.');
    } finally {
      setSettingsBusy(false);
    }
  }


  function updateLocation(nextPage: Page, nextFilters: Filters) {
    setNotice('');
    const params = filterParams(nextFilters);
    if (nextPage !== 'overview' || params.size) params.set('view', nextPage);
    const url = new URL(window.location.href);
    const query = params.toString();
    if (query !== url.search.slice(1)) {
      url.search = query;
      window.history.pushState(null, '', url);
    }
    setPage(nextPage);
    setFilters(nextFilters);
  }

  const [toolsOpen, setToolsOpen] = useState(false);
  const selectableCategories = categories.data?.filter(item => !item.code.startsWith('opening_')) ?? [];
  const filterCount = [filters.date_from || filters.date_to, filters.wallet_id,
    filters.sort === 'asc', ...filters.category.split(',')].filter(Boolean).length;

  function applyFilters(next: Filters) {
    setToolsOpen(false);
    updateLocation(page, next);
  }

  function refresh() {
    setRevision((current) => current + 1);
  }

  function categoryName(code: string) {
    return categories.data?.find((category) => category.code === code)?.name ?? code;
  }

  function exportCsv() {
    if (!transactions.data) return;
    const cell = (value: string) => {
      const safe = /^[\s]*[=+@\-\t\r]/.test(value) ? "'" + value : value;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const rows = [
      ['Дата', 'Тип', 'Категория', 'Счёт', 'Сумма, ₽'],
      ...transactions.data.items.map((item) => [
        item.date, typeLabel[item.type], categoryName(item.category),
        wallets.data?.find((wallet) => wallet.id === item.wallet_id)?.name ?? '',
        (item.amount_minor / 100).toFixed(2),
      ]),
    ];
    const blob = new Blob(['\ufeff' + rows.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'transactions.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openDialog(next: OpenDialog) {
    setNotice('');
    setDialog(next);
  }

  function finishMutation(message: string) {
    setDialog(null);
    setNotice(message);
    refresh();
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <Brand />
          <button type="button" className="settings-button" aria-label="Настройки"
                  onClick={() => setSettingsOpen(true)}>
            <Icon name="settings" />
          </button>
        </div>
        {isDemo && <span className="demo-label">Деморежим</span>}
        <nav aria-label="Разделы приложения">
          {pageKeys.filter((key) => key !== 'wallets' || walletsEnabled).map((key) => (
            <button key={key} type="button" aria-current={page === key ? 'page' : undefined}
                    onClick={() => {
                      const next = key === 'analytics' && !filters.date_from && !filters.date_to
                        ? { ...filters, ...presetPeriod('month') } : filters;
                      updateLocation(key, next);
                      setFilterFormKey((current) => current + 1);
                    }}>
              <Icon name={pages[key].icon} />{pages[key].label}
            </button>
          ))}
        </nav>
      </aside>
      <main key={page} className="main-content">
        <div className="page-heading">
          <h1>{pages[page].label}</h1>
          {page === 'wallets' ? (
            <div className="actions">
              <button type="button" className="button" disabled={(wallets.data?.length ?? 0) < 2}
                      onClick={() => openDialog({ kind: 'transfer' })}>Перевод</button>
              <button type="button" className="button primary" onClick={() => openDialog({ kind: 'wallet' })}>
                <Icon name="plus" />Новый счёт
              </button>
            </div>
          ) : (
            <button type="button" className="button primary" disabled={!categories.data?.length || (walletsEnabled && !wallets.data?.length)}
                    onClick={() => openDialog({ kind: 'add' })}>
              <Icon name="plus" />Новая операция
            </button>
          )}
        </div>
        {wallets.error && page !== 'wallets' && (
          <div className="load-error">
            <p className="error" role="alert">Не удалось загрузить счета.</p>
            <button type="button" className="text-button" onClick={refresh}>Повторить</button>
          </div>
        )}
        {categories.error && page !== 'wallets' && (
          <div className="load-error">
            <p className="error" role="alert">Не удалось загрузить категории.</p>
            <button type="button" className="text-button" onClick={refresh}>Повторить</button>
          </div>
        )}
        <div role="status" className="notice">{notice}</div>

        {page === 'overview' && (
          <>
            <section className="panel balance" aria-labelledby="balance-title">
              <h2 id="balance-title">Баланс за всё время</h2>
              <Result state={balance} retry={refresh}>
                {(data) => (
                  <dl className="balance-values">
                    <div><dt>Общий баланс <Icon name="wallet" /></dt><dd>{formatMoney(data.balance_minor)}</dd></div>
                    <div><dt>Доходы <Icon name="income" /></dt><dd className="income">{formatMoney(data.income_minor)}</dd></div>
                    <div><dt>Расходы <Icon name="expense" /></dt><dd>{formatMoney(data.expense_minor)}</dd></div>
                  </dl>
                )}
              </Result>
            </section>

            <div className="dashboard-grid">
              <section className="panel" aria-labelledby="cash-chart-title">
                <div className="section-heading">
                  <h2 id="cash-chart-title">Доходы и расходы</h2>
                  <span className="muted">6 месяцев</span>
                </div>
                <Result state={transactions} retry={refresh}>{({ items }) => <CashChart items={items} />}</Result>
              </section>

              <section className="panel" aria-labelledby="spending-title">
                <h2 id="spending-title">Структура расходов</h2>
                <Result state={summary} retry={refresh}>
                  {({ items }) => <CategoryChart digits={percentDigits} type="expense" items={items} categoryName={categoryName} />}
                </Result>
              </section>
            </div>

            <section className="panel" aria-labelledby="recent-title">
              <div className="section-heading">
                <h2 id="recent-title">Последние операции</h2>
                <button type="button" className="text-button" onClick={() => updateLocation('transactions', defaultFilters)}>
                  Все операции ›
                </button>
              </div>
              <Result state={transactions} retry={refresh}>{({ items }) => <Recent items={items} categoryName={categoryName} />}</Result>
            </section>
          </>
        )}

        {page === 'wallets' && (
          <>
            <section className="panel" aria-labelledby="wallet-balances-title">
              <h2 id="wallet-balances-title">Остатки по счетам</h2>
              <Result state={wallets} retry={refresh}>
                {(items) => <WalletTable wallets={items} topUp={(id) => openDialog({ kind: 'top-up', walletId: id })} showTransactions={(id) => {
                  updateLocation('transactions', { ...defaultFilters, wallet_id: String(id) });
                  setFilterFormKey((current) => current + 1);
                }} />}
              </Result>
            </section>
            <section className="panel" aria-labelledby="transfers-title">
              <h2 id="transfers-title">История переводов</h2>
              {wallets.data && (
                <Result state={transfers} retry={refresh}>
                  {(items) => <TransferTable transfers={items} wallets={wallets.data ?? []} />}
                </Result>
              )}
            </section>
          </>
        )}

        {page === 'transactions' && (
          <section className="panel ledger" aria-labelledby="register-title" data-expanded={toolsOpen}>
            <div className="section-heading">
              <h2 id="register-title">Реестр транзакций</h2>
              <button type="button" className="button ledger-toggle" aria-expanded={toolsOpen}
                      onClick={() => setToolsOpen(open => !open)}>
                {toolsOpen ? 'Свернуть' : 'Фильтры и CSV'}{filterCount > 0 && !toolsOpen ? ' (' + filterCount + ')' : ''}
              </button>
              <div className="actions csv-actions">
                {transactions.data && <span className="muted">Записей: {transactions.data.count}</span>}
                {api.importCsv && <button type="button" className="button" onClick={() => openDialog({ kind: 'import' })}>Загрузить CSV</button>}
                <button type="button" className="button" disabled={!transactions.data || Boolean(transactions.error)} onClick={exportCsv}>Выгрузить CSV</button>
              </div>
            </div>
            <FiltersForm key={filterFormKey} filters={filters} categories={selectableCategories} wallets={wallets.data} onChange={applyFilters} />
            <Result state={transactions} retry={refresh}>
              {({ items }) => items.length === 0 ? <p className="muted empty">По выбранным фильтрам транзакций пока нет.</p> : (
                <div className="table-scroll" role="region" aria-label="Таблица транзакций" tabIndex={0}>
                  <table className="transactions-table">
                    <thead>
                      <tr>
                        <th scope="col" aria-sort={filters.sort === 'asc' ? 'ascending' : 'descending'}>Дата</th>
                        <th scope="col">Тип</th>
                        <th scope="col">Категория</th>
                        {walletsEnabled && <th scope="col">Счёт</th>}
                        <th scope="col" className="amount">Сумма</th>
                        <th scope="col" className="row-action">Действия</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => (
                        <tr key={item.id}>
                          <td className="date"><time dateTime={item.date}>{formatDate(item.date)}</time></td>
                          <td className="ledger-type">{typeLabel[item.type]}</td>
                          <td className="ledger-category">{categoryName(item.category)}</td>
                          {walletsEnabled && <td className="ledger-wallet">{wallets.data?.find((wallet) => wallet.id === item.wallet_id)?.name ?? "—"}</td>}
                          <td className={`amount transaction-amount ${item.type}`}>
                            {item.type === 'income' ? '+' : '−'}{formatMoney(item.amount_minor)}
                          </td>
                          <td className="row-action">
                            <button
                              type="button"
                              className="text-button"
                              disabled={!categories.data}
                              aria-label={`Изменить категорию транзакции «${categoryName(item.category)}», ${formatDate(item.date)}`}
                              onClick={() => openDialog({ kind: 'edit-category', transaction: item })}
                            >Изменить категорию</button>
                            <button
                              type="button"
                              className="text-button delete-button"
                              aria-label={`Удалить транзакцию «${categoryName(item.category)}», ${formatDate(item.date)}`}
                              onClick={() => openDialog({ kind: 'delete', transaction: item })}
                            >Удалить</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Result>
          </section>
        )}

        {page === 'analytics' && (
          <>
            <section className="panel" aria-labelledby="analysis-period-title">
              <h2 id="analysis-period-title">Период анализа</h2>
              <FiltersForm key={filterFormKey} filters={filters} categories={categories.data ?? []}
                           onChange={applyFilters} periodOnly />
            </section>
            {summary.data && categories.data && (
              <Advisor items={summary.data.items} categoryName={categoryName} />
            )}
            <div className="dashboard-grid">
              <section className="panel" aria-labelledby="expense-trend-title">
                <h2 id="expense-trend-title">Динамика расходов</h2>
                <Result state={transactions} retry={refresh}>
                  {({ items }) => <TransactionTrend type="expense" items={items} dateFrom={date_from} dateTo={date_to} />}
                </Result>
              </section>
              <section className="panel" aria-labelledby="filtered-spending-title">
                <h2 id="filtered-spending-title">Расходы по категориям</h2>
                <Result state={summary} retry={refresh}>
                  {({ items }) => <CategoryChart digits={percentDigits} type="expense" items={items} categoryName={categoryName} />}
                </Result>
              </section>
            </div>
            <div className="dashboard-grid">
              <section className="panel" aria-labelledby="income-trend-title">
                <h2 id="income-trend-title">Динамика доходов</h2>
                <Result state={transactions} retry={refresh}>
                  {({ items }) => <TransactionTrend type="income" items={items} dateFrom={date_from} dateTo={date_to} />}
                </Result>
              </section>
              <section className="panel" aria-labelledby="filtered-income-title">
                <h2 id="filtered-income-title">Доходы по категориям</h2>
                <Result state={summary} retry={refresh}>
                  {({ items }) => <CategoryChart digits={percentDigits} type="income" items={items} categoryName={categoryName} />}
                </Result>
              </section>
            </div>
            <section className="panel" aria-labelledby="summary-title">
              <div className="section-heading">
                <h2 id="summary-title">Итоги по категориям</h2>
                <span className="muted">{date_from || date_to
                  ? [date_from && `с ${formatDate(date_from)}`, date_to && `по ${formatDate(date_to)}`].filter(Boolean).join(' ')
                  : 'За всё время'}</span>
              </div>
              <Result state={summary} retry={refresh}>
                {({ items }) => (
                  <div className="summary-grid">
                    <SummaryTable type="income" items={items.filter((item) => item.type === 'income')} categoryName={categoryName} />
                    <SummaryTable type="expense" items={items.filter((item) => item.type === 'expense')} categoryName={categoryName} />
                  </div>
                )}
              </Result>
            </section>
            {year.data && year.data.count > 50 && categories.data && (
              <YearReview {...year.data} categoryName={categoryName} />
            )}
          </>
        )}
      </main>
      {settingsOpen && (
        <Dialog title="Настройки" busy={settingsBusy} onClose={() => setSettingsOpen(false)}>
          <div className="mobile-settings">
            {account}
            <a className="text-button" href="/docs" target="_blank" rel="noopener noreferrer">Документация</a>
            <a className="text-button" href="/legal/" target="_blank" rel="noopener noreferrer">Правовые документы</a>
            <a className="text-button" href="https://forms.yandex.ru/u/6b2880232c4f898df9d8b083" target="_blank" rel="noopener noreferrer">Обратная связь</a>
            {api.settings && (
              <div className="overdraft-setting">
                <div>
                  <strong>Запрет овердрафта</strong>
                  <p className="muted">Запретить операции, после которых баланс счёта станет отрицательным.</p>
                </div>
                {settings.error ? (
                  <button type="button" className="text-button" onClick={() => setSettingsRevision((value) => value + 1)}>Повторить</button>
                ) : (
                  <label className="switch-label">
                    <input type="checkbox" role="switch" aria-label="Запрет овердрафта"
                           checked={preventOverdraft ?? false}
                           disabled={preventOverdraft === null || settingsBusy}
                           onChange={(event) => changeOverdraft(event.target.checked)} />
                    <span>{preventOverdraft ? 'Включён' : 'Выключен'}</span>
                  </label>
                )}
                {(settingsError || settings.error) && <p className="error" role="alert">{settingsError || settings.error}</p>}
              </div>
            )}
            <label className="mobile-theme">
              <span className="mobile-settings-label">Точность процентов</span>
              <select value={percentDigits} onChange={event => changePercentDigits(event.target.value)}>
                <option value="0">Целые проценты (12%)</option>
                <option value="1">Один знак (12,3%)</option>
                <option value="2">Два знака (12,34%)</option>
              </select>
            </label>
            <div className="mobile-theme">
              <span className="mobile-settings-label">Тема оформления</span>
              <div className="theme-switch" role="group" aria-label="Тема оформления">
                <button type="button" aria-label="Светлая тема" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
                  <Icon name="sun" />Светлая
                </button>
                <button type="button" aria-label="Тёмная тема" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
                  <Icon name="moon" />Тёмная
                </button>
              </div>
            </div>
          </div>
          <div className="actions dialog-actions">
            <button type="button" className="button" disabled={settingsBusy} onClick={() => setSettingsOpen(false)}>Закрыть</button>
          </div>
        </Dialog>
      )}
      {dialog?.kind === 'top-up' && categories.data && wallets.data && (
        <AddTransaction api={api} categories={selectableCategories} wallets={wallets.data}
                        selectedWallet={String(dialog.walletId)} topUp
                        onClose={() => setDialog(null)} onSuccess={finishMutation} />
      )}
      {dialog?.kind === 'add' && categories.data && (
        <AddTransaction api={api} categories={selectableCategories} wallets={wallets.data} selectedWallet={page === 'transactions' ? filters.wallet_id : undefined} onClose={() => setDialog(null)} onSuccess={finishMutation} />
      )}
      {(dialog?.kind === 'wallet' || dialog?.kind === 'transfer') && api.wallets && (
        <WalletDialog kind={dialog.kind} api={api.wallets} wallets={wallets.data ?? []}
                      onClose={() => setDialog(null)} onSuccess={finishMutation} />
      )}
      {dialog?.kind === 'import' && api.importCsv && (
        <ImportDialog upload={api.importCsv} onClose={() => setDialog(null)} onSuccess={finishMutation} />
      )}
      {dialog?.kind === 'edit-category' && categories.data && (
        <EditCategory api={api} transaction={dialog.transaction} categories={selectableCategories}
                      onClose={() => setDialog(null)} onSuccess={finishMutation} />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteTransaction
          api={api}
          transaction={dialog.transaction}
          categoryName={categoryName(dialog.transaction.category)}
          onClose={() => setDialog(null)}
          onSuccess={finishMutation}
        />
      )}
    </div>
  );
}
