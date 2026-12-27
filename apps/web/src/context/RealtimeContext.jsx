import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { tokenStorage } from '../lib/tokenStorage.js';
import { useAuth } from './AuthContext.jsx';
import { RealtimeContext } from './realtimeContext.js';

export function RealtimeProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    const token = tokenStorage.getAccessToken();
    if (!token) return undefined;

    const backendUrl =
      import.meta.env.VITE_API_URL?.replace(/\/api\/v1\/?$/, '') || 'http://localhost:5000';

    const nextSocket = io(backendUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 20,
    });

    const markReady = () => setSocket(nextSocket);
    nextSocket.on('connect', markReady);
    if (nextSocket.connected) markReady();
    return () => {
      nextSocket.off('connect', markReady);
      nextSocket.disconnect();
      setSocket(null);
    };
  }, [isAuthenticated]);

  const value = useMemo(() => (isAuthenticated ? socket : null), [isAuthenticated, socket]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}
