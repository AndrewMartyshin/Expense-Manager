import { formatDate, formatMoney, today } from './model';
import type { SummaryItem, Transaction } from './model';

const colors = ['#4388e8', '#42a779', '#9b83d5', '#d6a04c', '#60a7b5', '#9298a4'];
const paths: Record<string, string> = {
  settings: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z M9.7 3.4l.5-1.4h3.6l.5 1.4.3 1.2c.6.2 1.2.4 1.7.7l1.1-.6 1.3-.6 2.5 2.5-.6 1.3-.6 1.1c.3.5.5 1.1.7 1.7l1.2.3 1.4.5v3.6l-1.4.5-1.2.3c-.2.6-.4 1.2-.7 1.7l.6 1.1.6 1.3-2.5 2.5-1.3-.6-1.1-.6c-.5.3-1.1.5-1.7.7l-.3 1.2-.5 1.4h-3.6l-.5-1.4-.3-1.2c-.6-.2-1.2-.4-1.7-.7l-1.1.6-1.3.6-2.5-2.5.6-1.3.6-1.1c-.3-.5-.5-1.1-.7-1.7l-1.2-.3-1.4-.5v-3.6l1.4-.5 1.2-.3c.2-.6.4-1.2.7-1.7l-.6-1.1-.6-1.3 2.5-2.5 1.3.6 1.1.6c.5-.3 1.1-.5 1.7-.7z',
  wallet: 'M3 6h16a2 2 0 0 1 2 2v12H5a2 2 0 0 1-2-2V6zm0 0 14-3v3 M21 11h-6v5h6',
  home: 'M3 10 12 3l9 7v11h-6v-7H9v7H3z',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1',
  chart: 'M4 20V12h4v8zm6 0V4h4v16zm6 0V8h4v12z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2 M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10',
  moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z',
  plus: 'M12 5v14M5 12h14',
  income: 'M12 3v17m-6-6 6 6 6-6', expense: 'M12 21V4m-6 6 6-6 6 6',
  groceries: 'M3 4h2l3 12h11l3-9H6 M9 21h1m8 0h1',
  transport: 'M5 17V5q7-4 14 0v12zM5 10h14M8 17l-2 4m10-4 2 4',
  salary: 'M3 7h18v13H3zM8 7V3h8v4M3 12h18',
  housing: 'M3 10 12 3l9 7v11H3z',
};
export function Icon({ name }: { name: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] ?? paths.wallet} />
    </svg>
  );
}

export function Brand() {
  return <span className="brand"><span className="brand-icon"><Icon name="wallet" /></span>ExpenseManager</span>;
}

const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'short', timeZone: 'UTC' });

export function CashChart({ items }: { items: Transaction[] }) {
  const [year, month] = today().split('-').map(Number);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 6 + index, 1));
    return {
      key: date.toISOString().slice(0, 7),
      label: monthLabel.format(date),
      income: 0,
      expense: 0,
    };
  });
  const byMonth = new Map(months.map((month) => [month.key, month]));
  for (const { date, type, amount_minor } of items) {
    const month = byMonth.get(date.slice(0, 7));
    if (month) month[type] += amount_minor;
  }
  const max = Math.max(1, ...months.flatMap(({ income, expense }) => [income, expense]));

  return (
    <>
      <div className="bar-chart" role="img" aria-label="Доходы и расходы за шесть месяцев">
        {months.map(({ key, label, income, expense }) => (
          <div className="bar-column" key={key}>
            <div className="bar-pair">
              <div className="bar bar-income" style={{ height: `${income / max * 100}%` }}
                   title={`Доходы: ${formatMoney(income)}`} />
              <div className="bar bar-expense" style={{ height: `${expense / max * 100}%` }}
                   title={`Расходы: ${formatMoney(expense)}`} />
            </div>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <div className="chart-legend">
        <span><i className="income-dot" />Доходы</span>
        <span><i className="expense-dot" />Расходы</span>
      </div>
    </>
  );
}

type CategoryName = (code: string) => string;

export function SpendingChart({ items, categoryName }: { items: SummaryItem[]; categoryName: CategoryName }) {
  const rows = items
    .filter(({ type, amount_minor }) => type === 'expense' && amount_minor > 0)
    .sort((a, b) => b.amount_minor - a.amount_minor);
  const total = rows.reduce((sum, { amount_minor }) => sum + amount_minor, 0);
  if (total === 0) return <p className="muted empty">Расходов пока нет.</p>;

  let offset = 0;
  const slices = rows.map(({ category, amount_minor }, index) => {
    const share = amount_minor / total * 100;
    const slice = { category, share, offset, color: colors[index % colors.length] };
    offset += share;
    return slice;
  });

  return (
    <div className="spending">
      <div className="donut">
        <svg viewBox="0 0 120 120" role="img" aria-label={`Расходы: ${formatMoney(total)}`}>
          {slices.map(({ category, share, offset, color }) => (
            <circle key={category} cx="60" cy="60" r="47" fill="none" stroke={color} strokeWidth="17"
                    pathLength="100" strokeDasharray={`${share} ${100 - share}`}
                    strokeDashoffset={-offset} transform="rotate(-90 60 60)" />
          ))}
        </svg>
        <div className="donut-center"><strong>{formatMoney(total)}</strong><span>Всего</span></div>
      </div>
      <div className="spending-legend">
        {slices.map(({ category, share, color }) => (
          <div key={category}>
            <i style={{ background: color }} />
            <span>{categoryName(category)}</span>
            <strong>{Math.round(share)}%</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Recent({ items, categoryName }: { items: Transaction[]; categoryName: CategoryName }) {
  if (!items.length) return <p className="muted empty">Операций пока нет.</p>;

  return (
    <ul className="recent-list">
      {items.slice(0, 5).map(({ id, category, type, date, amount_minor }) => (
        <li className="recent-row" key={id}>
          <span className={`category-icon ${type}`}><Icon name={category} /></span>
          <div>
            <strong>{categoryName(category)}</strong>
            <time className="muted" dateTime={date}>{formatDate(date)}</time>
          </div>
          <strong className={`amount ${type}`}>{type === 'income' ? '+' : '−'}{formatMoney(amount_minor)}</strong>
        </li>
      ))}
    </ul>
  );
}
