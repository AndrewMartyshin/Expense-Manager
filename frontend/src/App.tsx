import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, isDemo } from './api';
import type { Api } from './api';
import { Icon, CashChart, SpendingChart, Recent } from './Dashboard';
import { defaultFilters } from './model';
import { FiltersForm } from './FiltersForm';
import { filterParams, formatDate, formatMoney, readFilters, typeLabel } from './model';
import type { Filters, SummaryItem, Transaction, TransactionType } from './model';
import { AddTransaction, DeleteTransaction } from './TransactionDialogs';

type Resource<T> = { data?: T; error?: string };

function useResource<T>(load: (signal: AbortSignal) => Promise<T>, revision: number): Resource<T> {
  const [state, setState] = useState<Resource<T> & { load: typeof load }>({ load });

  useEffect(() => {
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

  return state.load === load ? state : {};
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

export function App({ api }: { api: Api }) {
  const [page, setPage] = useState<'overview' | 'transactions' | 'analytics'>(() => window.location.search ? 'transactions' : 'overview');
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('expense-theme') ?? 'light'; } catch { return 'light'; } });
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem('expense-theme', theme); } catch {} }, [theme]);
  const [filters, setFilters] = useState(() => readFilters(window.location.search));
  const [filterFormKey, setFilterFormKey] = useState(0);
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    function restoreFilters() {
      setFilters(readFilters(window.location.search));
      setFilterFormKey((current) => current + 1);
    }
    window.addEventListener('popstate', restoreFilters);
    return () => window.removeEventListener('popstate', restoreFilters);
  }, []);

  const { date_from, date_to } = filters;
  const loadTransactions = useCallback((signal: AbortSignal) => api.transactions(filters, signal), [api, filters]);
  const loadSummary = useCallback((signal: AbortSignal) => api.summary({ date_from, date_to }, signal), [api, date_from, date_to]);
  const loadOverview = useCallback((signal: AbortSignal) => api.transactions(defaultFilters, signal), [api]);
  const loadOverviewSummary = useCallback((signal: AbortSignal) => api.summary({date_from:'', date_to:''}, signal), [api]);
  const overview = useResource(loadOverview, revision);
  const overviewSummary = useResource(loadOverviewSummary, revision);
  const categories = useResource(api.categories, revision);
  const balance = useResource(api.balance, revision);
  const transactions = useResource(loadTransactions, revision);
  const summary = useResource(loadSummary, revision);

  function applyFilters(next: Filters) {
    const query = filterParams(next).toString();
    const url = new URL(window.location.href);
    if (query === url.search.slice(1)) return;
    url.search = query;
    window.history.pushState(null, '', url);
    setFilters(next);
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
    <>
      <aside className="sidebar">
        <div className="brand"><span className="brand-icon"><Icon name="wallet"/></span>ExpenseManager</div>
        {isDemo && <span className="demo-label">Деморежим</span>}
        <nav aria-label="Разделы приложения">
          <button className={page==='overview'?'active':''} aria-current={page==='overview'?'page':undefined} onClick={()=>setPage('overview')}><Icon name="home"/>Обзор</button>
          <button className={page==='transactions'?'active':''} aria-current={page==='transactions'?'page':undefined} onClick={()=>setPage('transactions')}><Icon name="list"/>Транзакции</button>
          <button className={page==='analytics'?'active':''} aria-current={page==='analytics'?'page':undefined} onClick={()=>setPage('analytics')}><Icon name="chart"/>Аналитика</button>
        </nav>
        <div className="theme-switch" aria-label="Тема оформления"><button aria-label="Светлая тема" aria-pressed={theme==='light'} onClick={()=>setTheme('light')}><Icon name="sun"/>Светлая</button><button aria-label="Тёмная тема" aria-pressed={theme==='dark'} onClick={()=>setTheme('dark')}><Icon name="moon"/>Тёмная</button></div>
      </aside>
      <main className="main-content">
        <div className="page-heading"><div><h1>{page==='overview'?'Обзор':page==='transactions'?'Транзакции':'Аналитика'}</h1><p className="muted">{page==='overview'?'Ваши финансы под контролем':page==='transactions'?'История доходов и расходов':'Распределение финансов по категориям'}</p></div>
          <button type="button" className="button primary" disabled={!categories.data?.length} onClick={() => openDialog({ kind: 'add' })}><Icon name="plus"/> Новая операция</button>
        </div>
        <div role="status">{notice && <p className="notice">{notice}</p>}</div>
        {page==='overview' && <>
        <section className="panel balance" aria-labelledby="balance-title">
          <h2 id="balance-title">Баланс за всё время</h2>
          <Result state={balance} retry={refresh}>
            {(data) => (
              <dl className="balance-values">
                <div><dt>Общий баланс <Icon name="wallet"/></dt><dd>{formatMoney(data.balance_minor)}</dd></div>
                <div><dt>Доходы <Icon name="income"/></dt><dd className="income">{formatMoney(data.income_minor)}</dd></div>
                <div><dt>Расходы <Icon name="expense"/></dt><dd className="expense">{formatMoney(data.expense_minor)}</dd></div>
              </dl>
            )}
          </Result>
        </section>

        <div className="dashboard-grid">
          <section className="panel"><div className="section-heading"><h2>Доходы и расходы</h2><span className="muted">6 месяцев</span></div><Result state={overview} retry={refresh}>{({items})=><CashChart items={items}/>}</Result></section>
          <section className="panel"><h2>Структура расходов</h2><Result state={overviewSummary} retry={refresh}>{({items})=><SpendingChart items={items} categoryName={categoryName}/>}</Result></section>
        </div>
        <section className="panel"><div className="section-heading"><h2>Последние операции</h2><button className="text-button" onClick={()=>setPage('transactions')}>Все операции ›</button></div><Result state={overview} retry={refresh}>{({items})=><Recent items={items} categoryName={categoryName}/>}</Result></section>
        </>}
        {page==='transactions' &&
        <section className="panel" aria-labelledby="register-title">
          <div className="section-heading">
            <h2 id="register-title">Реестр транзакций</h2>
            {transactions.data && <span className="muted">Записей: {transactions.data.count}</span>}
          </div>
          {categories.error && (
            <div className="load-error">
              <p className="error" role="alert">Не удалось загрузить категории.</p>
              <button type="button" className="text-button" onClick={refresh}>Повторить</button>
            </div>
          )}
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

        }
        {page==='analytics' && <>
        <section className="panel"><h2>Период анализа</h2><FiltersForm key={filterFormKey} filters={filters} categories={categories.data ?? []} onChange={applyFilters}/></section>
        <section className="panel"><h2>Структура расходов за выбранный период</h2><Result state={summary} retry={refresh}>{({items})=><SpendingChart items={items} categoryName={categoryName}/>}</Result></section>
        <section className="panel" aria-labelledby="summary-title">
          <div className="section-heading">
            <h2 id="summary-title">Итоги по категориям</h2>
            <span className="muted">{date_from || date_to
              ? [date_from && `с ${formatDate(date_from)}`, date_to && `по ${formatDate(date_to)}`].filter(Boolean).join(' ')
              : 'За всё время'}</span>
          </div>
          {filters.category && <p className="muted summary-note">Сводка включает все категории за выбранный период.</p>}
          <Result state={summary} retry={refresh}>
            {({ items }) => (
              <div className="summary-grid">
                <SummaryTable type="income" items={items.filter((item) => item.type === 'income')} categoryName={categoryName} />
                <SummaryTable type="expense" items={items.filter((item) => item.type === 'expense')} categoryName={categoryName} />
              </div>
            )}
          </Result>
        </section>
        </>}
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
    </>
  );
}
