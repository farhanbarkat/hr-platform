import React, { useEffect } from 'react';
import { usePathname, useRouter } from 'expo-router';
import { useAuth } from '../context/AuthContext';
import { sessionHome } from '../utils/sessionRoute';

/**
 * When the API clears an expired session, AuthContext sets user to null.
 * Replace onto login from any authenticated route so the user is not stuck.
 */
export function SessionGate() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      const onAuthScreen = pathname === '/login' || pathname === '/';
      if (!onAuthScreen) router.replace('/login');
      return;
    }
    const destination = sessionHome(user);
    if (destination === '/change-password' && pathname !== '/change-password') {
      router.replace('/change-password');
    }
    if (destination === '/complete-profile' && pathname !== '/complete-profile' && pathname !== '/change-password') {
      router.replace('/complete-profile');
    }
  }, [isLoading, user, pathname, router]);

  return null;
}
