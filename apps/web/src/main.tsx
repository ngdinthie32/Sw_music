import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {Theme} from '@astryxdesign/core';
import {neutralTheme} from '@astryxdesign/theme-neutral/built';
import App from './App';

import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './tokens.css';
import './styles.css';
import './visual.css';
import './queue.css';
import './search.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Theme theme={neutralTheme} mode="dark">
        <App />
      </Theme>
    </BrowserRouter>
  </StrictMode>
);
