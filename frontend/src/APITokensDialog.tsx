import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from './api';
import type { APIToken, TokenApi, TokenScope } from './api';
import { Dialog } from './TransactionDialogs';

const apiDocsUrl = 'https://zaborshikov.github.io/Expense-Manager-Docs/API.html';

const scopeLabels: Record<TokenScope, string> = {
  read: 'Только чтение',
  read_write: 'Чтение и запись',
};
const expiration = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });

function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'Попробуйте ещё раз.';
}

function APITokensDialog({ api, onClose }: { api: TokenApi; onClose: () => void }) {
  const [tokens, setTokens] = useState<APIToken[] | null>(null);
  const [created, setCreated] = useState<(APIToken & { token: string }) | null>(null);
  const [scope, setScope] = useState<TokenScope>('read');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.list(controller.signal).then((items) => {
      if (!controller.signal.aborted) setTokens(items);
    }).catch((error) => {
      if (!controller.signal.aborted) setError(errorMessage(error));
    });
    return () => controller.abort();
  }, [api, revision]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const item = await api.create({ name, scope });
      const { token, ...metadata } = item;
      setTokens((current) => [metadata, ...(current ?? [])]);
      setCreated({ ...metadata, token });
      setName('');
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: number) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.revoke(id);
      setTokens((current) => current?.filter((token) => token.id !== id) ?? []);
      setCreated((current) => current?.id === id ? null : current);
      setNotice('Токен отозван.');
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setNotice('Токен скопирован.');
    } catch {
      setNotice('Выделите значение в поле и скопируйте его.');
    }
  }

  return (
    <Dialog title="API-токены" busy={busy} onClose={onClose}>
      <p>
        <a className="text-button" href={`${apiDocsUrl}#операции-и-отчёты-веб-интерфейса`}
           target="_blank" rel="noopener noreferrer">
          Маршруты операций и отчётов
        </a>
      </p>
      <form onSubmit={create}>
        <fieldset className="transaction-form" disabled={busy || tokens === null}>
          <label>
            Название токена
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required />
          </label>
          <label>
            Права доступа
            <select value={scope} onChange={(event) => setScope(event.target.value as TokenScope)}>
              <option value="read">{scopeLabels.read}</option>
              <option value="read_write">{scopeLabels.read_write}</option>
            </select>
          </label>
          <div className="actions">
            <button className="button primary" type="submit">Создать токен</button>
            <span className="muted">Действует 30 дней</span>
          </div>
        </fieldset>
      </form>

      {created && (
        <div className="issued-token">
          <label>
            Новый токен
            <input value={created.token} readOnly onFocus={(event) => event.currentTarget.select()} />
          </label>
          <p className="muted">Скопируйте токен сейчас. Он показывается один раз.</p>
          <button type="button" className="button" onClick={() => copy(created.token)}>Скопировать</button>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {tokens === null && !error && <p className="muted" role="status">Загрузка…</p>}
      {tokens === null && error && (
        <button type="button" className="text-button" onClick={() => {
          setError('');
          setRevision((value) => value + 1);
        }}>Повторить</button>
      )}
      {tokens?.length === 0 && <p className="muted">Активных и истёкших токенов пока нет.</p>}
      {!!tokens?.length && (
        <ul className="api-token-list" aria-label="Выданные токены">
          {tokens.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <span className="muted">
                  {scopeLabels[item.scope]} · {Date.parse(item.expires_at) <= Date.now() ? 'Истёк' : `До ${expiration.format(new Date(item.expires_at))}`}
                </span>
              </div>
              <button type="button" className="text-button delete-button" disabled={busy}
                      aria-label={`Отозвать токен «${item.name}»`} onClick={() => revoke(item.id)}>Отозвать</button>
            </li>
          ))}
        </ul>
      )}
      <div className="notice" role="status">{notice}</div>
      <div className="actions dialog-actions">
        <button type="button" className="button" disabled={busy} onClick={onClose}>Закрыть</button>
      </div>
    </Dialog>
  );
}

export function TokenManagementButton({ api }: { api: TokenApi }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="button" type="button" onClick={() => setOpen(true)}>API-токены</button>
      <a className="text-button" href={apiDocsUrl} target="_blank" rel="noopener noreferrer">
        Документация API
      </a>
      {open && <APITokensDialog api={api} onClose={() => setOpen(false)} />}
    </>
  );
}
