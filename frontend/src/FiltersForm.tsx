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

  const selected = draft.category.split(',').filter(Boolean);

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
          <details className="category-filter">
            <summary>Категории · {selected.length ? 'Выбрано: ' + selected.length : 'Все категории'}</summary>
            <div className="category-groups">
              {(['expense', 'income'] as const).map(type => (
                <fieldset key={type}>
                  <legend>{type === 'expense' ? 'Расходы' : 'Доходы'}</legend>
                  {categories.filter(category => category.type === type).map(({ code, name }) => (
                    <label className="switch-label" key={code}>
                      <input type="checkbox" checked={selected.includes(code)}
                        onChange={event => update('category', (event.target.checked
                          ? [...selected, code]
                          : selected.filter(value => value !== code)).join(','))} />
                      {name}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
            <button type="button" className="text-button" onClick={() => update('category', '')}>
              Снять все галочки
            </button>
          </details>
        </>
      )}
      <div className="actions filter-actions period-presets" aria-label="Быстрый выбор периода">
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
