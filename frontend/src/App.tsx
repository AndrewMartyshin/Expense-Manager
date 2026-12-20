import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, isDemo } from './api';
import type { Api } from './api';
import { Brand, CashChart, Icon, Recent, SpendingChart } from './Dashboard';
import { FiltersForm } from './FiltersForm';
import { defaultFilters, filterParams, formatDate, formatMoney, readFilters, typeLabel } from './model';
import type { Filters, SummaryItem, Transaction, TransactionType } from './model';
import { AddTransaction, DeleteTransaction } from './TransactionDialogs';

type Resource<T> = { data?: T; error?: string };

function useResource<T>(load: ((signal: AbortSignal) => Promise<T>) | undefined, revision: number): Resource<T> {
  const [state, setState] = useState<Resource<T> & { load: typeof load }>({ load });

  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    setState((current) => current.load === load && current.data !== undefined ? current : { load });
    load(controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ load, data });
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setState({ load, error: error instanceof ApiError ? error.message : 'Не удалось загрузить данные.' });
      }
    });
    return () => controller.abort();
  }, [load, revision]);

  return load && state.load === load ? state : {};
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

type OpenDialog = { kind: 'add' } | { kind: 'delete'; transaction: Transaction };
type Theme = 'light' | 'dark';

const pages = {
  overview: { label: 'Обзор', icon: 'home' },
  transactions: { label: 'Транзакции', icon: 'list' },
  analytics: { label: 'Аналитика', icon: 'chart' },
} as const;

type Page = keyof typeof pages;
const pageKeys = Object.keys(pages) as Page[];

function readPage(search: string): Page {
  const params = new URLSearchParams(search);
  const page = pageKeys.find((key) => key === params.get('view'));
  if (page) return page;
  return filterParams(readFilters(search)).size ? 'transactions' : 'overview';
}

export function App({ api, account }: { api: Api; account?: ReactNode }) {
  const [page, setPage] = useState(() => readPage(window.location.search));
  const [theme, setTheme] = useState<Theme>(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const [filters, setFilters] = useState(() => readFilters(window.location.search));
  const [filterFormKey, setFilterFormKey] = useState(0);
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('expense-theme', theme);
    } catch {
      // Theme still applies when storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    function restoreLocation() {
      setPage(readPage(window.location.search));
      setFilters(readFilters(window.location.search));
      setFilterFormKey((current) => current + 1);
    }
    window.addEventListener('popstate', restoreLocation);
    return () => window.removeEventListener('popstate', restoreLocation);
  }, []);

  const transactionFilters = page === 'overview' ? defaultFilters : filters;
  const { date_from, date_to } = page === 'overview' ? defaultFilters : filters;
  const loadTransactions = useCallback((signal: AbortSignal) => api.transactions(transactionFilters, signal), [api, transactionFilters]);
  const loadSummary = useCallback((signal: AbortSignal) => api.summary({ date_from, date_to }, signal), [api, date_from, date_to]);
  const categories = useResource(api.categories, revision);
  const balance = useResource(page === 'overview' ? api.balance : undefined, revision);
  const transactions = useResource(page === 'analytics' ? undefined : loadTransactions, revision);
  const summary = useResource(page === 'transactions' ? undefined : loadSummary, revision);

  function updateLocation(nextPage: Page, nextFilters: Filters) {
    const params = filterParams(nextFilters);
    if (nextPage !== 'overview' || params.size) params.set('view', nextPage);
    const url = new URL(window.location.href);
    const query = params.toString();
    if (query === url.search.slice(1)) return;
    url.search = query;
    window.history.pushState(null, '', url);
    setPage(nextPage);
    setFilters(nextFilters);
  }

  function applyFilters(next: Filters) {
    updateLocation(page, next);
  }

  function refresh() {
    setRevision((current) => current + 1);
  }

  function categoryName(code: string) {
    return categories.data?.find((category) => category.code === code)?.name ?? code;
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
        <Brand />
        {isDemo && <span className="demo-label">Деморежим</span>}
        <nav aria-label="Разделы приложения">
          {pageKeys.map((key) => (
            <button key={key} type="button" aria-current={page === key ? 'page' : undefined}
                    onClick={() => updateLocation(key, filters)}>
              <Icon name={pages[key].icon} />{pages[key].label}
            </button>
          ))}
        </nav>
        <div className="sidebar-controls">
          {account}
          <div className="theme-switch" role="group" aria-label="Тема оформления">
            <button type="button" aria-label="Светлая тема" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
              <Icon name="sun" />Светлая
            </button>
            <button type="button" aria-label="Тёмная тема" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
              <Icon name="moon" />Тёмная
            </button>
          </div>
        </div>
      </aside>
      <main className="main-content">
        <div className="page-heading">
          <h1>{pages[page].label}</h1>
          <button type="button" className="button primary" disabled={!categories.data?.length}
                  onClick={() => openDialog({ kind: 'add' })}>
            <Icon name="plus" />Новая операция
          </button>
        </div>
        {categories.error && (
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
                  {({ items }) => <SpendingChart items={items} categoryName={categoryName} />}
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

        {page === 'transactions' && (
          <section className="panel" aria-labelledby="register-title">
            <div className="section-heading">
              <h2 id="register-title">Реестр транзакций</h2>
              {transactions.data && <span className="muted">Записей: {transactions.data.count}</span>}
            </div>
            <FiltersForm key={filterFormKey} filters={filters} categories={categories.data ?? []} onChange={applyFilters} />
            <Result state={transactions} retry={refresh}>
              {({ items }) => items.length === 0 ? <p className="muted empty">По выбранным фильтрам транзакций пока нет.</p> : (
                <div className="table-scroll" role="region" aria-label="Таблица транзакций" tabIndex={0}>
                  <table className="transactions-table">
                    <thead>
                      <tr>
                        <th scope="col" aria-sort={filters.sort === 'asc' ? 'ascending' : 'descending'}>Дата</th>
                        <th scope="col">Тип</th>
                        <th scope="col">Категория</th>
                        <th scope="col" className="amount">Сумма</th>
                        <th scope="col" className="row-action">Действия</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => (
                        <tr key={item.id}>
                          <td className="date"><time dateTime={item.date}>{formatDate(item.date)}</time></td>
                          <td>{typeLabel[item.type]}</td>
                          <td>{categoryName(item.category)}</td>
                          <td className={`amount transaction-amount ${item.type}`}>
                            {item.type === 'income' ? '+' : '−'}{formatMoney(item.amount_minor)}
                          </td>
                          <td className="row-action">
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
            <section className="panel" aria-labelledby="filtered-spending-title">
              <h2 id="filtered-spending-title">Структура расходов за выбранный период</h2>
              <Result state={summary} retry={refresh}>
                {({ items }) => <SpendingChart items={items} categoryName={categoryName} />}
              </Result>
            </section>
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
          </>
        )}
      </main>
      {dialog?.kind === 'add' && categories.data && (
        <AddTransaction api={api} categories={categories.data} onClose={() => setDialog(null)} onSuccess={finishMutation} />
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
