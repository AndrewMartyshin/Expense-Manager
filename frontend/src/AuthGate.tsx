import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, authApi, createHttpApi } from './api';
import type { User } from './api';
import { App } from './App';
import { TokenManagementButton } from './APITokensDialog';
import { Brand } from './Dashboard';
import { Onboarding } from './Onboarding';

function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Попробуйте ещё раз.';
}

function AuthForm({ onSuccess }: { onSuccess: (user: User) => void }) {
  const [register, setRegister] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const title = register ? 'Регистрация' : 'Вход';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    setPending(true);
    setError('');
    try {
      const user = register
        ? await authApi.register({ name: String(form.get('name')), email, password })
        : await authApi.login({ email, password });
      onSuccess(user);
    } catch (error) {
      setError(message(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="container auth-content">
      <section className="panel" aria-labelledby="auth-title">
        <h1 id="auth-title">{title}</h1>
        <form className="auth-form" onSubmit={submit}>
          <small className="muted">
            {register ? "Создавая аккаунт, вы принимаете " : ""}<a href="/legal/#terms" target="_blank" rel="noopener noreferrer">Пользовательское соглашение</a>{". "}
            <a href="/legal/#privacy" target="_blank" rel="noopener noreferrer">Политика обработки данных</a>
          </small>
          <fieldset disabled={pending}>
            {register && (
              <label>Имя<input name="name" autoComplete="name" maxLength={80} required /></label>
            )}
            <label>
              Электронная почта
              <input name="email" type="email" autoComplete="username" maxLength={254} required />
            </label>
            <div className="password-field">
              <label htmlFor="auth-password">Пароль</label>
              <div className="password-control">
                <input
                  id="auth-password"
                  key={title}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={register ? 'new-password' : 'current-password'}
                  minLength={register ? 12 : undefined}
                  maxLength={72}
                  aria-describedby={register ? 'password-hint' : undefined}
                  required
                />
                <button type="button" className="text-button password-toggle"
                        aria-controls="auth-password" aria-pressed={showPassword}
                        onClick={() => setShowPassword((visible) => !visible)}>
                  {showPassword ? 'Скрыть' : 'Показать'}
                </button>
              </div>
            </div>
            {register && <p id="password-hint" className="muted">Не менее 12 символов.</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <button className="button primary" type="submit">
              {pending ? 'Подождите…' : register ? 'Создать аккаунт' : 'Войти'}
            </button>
          </fieldset>
        </form>
        <button
          className="text-button auth-switch"
          type="button"
          disabled={pending}
          onClick={() => {
            setRegister(!register);
            setShowPassword(false);
            setError('');
          }}
        >
          {register ? 'Уже есть аккаунт? Войти' : 'Зарегистрироваться'}
        </button>
      </section>
    </main>
  );
}

type Session = { state: 'loading' | 'guest' } | { state: 'error'; error: string } | { state: 'signed-in'; user: User };

export function AuthGate() {
  const [session, setSession] = useState<Session>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [onboarding, setOnboarding] = useState<'loading' | 'pending' | 'done' | 'error'>('loading');
  const [onboardingAttempt, setOnboardingAttempt] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const api = useMemo(() => {
    if (session.state !== 'signed-in') return undefined;
    return createHttpApi(session.user.id, () => {
      setSession((current) => current === session ? { state: 'guest' } : current);
    });
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    authApi.me(controller.signal).then((user) => {
      if (!controller.signal.aborted) setSession({ state: 'signed-in', user });
    }).catch((error) => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        setSession({ state: 'guest' });
      } else {
        setSession({ state: 'error', error: message(error) });
      }
    });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (session.state !== 'signed-in') return;
    const controller = new AbortController();
    setOnboarding('loading');
    authApi.onboarding(controller.signal).then(({ pending }) => {
      if (!controller.signal.aborted) setOnboarding(pending ? 'pending' : 'done');
    }).catch((error) => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) setSession({ state: 'guest' });
      else setOnboarding('error');
    });
    return () => controller.abort();
  }, [session, onboardingAttempt]);

  async function logout() {
    setLoggingOut(true);
    setLogoutError('');
    try {
      await authApi.logout();
      setSession({ state: 'guest' });
    } catch (error) {
      setLogoutError(message(error));
    } finally {
      setLoggingOut(false);
    }
  }

  if (session.state === 'signed-in' && api) {
    if (onboarding === 'pending') return <Onboarding onComplete={() => setOnboarding('done')} />;
    if (onboarding !== 'done') return (
      <main className="container auth-content">
        <section className="panel">
          {onboarding === 'loading' ? <p role="status">Загрузка…</p> : (
            <div className="load-error">
              <p className="error" role="alert">Не удалось загрузить настройки счетов.</p>
              <button type="button" className="text-button" onClick={() => setOnboardingAttempt((value) => value + 1)}>Повторить</button>
              <button type="button" className="text-button" onClick={logout} disabled={loggingOut}>Выйти</button>
              {logoutError && <p className="error" role="alert">{logoutError}</p>}
            </div>
          )}
        </section>
      </main>
    );
    return (
      <App api={api} account={
        <div className="account-controls">
          <div className="actions">
            <span className="account-name">{session.user.name}</span>
            <button className="button" type="button" disabled={loggingOut} onClick={logout}>
              {loggingOut ? 'Выходим…' : 'Выйти'}
            </button>
          </div>
          <TokenManagementButton api={api.tokens} />
          {logoutError && <p className="error" role="alert">{logoutError}</p>}
        </div>
      } />
    );
  }

  return (
    <>
      <header className="site-header"><div className="container header-inner"><Brand /></div></header>
      {session.state === 'loading' && (
        <main className="container auth-content"><p className="muted" role="status">Загрузка…</p></main>
      )}
      {session.state === 'error' && (
        <main className="container auth-content">
          <div className="load-error">
            <p className="error" role="alert">{session.error}</p>
            <button type="button" className="text-button" onClick={() => {
              setSession({ state: 'loading' });
              setAttempt((value) => value + 1);
            }}>Повторить</button>
          </div>
        </main>
      )}
      {session.state === 'guest' && <AuthForm onSuccess={(user) => {
        setLogoutError('');
        setSession({ state: 'signed-in', user });
      }} />}
    </>
  );
}
