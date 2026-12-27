import { useEffect, useRef } from 'react';
import { useRealtimeSocket } from './useRealtimeSocket.js';

export function useLiveRefresh(reload, { intervalMs = 15000, events = ['approvals:changed', 'notification:new'] } = {}) {
  const socket = useRealtimeSocket();
  const reloadRef = useRef(reload);
  const eventsKey = events.join('|');

  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  useEffect(() => {
    if (typeof reloadRef.current !== 'function') return undefined;

    let timer = null;
    const run = () => {
      Promise.resolve(reloadRef.current?.()).catch(() => {});
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };

    const eventNames = eventsKey.split('|').filter(Boolean);
    eventNames.forEach((eventName) => socket?.on(eventName, run));
    window.addEventListener('focus', run);
    document.addEventListener('visibilitychange', onVisible);
    if (intervalMs > 0) timer = window.setInterval(run, intervalMs);

    return () => {
      eventNames.forEach((eventName) => socket?.off(eventName, run));
      window.removeEventListener('focus', run);
      document.removeEventListener('visibilitychange', onVisible);
      if (timer) window.clearInterval(timer);
    };
  }, [socket, intervalMs, eventsKey]);
}
