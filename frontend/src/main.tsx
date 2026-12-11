import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadApi } from './api';
import './styles.css';

const root = createRoot(document.getElementById('root')!);

loadApi().then((api) => {
  root.render(
    <StrictMode>
      <App api={api} />
    </StrictMode>,
  );
}).catch(() => {
  root.render(<main className="container" role="alert">Ошибка запуска. Перезагрузите страницу.</main>);
});
