import settingsIcon from './icons/settings.svg';
import { formatDate, formatMoney, today } from './model';
import type { SummaryItem, Transaction, TransactionType } from './model';

const colors = ['#4388e8', '#42a779', '#9b83d5', '#d6a04c', '#60a7b5', '#9298a4'];
const paths: Record<string, string> = {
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
  if (name === 'settings') return <img className="icon settings-icon" src={settingsIcon} alt="" />;
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] ?? paths.wallet} />
    </svg>
  );
}

export function Brand() {
  return <span className="brand"><span className="brand-icon"><Icon name="wallet" /></span><span className="brand-name">ExpenseManager</span></span>;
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

const millisecondsPerDay = 86_400_000;
const trendDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const chartLabels = {
  income: { total: 'Доходы', empty: 'За этот период доходов нет.' },
  expense: { total: 'Расходы', empty: 'За этот период расходов нет.' },
};

export function TransactionTrend({ items, type, dateFrom, dateTo }: {
  type: TransactionType;
  items: Transaction[];
  dateFrom: string;
  dateTo: string;
}) {
  const matching = items.filter((item) => item.type === type);
  if (!matching.length) return <p className="muted empty">{chartLabels[type].empty}</p>;

  const dateIndex = (date: string) => Date.parse(date) / millisecondsPerDay;
  let earliest = matching[0].date;
  let latest = earliest;
  for (const { date } of matching) {
    if (date < earliest) earliest = date;
    if (date > latest) latest = date;
  }
  const first = dateIndex(dateFrom || earliest);
  const last = dateIndex(dateTo || latest);
  const days = last - first + 1;
  const step = days <= 7 ? 1 : Math.max(7, Math.ceil(days / 49) * 7);
  const totals = Array<number>(Math.ceil(days / step)).fill(0);
  for (const { date, amount_minor } of matching) {
    const index = Math.floor((dateIndex(date) - first) / step);
    totals[index] += amount_minor;
  }

  const crossesYears = new Date(first * millisecondsPerDay).getUTCFullYear() !== new Date(last * millisecondsPerDay).getUTCFullYear();
  const formatDay = (day: number) => crossesYears ? formatDate(new Date(day * millisecondsPerDay).toISOString().slice(0, 10))
    : trendDate.format(day * millisecondsPerDay);
  const max = Math.max(...totals);
  return (
    <ul className={`transaction-trend transaction-trend--${type}`}>
      {totals.map((amount, index) => {
        const start = first + index * step;
        const end = Math.min(start + step - 1, last);
        return (
          <li key={start}>
            <span>{start === end ? formatDay(start) : `${formatDay(start)} – ${formatDay(end)}`}</span>
            <span className="transaction-trend-track" aria-hidden="true">
              <span style={{ width: `${amount / max * 100}%` }} />
            </span>
            <strong>{formatMoney(amount)}</strong>
          </li>
        );
      })}
    </ul>
  );
}

type CategoryName = (code: string) => string;

export function CategoryChart({ items, categoryName, type, digits }: { digits: number; items: SummaryItem[]; categoryName: CategoryName; type: TransactionType }) {
  const rows = items
    .filter((item) => item.type === type && item.amount_minor > 0)
    .sort((a, b) => b.amount_minor - a.amount_minor);
  const total = rows.reduce((sum, { amount_minor }) => sum + amount_minor, 0);
  if (total === 0) return <p className="muted empty">{chartLabels[type].empty}</p>;

  const format = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const threshold = 10 ** -digits;
  function formatShare(share: number) {
    if (share > 0 && share < threshold) return '<' + format.format(threshold) + '%';
    return format.format(share) + '%';
  }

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
        <svg viewBox="0 0 120 120" role="img" aria-label={`${chartLabels[type].total}: ${formatMoney(total)}`}>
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
            <strong>{formatShare(share)}</strong>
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
