import React, { useEffect } from 'react';
import { usePathname, useRouter } from 'expo-router';
import { useAuth } from '../context/AuthContext';

/**
 * When the API clears an expired session, AuthContext sets user to null.
 * Replace onto login from any authenticated route so the user is not stuck.
 */
export function SessionGate() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (isLoading || user) return;
    const onAuthScreen = pathname === '/login' || pathname === '/';
    if (!onAuthScreen) {
      router.replace('/login');
    }
  }, [isLoading, user, pathname, router]);

  return null;
}
