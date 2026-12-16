import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LiquidGlassFilter } from '@zakisheriff/liquid-glass';
import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installKhmerDates } from './khmerDates';
import { sayIfUpdated, watchForUpdates } from './services/appUpdate';
import './fonts.css';
// The package's styles come first so the app's own (Tailwind utilities such as mt-3 on a Button) win where both set the same thing:
// the package sets margin: 0 on its buttons, which was cancelling every margin a screen gave one.
import '@zakisheriff/liquid-glass/styles.css';
import './index.css';

// Chrome has no Khmer date data ("2026 M12 27" instead of "27 ធ្នូ 2026"): put it in before anything is shown.
installKhmerDates();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, gcTime: 10 * 60_000, refetchOnWindowFocus: true, networkMode: 'offlineFirst' },
  },
});

// An installed app can stay open in the background for days: it looks for a new version, and moves to it when nothing would be lost.
watchForUpdates(() => queryClient.isMutating());
sayIfUpdated();

const SharedPlacePage = lazy(() => import('./components/views/SharedPlace').then((m) => ({ default: m.SharedPlacePage })));

// A share link (/s/<token>) opens a page of its own: no sign-in, no app around it.
const shared = /^\/s\/([A-Za-z0-9]{6,32})\/?$/.exec(window.location.pathname)?.[1];

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Could not find root element to mount to');

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      {shared ? (
        <Suspense fallback={null}>
          <SharedPlacePage token={shared} />
        </Suspense>
      ) : (
        <LiquidGlassFilter>
          <App />
        </LiquidGlassFilter>
      )}
    </QueryClientProvider>
  </React.StrictMode>,
);
