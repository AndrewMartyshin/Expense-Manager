import { formatMoney, formatDate } from './model';
import type { Transaction, SummaryItem } from './model';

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
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] ?? paths.wallet}/></svg>;
}
export function CashChart({ items }: { items: Transaction[] }) {
  const months = Array.from({length: 6}, (_, i) => {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
    const rows = items.filter(t => t.date.startsWith(key));
    return { label: d.toLocaleDateString('ru-RU', {month:'short'}), income: rows.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount_minor,0), expense: rows.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount_minor,0) };
  });
  const max = Math.max(1, ...months.flatMap(m=>[m.income,m.expense]));
  return <><div className="bar-chart" aria-label="Доходы и расходы за шесть месяцев">{months.map(m=><div className="bar-column" key={m.label}><div className="bar-pair"><div className="bar bar-income" style={{height:`${m.income/max*100}%`}} title={`Доходы: ${formatMoney(m.income)}`}/><div className="bar bar-expense" style={{height:`${m.expense/max*100}%`}} title={`Расходы: ${formatMoney(m.expense)}`}/></div><span>{m.label}</span></div>)}</div><div className="chart-legend"><span><i className="income-dot"/>Доходы</span><span><i className="expense-dot"/>Расходы</span></div></>;
}
export function SpendingChart({ items, categoryName }: {items: SummaryItem[]; categoryName: (code:string)=>string}) {
  const rows = items.filter(t=>t.type==='expense' && t.amount_minor>0).sort((a,b)=>b.amount_minor-a.amount_minor);
  const total = rows.reduce((s,t)=>s+t.amount_minor,0);
  let offset=0;
  return total ? <div className="spending"><div className="donut"><svg viewBox="0 0 120 120" role="img" aria-label={`Расходы: ${formatMoney(total)}`}>{rows.map((r,i)=>{const length=r.amount_minor/total*100; const start=offset; offset+=length; return <circle key={r.category} cx="60" cy="60" r="47" fill="none" stroke={colors[i%colors.length]} strokeWidth="17" pathLength="100" strokeDasharray={`${length} ${100-length}`} strokeDashoffset={-start} transform="rotate(-90 60 60)"/>;})}</svg><div className="donut-center"><strong>{formatMoney(total)}</strong><span>Всего</span></div></div><div className="spending-legend">{rows.map((r,i)=><div key={r.category}><i style={{background:colors[i%colors.length]}}/><span>{categoryName(r.category)}</span><strong>{Math.round(r.amount_minor/total*100)}%</strong></div>)}</div></div> : <p className="muted empty">Расходов пока нет.</p>;
}
export function Recent({items, categoryName}: {items:Transaction[]; categoryName:(code:string)=>string}) {
  return items.length ? <div className="recent-list">{items.slice(0,5).map(t=><div className="recent-row" key={t.id}><span className={`category-icon ${t.type}`}><Icon name={t.category}/></span><div><strong>{categoryName(t.category)}</strong><span className="muted">{formatDate(t.date)}</span></div><strong className={`amount ${t.type}`}>{t.type==='income'?'+':'−'}{formatMoney(t.amount_minor)}</strong></div>)}</div> : <p className="muted empty">Операций пока нет.</p>;
}
