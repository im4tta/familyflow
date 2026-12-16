/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<string | { url: string; revision: string | null }> };
const sw = self;

sw.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST); // replaced with the build's file list

// App shell: any page navigation gets index.html (the router runs in the browser). API calls are never intercepted.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }));

// Last known family data, so the app still opens without a connection. Cleared on sign-out.
registerRoute(
  ({ url }) => url.pathname === '/api/bootstrap',
  new NetworkFirst({ cacheName: 'api-bootstrap', networkTimeoutSeconds: 4, plugins: [new ExpirationPlugin({ maxEntries: 1 })] }),
);

// Font files carry a content hash in their name, so a cached copy never goes stale (the two the app always uses are pre-cached).
registerRoute(
  ({ request }) => request.destination === 'font',
  new CacheFirst({ cacheName: 'fonts', plugins: [new ExpirationPlugin({ maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 })] }),
);

// Photo URLs carry a content hash, so a cached copy is never stale.
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/photo/'),
  new CacheFirst({ cacheName: 'photos', plugins: [new ExpirationPlugin({ maxEntries: 150, maxAgeSeconds: 60 * 60 * 24 * 90 })] }),
);

interface PushPayload {
  id?: number;
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  /** Buttons under the notification (phones that show them), and the signed note the "✅ Given" button sends back. */
  actions?: { action: string; title: string }[];
  give?: string;
  /** Where "🕐 Other time" opens: the dose sheet for that medicine and planned time. */
  pick?: string;
}

sw.addEventListener('push', (event) => {
  const data: PushPayload = event.data?.json() ?? {};
  event.waitUntil(
    (async () => {
      await sw.registration.showNotification(data.title ?? 'FamilyFlow', {
        body: data.body,
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        tag: data.tag,
        data: { url: data.url ?? '/', give: data.give, pick: data.pick },
        ...(data.actions?.length ? { actions: data.actions } : {}),
      } as NotificationOptions);
      // If the app is open, let it refresh its data and unread badge right away.
      for (const client of await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })) client.postMessage({ type: 'push', id: data.id });
    })(),
  );
});

// In both languages: an error answer does not know who tapped it.
const NOT_WRITTEN = '⚠️ មិនទាន់បានកត់ត្រា · Not written down';
const OPEN_APP = 'បើកកម្មវិធីដើម្បីកត់ · Open the app to write it down.';

/** "✅ Given" under a medicine notification: the dose is written down without opening the app, and the notification says so. */
const giveFromNotification = async (notification: Notification) => {
  const { url, give } = notification.data ?? {};
  let answer: { ok?: boolean; title?: string; body?: string } = {};
  try {
    const res = await fetch('/api/push/give', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ token: give }),
    });
    const data = await res.json().catch(() => ({}));
    // Expired, too many taps, or a server error: say it was not written down, never a blank notification.
    answer = res.ok ? data : { ok: false, title: NOT_WRITTEN, body: OPEN_APP };
  } catch {
    answer = { ok: false, title: NOT_WRITTEN, body: OPEN_APP };
  }
  await sw.registration.showNotification(answer.title ?? 'FamilyFlow', {
    body: answer.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: notification.tag,
    data: { url: url ?? '/' },
  });
  for (const client of await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })) client.postMessage({ type: 'push' });
};

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'give' && event.notification.data?.give) return event.waitUntil(giveFromNotification(event.notification));
  const target = new URL((event.action === 'pick' && event.notification.data?.pick) || event.notification.data?.url || '/', sw.location.origin);
  event.waitUntil(
    (async () => {
      const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows.find((w) => new URL(w.url).origin === sw.location.origin);
      if (existing) {
        await existing.focus();
        existing.postMessage({ type: 'navigate', url: target.pathname + target.search });
      } else {
        await sw.clients.openWindow(target.href);
      }
    })(),
  );
});
