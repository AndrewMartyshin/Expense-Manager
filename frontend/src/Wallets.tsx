import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from './api';
import type { WalletApi } from './api';
import { formatDate, formatMoney, isCalendarDate, parseAmount, today } from './model';
import type { Transfer, Wallet } from './model';
import { Dialog } from './TransactionDialogs';

export function WalletTable({ wallets, showTransactions, topUp }: {
  wallets: Wallet[];
  showTransactions: (id: number) => void;
  topUp: (id: number) => void;
}) {
  return (
    <div className="table-scroll" role="region" aria-label="Таблица счетов" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Счёт</th><th scope="col" className="amount">Остаток</th><th scope="col">Операции</th></tr></thead>
        <tbody>
          {wallets.map((wallet) => (
            <tr key={wallet.id}>
              <td>{wallet.name}</td>
              <td className="amount">{formatMoney(wallet.balance_minor)}</td>
              <td>
                <button type="button" className="text-button" aria-label={`Пополнить счёт «${wallet.name}»`}
                        onClick={() => topUp(wallet.id)}>Пополнить</button>
                <button type="button" className="text-button" aria-label={`Операции по счёту «${wallet.name}»`}
                        onClick={() => showTransactions(wallet.id)}>Показать</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TransferTable({ transfers, wallets }: { transfers: Transfer[]; wallets: Wallet[] }) {
  if (!transfers.length) return <p className="muted empty">Переводов пока нет.</p>;
  const walletNames = new Map(wallets.map((wallet) => [wallet.id, wallet.name]));
  return (
    <div className="table-scroll" role="region" aria-label="Таблица переводов" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Дата</th><th scope="col">Со счёта</th><th scope="col">На счёт</th><th scope="col" className="amount">Сумма</th></tr></thead>
        <tbody>
          {transfers.map((transfer) => (
            <tr key={transfer.id}>
              <td className="date"><time dateTime={transfer.date}>{formatDate(transfer.date)}</time></td>
              <td>{walletNames.get(transfer.from_wallet_id)}</td>
              <td>{walletNames.get(transfer.to_wallet_id)}</td>
              <td className="amount">{formatMoney(transfer.amount_minor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WalletDialog({ kind, api, wallets, onClose, onSuccess }: {
  kind: 'wallet' | 'transfer';
  api: WalletApi;
  wallets: Wallet[];
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [name, setName] = useState('');
  const [from, setFrom] = useState(wallets[0]?.id);
  const [to, setTo] = useState(wallets[1]?.id);
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const attempts = useRef(new Map<string, string>());
  const creating = kind === 'wallet';
  const title = creating ? 'Новый счёт' : 'Перевод между счетами';

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (creating) {
        await api.create(name.trim());
        onSuccess('Счёт создан.');
        return;
      }
      const amountMinor = parseAmount(amount.trim());
      if (from === undefined || to === undefined || from === to) {
        setError('Выберите два разных счёта.');
        return;
      }
      if (amountMinor === null) {
        setError('Введите сумму от 0,01 до 10 000 000 ₽, до двух знаков после запятой.');
        return;
      }
      if (!isCalendarDate(date) || date > today()) {
        setError('Укажите корректную дату перевода.');
        return;
      }
      const input = { from_wallet_id: from, to_wallet_id: to, amount_minor: amountMinor, date };
      const signature = JSON.stringify(input);
      const key = attempts.current.get(signature)
        ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      attempts.current.set(signature, key);
      await api.transfer({ ...input, idempotency_key: key });
      onSuccess('Перевод выполнен.');
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Не удалось сохранить данные.');
    } finally {
      setBusy(false);
    }
  }

  const options = wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>);
  return (
    <Dialog title={title} busy={busy} onClose={onClose}>
      <form onSubmit={save}>
        <fieldset className="transaction-form" disabled={busy}>
          {creating ? (
            <label>
              Название
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
            </label>
          ) : (
            <>
              <label>
                Со счёта
                <select value={from} onChange={(event) => setFrom(Number(event.target.value))}>{options}</select>
              </label>
              <label>
                На счёт
                <select value={to} onChange={(event) => setTo(Number(event.target.value))}>{options}</select>
              </label>
              <label>
                Дата
                <input type="date" value={date} onChange={(event) => setDate(event.target.value)} max={today()} required />
              </label>
              <label>
                Сумма, ₽
                <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
              </label>
            </>
          )}
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions dialog-actions">
          <button type="button" className="button" onClick={onClose} disabled={busy}>Отмена</button>
          <button className="button primary" type="submit" disabled={busy || (creating && !name.trim())}>
            {busy ? 'Сохранение…' : creating ? 'Создать счёт' : 'Перевести'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
