import React, { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  Button,
  Card,
  EmptyState,
  ErrorNotice,
  Page,
  SectionHeading,
  StatusPill,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../services/api';
import { COLORS } from '../../theme';
import type { LeaveRequest, NotificationItem } from '../../types';
import { formatDisplayDate, readableStatus } from '../../utils/format';
import { canApproveLeave, canManageLeave, canRejectLeave } from '../../utils/permissions';

type NotificationsResponse = {
  notifications: NotificationItem[];
  totalUnread: number;
};

export default function InboxScreen() {
  const { user } = useAuth();
  const timezone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [approvals, setApprovals] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    setNotificationError(null);
    setApprovalError(null);
    const [notificationResult, approvalResult] = await Promise.allSettled([
      apiRequest<NotificationsResponse>('/notifications?page=1&limit=30'),
      apiRequest<LeaveRequest[]>('/leave/pending-approvals').catch(() => [] as LeaveRequest[]),
    ]);

    if (notificationResult.status === 'fulfilled') {
      setNotifications(notificationResult.value.notifications);
      setUnreadCount(notificationResult.value.totalUnread);
    } else {
      setNotificationError(notificationResult.reason instanceof Error
        ? notificationResult.reason.message
        : 'Notifications could not be loaded.');
    }

    if (approvalResult.status === 'fulfilled') {
      setApprovals(approvalResult.value);
    } else {
      setApprovalError(approvalResult.reason instanceof Error
        ? approvalResult.reason.message
        : 'Approval requests could not be loaded.');
    }
    setLoading(false);
  }, [user]);

  useFocusEffect(useCallback(() => {
    if (user) void loadInbox();
  }, [loadInbox, user]));

  const markRead = async (id: string) => {
    setBusyId(id);
    setNotificationError(null);
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
      await loadInbox();
    } catch (requestError) {
      setNotificationError(requestError instanceof Error ? requestError.message : 'Notification could not be updated.');
    } finally {
      setBusyId(null);
    }
  };

  const markAllRead = async () => {
    setBusyId('all');
    setNotificationError(null);
    try {
      await apiRequest('/notifications/read-all', { method: 'PATCH' });
      await loadInbox();
    } catch (requestError) {
      setNotificationError(requestError instanceof Error ? requestError.message : 'Notifications could not be marked as read.');
    } finally {
      setBusyId(null);
    }
  };

  const resolveApproval = async (request: LeaveRequest, action: 'approve' | 'reject') => {
    const route = action === 'reject'
      ? `/leave/requests/${request._id}/reject`
      : request.status === 'PENDING_HR'
        ? `/leave/requests/${request._id}/hr-approve`
        : `/leave/requests/${request._id}/manager-approve`;

    setBusyId(request._id);
    setApprovalError(null);
    try {
      await apiRequest(route, {
        method: 'PATCH',
        body: action === 'reject'
          ? { reason: 'Rejected via OpsDeck mobile app.' }
          : { notes: 'Approved via OpsDeck mobile app.' },
      });
      await loadInbox();
    } catch (requestError) {
      setApprovalError(requestError instanceof Error ? requestError.message : 'The leave request could not be updated.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmReject = (request: LeaveRequest) => {
    Alert.alert('Reject leave request', 'This will send the request back as rejected.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reject',
        style: 'destructive',
        onPress: () => void resolveApproval(request, 'reject'),
      },
    ]);
  };

  return (
    <Page
      title="Inbox"
      subtitle="Company notifications and approval tasks assigned to you."
      refreshing={loading}
      onRefresh={() => void loadInbox()}
    >
      <View style={styles.inboxHeading}>
        <SectionHeading title="Notifications" detail={unreadCount ? `${unreadCount} unread` : 'Up to date'} />
        {unreadCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mark all notifications read"
            disabled={busyId === 'all'}
            onPress={() => void markAllRead()}
          >
            <Text style={styles.markAll}>
              Mark all read
            </Text>
          </Pressable>
        ) : null}
      </View>
      {notificationError ? <ErrorNotice message={notificationError} /> : null}
      {notifications.length ? notifications.map((notification) => (
        <NotificationCard
          key={notification._id}
          notification={notification}
          timezone={timezone}
          busy={busyId === notification._id}
          onPress={() => void markRead(notification._id)}
        />
      )) : !loading && !notificationError ? (
        <Card><EmptyState title="No notifications" detail="New updates from your company will appear here." /></Card>
      ) : null}

      {user && (canManageLeave(user) || approvals.length > 0) ? (
        <>
          <SectionHeading title="Leave approvals" detail={`${approvals.length} pending`} />
          {approvalError ? <ErrorNotice message={approvalError} /> : null}
          {approvals.length ? approvals.map((request) => (
            <ApprovalCard
              key={request._id}
              request={request}
              timezone={timezone}
              busy={busyId === request._id}
              canApprove={canApproveLeave(user, request.status)}
              canReject={canRejectLeave(user, request.status)}
              onApprove={() => void resolveApproval(request, 'approve')}
              onReject={() => confirmReject(request)}
            />
          )) : !loading && !approvalError ? (
            <Card><EmptyState title="No pending approvals" detail="Requests assigned to your approval role will appear here." /></Card>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

function NotificationCard({
  notification,
  timezone,
  busy,
  onPress,
}: {
  notification: NotificationItem;
  timezone: string;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Card style={!notification.isRead ? styles.unreadCard : undefined}>
      <View style={styles.notificationTop}>
        <Text style={styles.notificationTitle}>{notification.title || notification.type || 'Update'}</Text>
        {!notification.isRead ? <View style={styles.unreadDot} /> : null}
      </View>
      <Text style={styles.notificationMessage}>{notification.message || notification.body || 'You have a new update.'}</Text>
      <View style={styles.notificationBottom}>
        <Text style={styles.notificationDate}>{formatDisplayDate(notification.createdAt, timezone)}</Text>
        {!notification.isRead ? (
            <Pressable accessibilityRole="button" disabled={busy} onPress={onPress}>
              <Text style={styles.markRead}>{busy ? 'Saving…' : 'Mark read'}</Text>
            </Pressable>
        ) : null}
      </View>
    </Card>
  );
}

function ApprovalCard({
  request,
  timezone,
  busy,
  canApprove,
  canReject,
  onApprove,
  onReject,
}: {
  request: LeaveRequest;
  timezone: string;
  busy: boolean;
  canApprove: boolean;
  canReject: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const employee = typeof request.employeeId === 'object' ? request.employeeId : null;
  const employeeName = employee
    ? `${employee.firstName || ''} ${employee.lastName || ''}`.trim()
    : 'Employee';
  const leaveType = typeof request.leaveTypeId === 'object'
    ? request.leaveTypeId.name || 'Leave'
    : 'Leave';

  return (
    <Card>
      <View style={styles.approvalTop}>
        <View style={styles.approvalTitleBlock}>
          <Text style={styles.approvalTitle}>{employeeName}</Text>
          <Text style={styles.approvalDetail}>{leaveType}{employee?.employeeCode ? ` · ${employee.employeeCode}` : ''}</Text>
        </View>
        <StatusPill label={readableStatus(request.status)} tone="warning" />
      </View>
      <Text style={styles.approvalDates}>
        {formatDisplayDate(request.startDate, timezone)} – {formatDisplayDate(request.endDate, timezone)}
        {request.totalDays ? ` · ${request.totalDays} days` : ''}
      </Text>
      {request.reason ? <Text style={styles.approvalReason}>{request.reason}</Text> : null}
      {canApprove || canReject ? (
        <View style={styles.approvalActions}>
          {canApprove ? (
            <Button
              label={busy ? 'Saving…' : 'Approve'}
              onPress={onApprove}
              loading={busy}
              style={styles.actionButton}
            />
          ) : null}
          {canReject ? (
            <Button label="Reject" onPress={onReject} disabled={busy} danger style={styles.actionButton} />
          ) : null}
        </View>
      ) : (
        <Text style={styles.waitingText}>This request is awaiting a different approval stage.</Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  inboxHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  markAll: {
    color: COLORS.link,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 10,
  },
  unreadCard: {
    borderLeftColor: COLORS.link,
    borderLeftWidth: 3,
  },
  notificationTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  notificationTitle: {
    color: COLORS.ink,
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.link,
    marginLeft: 8,
  },
  notificationMessage: {
    color: COLORS.body,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 7,
  },
  notificationBottom: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  notificationDate: {
    color: COLORS.muted,
    fontSize: 11,
  },
  markRead: {
    color: COLORS.link,
    fontSize: 12,
    fontWeight: '700',
  },
  approvalTop: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  approvalTitleBlock: {
    flex: 1,
    marginRight: 8,
  },
  approvalTitle: {
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  approvalDetail: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 3,
  },
  approvalDates: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 12,
  },
  approvalReason: {
    color: COLORS.body,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 6,
  },
  approvalActions: {
    flexDirection: 'row',
    marginTop: 15,
  },
  actionButton: {
    flex: 1,
    minHeight: 44,
    marginRight: 8,
  },
  waitingText: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 13,
  },
});
