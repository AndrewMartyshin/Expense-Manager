import { useState } from 'react';
import { ApiError, authApi } from './api';
import { Brand, Icon } from './Dashboard';
import { parseAmount } from './model';

type Row = { id: number; name: string; balance: string };
const initialRows: Row[] = [{ id: 0, name: 'Основной', balance: '0' }];

export function Onboarding({ onComplete }: { onComplete: () => void }) {
  const [rows, setRows] = useState(initialRows);
  const [nextId, setNextId] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function update(id: number, field: 'name' | 'balance', value: string) {
    setRows((current) => current.map((row) => row.id === id ? { ...row, [field]: value } : row));
    setError('');
  }

  async function save(skip = false) {
    if (busy) return;
    const wallets: { name: string; balance_minor: number }[] = [];
    const names = new Set<string>();
    if (!skip) {
      for (const row of rows) {
        const name = row.name.trim();
        const value = row.balance.trim();
        const negative = value.startsWith('-');
        const unsigned = negative ? value.slice(1) : value;
        const amount = /^0+(?:[,.]0{1,2})?$/.test(unsigned) ? 0 : parseAmount(unsigned);
        if (!name || Array.from(name).length > 80 || names.has(name) || amount === null) {
          setError('Укажите разные названия и остатки от −10 000 000 до 10 000 000 ₽, до двух знаков после запятой.');
          return;
        }
        names.add(name);
        wallets.push({ name, balance_minor: negative ? -amount : amount });
      }
    }
    setBusy(true);
    setError('');
    try {
      await authApi.completeOnboarding(wallets);
      onComplete();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Не удалось сохранить счета. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="site-header"><div className="container header-inner"><Brand /></div></header>
      <main className="container onboarding-content">
        <section className="panel" aria-labelledby="onboarding-title">
          <h1 id="onboarding-title">Ваши счета</h1>
          <p className="muted onboarding-intro">Добавьте счета и укажите их текущие остатки. Начальные остатки появятся в истории операций.</p>
          <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <fieldset className="onboarding-list" disabled={busy}>
              {rows.map((row, index) => (
                <div className="onboarding-row" key={row.id}>
                  <label>Название счёта
                    <input value={row.name} maxLength={80} readOnly={row.id === 0} required
                           onChange={(event) => update(row.id, 'name', event.target.value)} />
                  </label>
                  <label>Остаток, ₽
                    <input inputMode="decimal" value={row.balance} required
                           onChange={(event) => update(row.id, 'balance', event.target.value)} />
                  </label>
                  {index > 0 && <button type="button" className="text-button delete-button"
                    aria-label={`Убрать счёт ${row.name || index + 1}`}
                    onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}>Убрать</button>}
                </div>
              ))}
              <button type="button" className="button onboarding-add" disabled={rows.length >= 50} onClick={() => {
                setRows((current) => [...current, { id: nextId, name: '', balance: '0' }]);
                setNextId((value) => value + 1);
              }}><Icon name="plus" />Добавить счёт</button>
            </fieldset>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="actions onboarding-actions">
              <button type="submit" className="button primary" disabled={busy}>{busy ? 'Сохранение…' : 'Продолжить'}</button>
              <button type="button" className="text-button" disabled={busy} onClick={() => void save(true)}>Пропустить</button>
            </div>
          </form>
        </section>
      </main>
    </>
  );
}
