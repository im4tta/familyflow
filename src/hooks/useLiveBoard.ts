import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { request } from '../services/api';
import { BOARD_KEY } from './useBoard';

interface BoardStamp {
  id: string;
  updated_at: Date | string;
}
type Sealed = import('@neon/realtime/client').SealedLiveQuery<BoardStamp>;

const fetchLiveBoard = () => request<{ url: string | null; sealed: Sealed | null }>('POST', '/live/board');

/** Renewed this long before the sealed query runs out (they last about a minute). */
const RENEW_EARLY_MS = 10_000;

/**
 * Neon Realtime for the family board: a live query of when each board last changed (see api/_lib/live.ts). When the other
 * parent changes the board, it is fetched again at once instead of at the next 30-second refresh. The refresh stays as it
 * was, so nothing breaks when Realtime is not set up, the connection drops or the browser blocks WebSockets. The client
 * library is loaded only when the server offers Realtime.
 */
export const useLiveBoard = (enabled = true) => {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let cleanup = () => {};
    void (async () => {
      const first = await fetchLiveBoard().catch(() => null);
      if (stopped || !first?.url || !first.sealed) return;
      const { createRealtimeClient } = await import('@neon/realtime/client');
      if (stopped) return;
      const client = createRealtimeClient({ url: first.url });
      const subscription = client.subscribe(first.sealed);
      let seen: string | undefined;
      subscription.onChange((snapshot) => {
        if (!snapshot.data) return;
        const stamp = snapshot.data.map((r) => `${r.id}@${new Date(r.updated_at).getTime()}`).join(',');
        if (seen !== undefined && stamp !== seen) void qc.invalidateQueries({ queryKey: BOARD_KEY });
        seen = stamp;
      });

      let timer: ReturnType<typeof setTimeout> | undefined;
      const schedule = (expiresAt: number) => {
        timer = setTimeout(renew, Math.max(0, expiresAt - Date.now() - RENEW_EARLY_MS));
      };
      const renew = async () => {
        if (stopped) return;
        try {
          const next = await fetchLiveBoard();
          if (stopped || !next.sealed) return;
          await subscription.renew(next.sealed);
          schedule(next.sealed.expiresAt);
        } catch {
          // Signed out or offline: try again shortly; the 30-second refresh carries on meanwhile.
          if (!stopped && subscription.getState().status !== 'error') timer = setTimeout(renew, 5000);
        }
      };
      schedule(first.sealed.expiresAt);
      cleanup = () => {
        clearTimeout(timer);
        subscription.unsubscribe();
        client.close();
      };
    })();
    return () => {
      stopped = true;
      cleanup();
    };
  }, [enabled, qc]);
};
