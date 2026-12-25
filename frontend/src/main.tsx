import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { isDemo } from './api';
import { AuthGate } from './AuthGate';
import './styles.css';

try {
  if (localStorage.getItem('expense-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
} catch {
  // Keep the default theme when storage is unavailable.
}

const root = createRoot(document.getElementById('root')!);

if (isDemo) {
  import('./demo').then(({ demoApi }) => {
    root.render(
      <StrictMode>
        <App api={demoApi} />
      </StrictMode>,
    );
  }).catch(() => {
    root.render(<main className="container" role="alert">Ошибка запуска. Перезагрузите страницу.</main>);
  });
} else {
  root.render(<StrictMode><AuthGate /></StrictMode>);
}
