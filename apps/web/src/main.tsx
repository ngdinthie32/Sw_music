import './utils/randomUuid';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import './tokens.css';
import './styles.css';
import './queue.css';
import './search.css';
import App from './App';

if (typeof window !== 'undefined' && window.location.hostname === '127.0.0.1') {
  const nextUrl = new URL(window.location.href);
  nextUrl.hostname = 'localhost';
  window.location.replace(nextUrl.href);
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>
  );
}
