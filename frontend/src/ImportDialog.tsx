import { useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from './api';
import { Dialog } from './TransactionDialogs';

export function ImportDialog({ upload, onClose, onSuccess }: {
  upload: (file: File) => Promise<{ count: number }>;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('Размер файла не должен превышать 2 МБ.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const result = await upload(file);
      onSuccess(`Загружено операций: ${result.count}.`);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Не удалось загрузить файл.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Загрузка CSV" busy={busy} onClose={onClose}>
      <div className="import-guide">
        <p>Используйте файл выгрузки из приложения или создайте CSV в UTF-8 с разделителем «;».</p>
        <p>Первая строка и пример операции</p>
        <pre>{'Дата;Тип;Категория;Счёт;Сумма, ₽\n2025-12-01;Расход;Продукты;Основной;450.50'}</pre>
        <p>Дата — ГГГГ-ММ-ДД. Тип — «Доход» или «Расход». Укажите существующие категорию и счёт. Сумма в рублях, например 450.50 или 450,50. До 1000 операций в файле. Повторная загрузка добавит операции ещё раз.</p>
      </div>
      <form onSubmit={submit}>
        <fieldset className="transaction-form" disabled={busy}>
          <label>Файл CSV<input type="file" accept=".csv,text/csv" required onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setError('');
          }} /></label>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions dialog-actions">
          <button type="button" className="button" disabled={busy} onClick={onClose}>Отмена</button>
          <button type="submit" className="button primary" disabled={!file || busy}>{busy ? 'Загрузка…' : 'Загрузить'}</button>
        </div>
      </form>
    </Dialog>
  );
}
