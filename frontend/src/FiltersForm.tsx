import { useState } from 'react';
import type { FormEvent } from 'react';
import { defaultFilters, presetPeriod } from './model';
import type { Category, Filters, Wallet } from './model';

interface Props {
  filters: Filters;
  categories: Category[];
  onChange: (filters: Filters) => void;
  periodOnly?: boolean;
  wallets?: Wallet[];
}

export function FiltersForm({ filters, categories, wallets, onChange, periodOnly = false }: Props) {
  const [draft, setDraft] = useState(filters);
  const [error, setError] = useState('');

  function update<K extends keyof Filters>(field: K, value: Filters[K]) {
    setError('');
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.date_from && draft.date_to && draft.date_from > draft.date_to) {
      setError('Дата окончания должна совпадать с датой начала или быть позже неё.');
      return;
    }
    onChange(draft);
  }

  return (
    <form className="filters" onSubmit={apply} aria-label={periodOnly ? 'Период анализа' : 'Фильтры транзакций'}>
      <label>
        Дата с
        <input type="date" max="9999-12-31" value={draft.date_from} onChange={(event) => update('date_from', event.target.value)} />
      </label>
      <label>
        Дата по
        <input
          type="date"
          max="9999-12-31"
          value={draft.date_to}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'filter-error' : undefined}
          onChange={(event) => update('date_to', event.target.value)}
        />
      </label>
      {!periodOnly && (
        <>
          <label>
            Категория
            <select value={draft.category} onChange={(event) => update('category', event.target.value)}>
              <option value="">Все категории</option>
              {draft.category && !categories.some((category) => category.code === draft.category) && (
                <option value={draft.category}>{draft.category}</option>
              )}
              {categories.map((category) => <option key={category.code} value={category.code}>{category.name}</option>)}
            </select>
          </label>
          {wallets && (
            <label>
              Счёт
              <select value={draft.wallet_id ?? ''} onChange={(event) => update('wallet_id', event.target.value)}>
                <option value="">Все счета</option>
                {draft.wallet_id && !wallets.some((wallet) => String(wallet.id) === draft.wallet_id) && (
                  <option value={draft.wallet_id}>Счёт недоступен</option>
                )}
                {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
              </select>
            </label>
          )}
          <label>
            Сортировка
            <select value={draft.sort} onChange={(event) => update('sort', event.target.value === 'asc' ? 'asc' : 'desc')}>
              <option value="desc">Сначала новые</option>
              <option value="asc">Сначала старые</option>
            </select>
          </label>
        </>
      )}
      <label>
        Выбрать месяц
        <input type="month" onChange={(event) => {
          const month = event.target.value;
          if (!/^\d{4}-\d{2}$/.test(month)) return;
          const [year, number] = month.split('-').map(Number);
          const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
          const next = { ...draft, date_from: month + '-01', date_to: month + '-' + String(lastDay).padStart(2, '0') };
          setDraft(next);
          setError('');
          onChange(next);
        }} />
      </label>
      <div className="actions filter-actions" aria-label="Быстрый выбор периода">
        {([
          ['week', 'Последняя неделя'],
          ['month', 'Последний месяц'],
          ['previous', 'Предыдущий месяц'],
        ] as const).map(([preset, label]) => (
          <button key={preset} type="button" className="button" onClick={() => {
            const next = { ...draft, ...presetPeriod(preset) };
            setDraft(next);
            setError('');
            onChange(next);
          }}>{label}</button>
        ))}
      </div>
      <div className="actions filter-actions">
        <button type="submit" className="button">Применить</button>
        <button type="button" className="text-button" onClick={() => {
          const reset = periodOnly ? { ...filters, date_from: '', date_to: '' } : defaultFilters;
          setDraft(reset);
          setError('');
          onChange(reset);
        }}>Сбросить</button>
      </div>
      {error && <p className="error filter-error" id="filter-error" role="alert">{error}</p>}
    </form>
  );
}
