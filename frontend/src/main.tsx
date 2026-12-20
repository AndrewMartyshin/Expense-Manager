import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { isDemo } from './api';
import { AuthGate, SiteHeader } from './AuthGate';
import './styles.css';

const root = createRoot(document.getElementById('root')!);

if (isDemo) {
  import('./demo').then(({ demoApi }) => {
    root.render(
      <StrictMode>
        <SiteHeader><span className="demo-label">Деморежим</span></SiteHeader>
        <App api={demoApi} />
      </StrictMode>,
    );
  }).catch(() => {
    root.render(<main className="container" role="alert">Ошибка запуска. Перезагрузите страницу.</main>);
  });
} else {
  root.render(<StrictMode><AuthGate /></StrictMode>);
}
