import { ApiError } from './api';
import { today } from './model';
import type { Api } from './api';
import type { Category, Period, SummaryItem, Transaction } from './model';

const storageKey = 'expense-manager-demo-transactions-v1';

const categories: Category[] = [
  { code: 'uncategorized_income', name: 'Без категории', type: 'income' },
  { code: 'uncategorized_expense', name: 'Без категории', type: 'expense' },
  { code: 'salary', name: 'Зарплата', type: 'income' },
  { code: 'freelance', name: 'Подработка', type: 'income' },
  { code: 'gifts', name: 'Подарки', type: 'income' },
  { code: 'other_income', name: 'Прочие доходы', type: 'income' },
  { code: 'groceries', name: 'Продукты', type: 'expense' },
  { code: 'transport', name: 'Транспорт', type: 'expense' },
  { code: 'housing', name: 'Жильё', type: 'expense' },
  { code: 'health', name: 'Здоровье', type: 'expense' },
  { code: 'entertainment', name: 'Развлечения', type: 'expense' },
  { code: 'education', name: 'Образование', type: 'expense' },
  { code: 'clothing', name: 'Одежда', type: 'expense' },
  { code: 'other_expense', name: 'Прочие расходы', type: 'expense' },
];

function seed(): Transaction[] {
  const samples = [
    { category: 'groceries', type: 'expense', amount_minor: 248_500, daysAgo: 0 },
    { category: 'transport', type: 'expense', amount_minor: 72_000, daysAgo: 1 },
    { category: 'freelance', type: 'income', amount_minor: 850_000, daysAgo: 2 },
    { category: 'groceries', type: 'expense', amount_minor: 186_750, daysAgo: 4 },
    { category: 'housing', type: 'expense', amount_minor: 2_400_000, daysAgo: 7 },
    { category: 'salary', type: 'income', amount_minor: 6_500_000, daysAgo: 7 },
  ] as const;

  return samples.map(({ daysAgo, ...sample }, index) => {
    const date = new Date(`${today()}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - daysAgo);
    return {
      ...sample,
      id: `demo-${samples.length - index}`,
      date: date.toISOString().slice(0, 10),
      created_at: date.toISOString(),
    };
  });
}

let transactions = seed();
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
  if (Array.isArray(saved)) transactions = saved;
} catch {
  // The demo also works without browser storage.
}

function save(items: Transaction[]) {
  transactions = items;
  try {
    localStorage.setItem(storageKey, JSON.stringify(items));
  } catch {
    // Keep changes in memory when browser storage is unavailable.
  }
}

function inPeriod({ date }: Transaction, { date_from, date_to }: Period) {
  return (!date_from || date >= date_from) && (!date_to || date <= date_to);
}

export const demoApi: Api = {
  async categories() {
    return categories;
  },
  async transactions(filters) {
    const selected = filters.category.split(',').filter(Boolean);
    const direction = filters.sort === 'asc' ? 1 : -1;
    const items = transactions.filter((item) =>
      inPeriod(item, filters) && (!selected.length || selected.includes(item.category)),
    );
    items.sort((a, b) => direction * (a.date.localeCompare(b.date) || a.id.localeCompare(b.id)));
    return { items, count: items.length };
  },
  async balance() {
    let income_minor = 0;
    let expense_minor = 0;
    for (const item of transactions) {
      if (item.type === 'income') income_minor += item.amount_minor;
      else expense_minor += item.amount_minor;
    }
    return { income_minor, expense_minor, balance_minor: income_minor - expense_minor };
  },
  async summary(period) {
    const totals = new Map<string, SummaryItem>();
    const matching = transactions.filter((item) => inPeriod(item, period));
    for (const item of matching) {
      const key = `${item.type}:${item.category}`;
      const amountMinor = (totals.get(key)?.amount_minor ?? 0) + item.amount_minor;
      totals.set(key, { type: item.type, category: item.category, amount_minor: amountMinor });
    }
    return { items: [...totals.values()], count: matching.length };
  },
  async add(input) {
    const item = { ...input, id: crypto.randomUUID(), created_at: new Date().toISOString() };
    save([...transactions, item]);
    return item;
  },
  async updateCategory(id, category) {
    const item = transactions.find((transaction) => transaction.id === id);
    if (!item) throw new ApiError('Эта транзакция уже удалена.');
    if (!categories.some((candidate) => candidate.code === category && candidate.type === item.type)) {
      throw new ApiError('Выберите категорию для типа этой операции.');
    }
    save(transactions.map((transaction) => transaction.id === id ? { ...transaction, category } : transaction));
  },
  async remove(id) {
    const items = transactions.filter((item) => item.id !== id);
    if (items.length === transactions.length) throw new ApiError('Эта транзакция уже удалена.');
    save(items);
  },
};
