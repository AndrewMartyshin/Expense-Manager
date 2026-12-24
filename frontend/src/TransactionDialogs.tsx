import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ApiError } from './api';
import type { Api } from './api';
import { formatDate, formatMoney, isCalendarDate, parseAmount, today } from './model';
import type { Category, Transaction, TransactionInput, TransactionType, Wallet } from './model';

interface DialogProps {
  title: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function Dialog({ title, busy, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={(event) => {
      event.preventDefault();
      if (!busy) onClose();
    }}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}

interface MutationProps {
  api: Api;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

type InputField = keyof TransactionInput;
type FormErrors = Partial<Record<InputField, string>>;
const formFields: InputField[] = ['type', 'category', 'date', 'amount_minor'];

export function AddTransaction({ api, categories, wallets, selectedWallet, topUp = false, onClose, onSuccess }: MutationProps & {
  categories: Category[];
  wallets?: Wallet[];
  selectedWallet?: string;
  topUp?: boolean;
}) {
  const attempts = useRef(new Map<string, string>());
  const [walletId, setWalletId] = useState(
    () => wallets?.find((wallet) => String(wallet.id) === selectedWallet)?.id
      ?? wallets?.find((wallet) => wallet.is_default)?.id,
  );
  const [type, setType] = useState<TransactionType>(topUp ? 'income' : 'expense');
  const [category, setCategory] = useState(topUp ? 'uncategorized_income' : 'uncategorized_expense');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function clear(...fields: InputField[]) {
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
    setMessage('');
  }

  function fieldAttributes(field: InputField) {
    return {
      'aria-invalid': Boolean(errors[field]),
      'aria-describedby': errors[field] ? `${field}-error` : undefined,
    };
  }

  function fieldError(field: InputField) {
    return errors[field] && <span className="error" id={`${field}-error`} role="alert">{errors[field]}</span>;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    const checks: FormErrors = {};
    const amountMinor = parseAmount(amount.trim());
    if (!categories.some((item) => item.code === category && item.type === type)) {
      checks.category = 'Выберите категорию.';
    }
    if (!isCalendarDate(date)) checks.date = 'Укажите корректную дату.';
    else if (date > today()) checks.date = 'Дата не может быть в будущем.';
    if (amountMinor === null) checks.amount_minor = 'Введите сумму от 0,01 до 10 000 000 ₽, до двух знаков после запятой.';
    setErrors(checks);
    if (amountMinor === null || Object.keys(checks).length) return;

    setBusy(true);
    try {
      const input: TransactionInput = { type, category, date, amount_minor: amountMinor, wallet_id: walletId };
      if (topUp) {
        const signature = JSON.stringify(input);
        const key = attempts.current.get(signature)
          ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
        attempts.current.set(signature, key);
        input.idempotency_key = key;
      }
      await api.add(input);
      onSuccess(topUp ? 'Счёт пополнен.' : 'Транзакция добавлена.');
    } catch (error) {
      if (error instanceof ApiError) {
        const issues: FormErrors = {};
        for (const field of formFields) {
          const issue = error.fields.find((item) => item.field === field);
          if (issue) issues[field] = issue.message;
        }
        setErrors(issues);
        if (Object.keys(issues).length === 0) setMessage(error.message);
      } else {
        setMessage('Не удалось сохранить транзакцию. Попробуйте ещё раз.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={topUp ? "Пополнить счёт" : "Новая транзакция"} busy={busy} onClose={onClose}>
      <form onSubmit={save} noValidate>
        <fieldset className="transaction-form" disabled={busy}>
          {!topUp && <div className="type-field">
            <span>Тип</span>
            <div className="type-buttons" role="group" aria-label="Тип транзакции">
              {(['expense', 'income'] as const).map((value) => (
                <button key={value} type="button" className={`type-button ${value}`}
                        aria-pressed={type === value} onClick={() => {
                          if (type === value) return;
                          setType(value);
                          setCategory(value === 'income' ? 'uncategorized_income' : 'uncategorized_expense');
                          clear('type', 'category');
                        }}>
                  <span aria-hidden="true">{value === 'expense' ? '↑' : '↓'}</span>
                  {value === 'expense' ? 'Расход' : 'Доход'}
                </button>
              ))}
            </div>
            {fieldError('type')}
          </div>}
          <label>
            Категория
            <select value={category} required {...fieldAttributes('category')} onChange={(event) => {
              setCategory(event.target.value);
              clear('category');
            }}>
              <option value="">Выберите категорию</option>
              {categories.filter((item) => item.type === type).map((item) => (
                <option key={item.code} value={item.code}>{item.name}</option>
              ))}
            </select>
            {fieldError('category')}
          </label>
          {wallets && (
            <label>
              Счёт
              <select value={walletId} onChange={(event) => setWalletId(Number(event.target.value))}>
                {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
              </select>
            </label>
          )}
          <label>
            Дата
            <input type="date" value={date} max={today()} required {...fieldAttributes('date')} onChange={(event) => {
              setDate(event.target.value);
              clear('date');
            }} />
            {fieldError('date')}
          </label>
          <label>
            Сумма, ₽
            <input inputMode="decimal" value={amount} required placeholder="0,00" {...fieldAttributes('amount_minor')} onChange={(event) => {
              setAmount(event.target.value);
              clear('amount_minor');
            }} />
            {fieldError('amount_minor')}
          </label>
        </fieldset>
        {message && <p className="error" role="alert">{message}</p>}
        <div className="actions dialog-actions">
          <button className="button" type="button" onClick={onClose} disabled={busy}>Отмена</button>
          <button className="button primary" type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </div>
      </form>
    </Dialog>
  );
}

interface DeleteProps extends MutationProps {
  transaction: Transaction;
  categoryName: string;
}

export function DeleteTransaction({ api, transaction, categoryName, onClose, onSuccess }: DeleteProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api.remove(transaction.id);
      onSuccess('Транзакция удалена.');
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Не удалось удалить транзакцию. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Удалить транзакцию?" busy={busy} onClose={onClose}>
      <p>{categoryName} · {formatDate(transaction.date)} · {formatMoney(transaction.amount_minor)}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions dialog-actions">
        <button className="button" type="button" onClick={onClose} disabled={busy}>Отмена</button>
        <button className="button danger" type="button" onClick={remove} disabled={busy}>{busy ? 'Удаляем…' : 'Удалить'}</button>
      </div>
    </Dialog>
  );
}

export function EditCategory({ api, transaction, categories, onClose, onSuccess }: MutationProps & {
  transaction: Transaction;
  categories: Category[];
}) {
  const [category, setCategory] = useState(transaction.category.startsWith('opening_') ? '' : transaction.category);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.updateCategory(transaction.id, category);
      onSuccess('Категория изменена.');
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Не удалось изменить категорию.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Изменить категорию" busy={busy} onClose={onClose}>
      <form onSubmit={save}>
        <fieldset className="transaction-form" disabled={busy}>
          <label>
            Категория
            <select value={category} onChange={(event) => setCategory(event.target.value)} required>
              {!category && <option value="">Выберите категорию</option>}
              {categories.filter((item) => item.type === transaction.type).map((item) => (
                <option key={item.code} value={item.code}>{item.name}</option>
              ))}
            </select>
          </label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions dialog-actions">
          <button className="button" type="button" onClick={onClose} disabled={busy}>Отмена</button>
          <button className="button primary" type="submit" disabled={busy || !category || category === transaction.category}>
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
