import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../lib/apiClient.js';
import { useLiveRefresh } from '../hooks/useLiveRefresh.js';
import { useAuth } from '../context/AuthContext.jsx';

const getNotificationRoute = (notification, user) => {
  const data = notification.data || {};
  if (typeof data.route === 'string' && data.route.startsWith('/')) return data.route;
  if (data.announcementId) return '/employee/dashboard';
  if (notification.category === 'LEAVE') return '/employee/dashboard';
  if (notification.category === 'TASK') {
    const role = String(user?.role || '').toUpperCase();
    const permissions = Array.isArray(user?.permissions) ? user.permissions : [];
    const companyWorkspace = ['COMPANY_ADMIN', 'ADMIN', 'HR', 'MANAGER', 'SUPER_ADMIN'].includes(role)
      || permissions.includes('*')
      || permissions.includes('employee.read');
    return companyWorkspace ? '/company-admin/tasks' : '/employee/tasks';
  }
  if (notification.category === 'PAYROLL') return '/employee/dashboard';
  return null;
};

export default function NotificationCenter() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);

  const loadNotifications = useCallback(async () => {
    try {
      const response = await apiClient.get('/notifications', { params: { page: 1, limit: 20 } });
      const payload = response.data?.data || response.data || {};
      setNotifications(Array.isArray(payload.notifications) ? payload.notifications : []);
      setUnreadCount(Number(payload.totalUnread) || 0);
    } catch {
      setNotifications([]);
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(loadNotifications, 0);
    return () => window.clearTimeout(timeout);
  }, [loadNotifications]);

  useLiveRefresh(loadNotifications, { intervalMs: 20000, events: ['notification:new', 'approvals:changed'] });

  const markRead = async (notification) => {
    if (!notification.isRead) {
      try {
        await apiClient.patch(`/notifications/${notification._id}/read`);
        setNotifications((current) => current.map((item) => (
          item._id === notification._id ? { ...item, isRead: true } : item
        )));
        setUnreadCount((current) => Math.max(0, current - 1));
      } catch {
        // Keep the notification visible if the read update fails.
      }
    }

    const route = getNotificationRoute(notification, user);
    if (route) {
      setOpen(false);
      navigate(route);
    }
  };

  const markAllRead = async () => {
    try {
      await apiClient.patch('/notifications/read-all');
      setNotifications((current) => current.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Leave the current unread state intact when the server rejects the update.
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="relative rounded-[6px] p-2 text-[#475467] transition-colors hover:bg-[#E4E7EC]/60 hover:text-[#101828]"
      >
        <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute right-1.5 top-1.5 flex min-h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[#EE0000] px-0.5 text-[9px] font-mono font-bold leading-none text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-12 z-50 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-lg border border-[#E4E7EC] bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-4 py-3">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#101828]">Notifications</h2>
              <p className="mt-0.5 text-[10px] font-mono text-[#475467]">{unreadCount} unread</p>
            </div>
            <button type="button" onClick={markAllRead} disabled={!unreadCount} className="text-[10px] font-mono font-bold text-[#1570EF] disabled:opacity-40">
              Mark all read
            </button>
          </div>
          <div className="max-h-[min(420px,70vh)] overflow-y-auto divide-y divide-[#F2F4F7]">
            {notifications.length === 0 && <p className="p-5 text-center text-xs font-mono text-[#475467]">No notifications yet.</p>}
            {notifications.map((notification) => (
              <button
                key={notification._id}
                type="button"
                onClick={() => markRead(notification)}
                className={`w-full px-4 py-3 text-left transition-colors hover:bg-[#F8FAFC] ${notification.isRead ? 'bg-white' : 'bg-[#FFFFFF]'}`}
              >
                <div className="flex items-start gap-2">
                  {!notification.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#1570EF]" />}
                  <span className={notification.isRead ? 'ml-4' : ''}>
                    <span className="block text-xs font-bold text-[#101828]">{notification.title}</span>
                    <span className="mt-1 block text-[11px] leading-relaxed text-[#475467]">{notification.message}</span>
                    {notification.createdAt && <span className="mt-1 block text-[9px] font-mono text-[#475467]">{new Date(notification.createdAt).toLocaleString()}</span>}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
