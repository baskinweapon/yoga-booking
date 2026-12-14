import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError } from './api/client';
import { App } from './app/App';
import { NavProvider } from './app/nav';
import { ToastProvider } from './components/ui/Toast';
import { I18nProvider } from './i18n/core';
import { initTelegram } from './lib/telegram';
import './styles/index.css';

initTelegram();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 4xx повторять бессмысленно
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
      staleTime: 5_000,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <NavProvider>
            <I18nProvider>
              <App />
            </I18nProvider>
          </NavProvider>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  </StrictMode>,
);
