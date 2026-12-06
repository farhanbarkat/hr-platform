import React, { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Card, EmptyState, ErrorNotice, Page, SectionHeading, StatusPill, Button } from '../../components/ui';
import { CalendarEventCard } from '../../components/CalendarEventCard';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../services/api';
import { getUpcomingCalendarEvents } from '../../services/calendar';
import { COLORS } from '../../theme';
import type { AssignedTask, CalendarEvent, EssDashboard } from '../../types';
import { formatDateKey, formatDisplayDate, formatMoney, formatPeriod, formatTime, readableStatus } from '../../utils/format';

export default function HomeScreen() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [dashboard, setDashboard] = useState<EssDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<EssDashboard>('/ess/dashboard');
      setDashboard(data);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Dashboard could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadUpcomingEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsError(null);
    try {
      setUpcomingEvents(await getUpcomingCalendarEvents());
    } catch (requestError) {
      setEventsError(requestError instanceof Error ? requestError.message : 'Upcoming events could not be loaded.');
    } finally {
      setEventsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void loadDashboard();
    void loadUpcomingEvents();
  }, [loadDashboard, loadUpcomingEvents]));

  const handleSignOut = () => {
    Alert.alert('Sign out', 'Sign out of this OpsDeck account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void signOut()
            .then(() => router.replace('/login'))
            .catch((signOutError: unknown) => {
              router.replace('/login');
              Alert.alert('Signed out', signOutError instanceof Error ? signOutError.message : 'The server session could not be revoked.');
            });
        },
      },
    ]);
  };

  const timezone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';
  const todayKey = formatDateKey(new Date(), timezone);
  const todayRecord = dashboard?.attendance.currentMonthRecords.find((record) => formatDateKey(record.date, timezone) === todayKey);
  const lastPayslip = dashboard?.payslips[0];
  const firstBalance = dashboard?.leaves.balances[0];
  const balanceType = firstBalance?.leaveTypeId;
  const balanceName = typeof balanceType === 'object'
    ? balanceType.name || 'Leave balance'
    : firstBalance?.leaveType || 'Leave balance';

  return (
    <Page
      title={`Hello, ${dashboard?.profile.name?.split(' ')[0] || user?.name?.split(' ')[0] || 'there'}`}
      subtitle={user?.company?.name || 'Your OpsDeck workspace'}
      refreshing={loading || eventsLoading}
      onRefresh={() => {
        void loadDashboard();
        void loadUpcomingEvents();
      }}
    >
      <View style={styles.topRow}>
        <Text style={styles.today}>{formatDisplayDate(new Date())}</Text>
        <Pressable accessibilityRole="button" onPress={handleSignOut}>
          <Text style={styles.signOut}>Sign out</Text>
        </Pressable>
      </View>

      {error ? <ErrorNotice message={error} /> : null}
      {loading && !dashboard ? (
        <Card><EmptyState title="Loading your dashboard" detail="Fetching the latest details from your workspace." /></Card>
      ) : null}
      {!loading && !dashboard && !error ? (
        <Card><EmptyState title="Dashboard unavailable" detail="Your account may not be linked to an employee profile yet." /></Card>
      ) : null}

      {dashboard ? (
        <>
          <Card style={styles.attendanceCard}>
            <View style={styles.cardHeading}>
              <View>
                <Text style={styles.eyebrow}>TODAY</Text>
                <Text style={styles.cardTitle}>Attendance</Text>
              </View>
              <StatusPill
                label={todayRecord ? readableStatus(todayRecord.status) : 'Not checked in'}
                tone={todayRecord ? 'success' : 'default'}
              />
            </View>
            <View style={styles.timeRow}>
              <View style={styles.timeBlock}>
                <Text style={styles.smallLabel}>Check in</Text>
                <Text style={styles.time}>{formatTime(todayRecord?.checkInTime)}</Text>
              </View>
              <View style={styles.timeDivider} />
              <View style={styles.timeBlock}>
                <Text style={styles.smallLabel}>Check out</Text>
                <Text style={styles.time}>{formatTime(todayRecord?.checkOutTime)}</Text>
              </View>
            </View>
            <Button label="Open attendance" secondary onPress={() => router.push('/(tabs)/attendance')} />
          </Card>

          <SectionHeading title="Upcoming events" detail="Next 30 days" />
          {eventsError ? <ErrorNotice message={eventsError} /> : null}
          {eventsLoading && !upcomingEvents.length ? (
            <Card><EmptyState title="Loading events" detail="Checking your company calendar." /></Card>
          ) : null}
          {!eventsLoading && !upcomingEvents.length && !eventsError ? (
            <Card><EmptyState title="No upcoming events" detail="Company and team events will appear here." /></Card>
          ) : null}
          {upcomingEvents.slice(0, 5).map((event) => (
            <CalendarEventCard key={event._id} event={event} />
          ))}
          <Button
            label="View calendar"
            onPress={() => router.push('/calendar')}
            secondary
            style={styles.calendarButton}
          />

          <SectionHeading
            title="My tasks"
            detail={`${dashboard.tasks.activeCount} active`}
          />
          {dashboard.tasks.items.length ? (
            dashboard.tasks.items.map((task) => <TaskCard key={task._id} task={task} />)
          ) : (
            <Card><EmptyState title="No active tasks" detail="Your assigned tasks will appear here." /></Card>
          )}

          <SectionHeading title="Your month" />
          <View style={styles.metrics}>
            <Metric label="Present days" value={dashboard.attendance.presentDays} />
            <Metric label="Late days" value={dashboard.attendance.lateDays} />
            <Metric label="Active tasks" value={dashboard.tasks.activeCount} />
          </View>

          <SectionHeading title="Quick look" />
          <Card>
            <View style={styles.quickRow}>
              <View style={styles.quickAccent} />
              <View style={styles.quickContent}>
                <Text style={styles.quickLabel}>{balanceName}</Text>
                <Text style={styles.quickValue}>{firstBalance?.remaining ?? '—'} days remaining</Text>
              </View>
            </View>
            {lastPayslip ? (
              <View style={[styles.quickRow, styles.quickSecondRow]}>
                <View style={[styles.quickAccent, { backgroundColor: COLORS.link }]} />
                <View style={styles.quickContent}>
                  <Text style={styles.quickLabel}>{formatPeriod(lastPayslip.period, lastPayslip.payPeriodMonth, lastPayslip.payPeriodYear)}</Text>
                  <Text style={styles.quickValue}>{formatMoney(lastPayslip.netPay)} net pay</Text>
                </View>
              </View>
            ) : (
              <Text style={styles.noPayslip}>No published payslip is available yet.</Text>
            )}
          </Card>
        </>
      ) : null}
    </Page>
  );
}

function TaskCard({ task }: { task: AssignedTask }) {
  const statusTone = task.isOverdue
    ? 'danger'
    : task.status === 'IN_PROGRESS'
      ? 'success'
      : 'warning';

  return (
    <Card>
      <View style={styles.taskHeader}>
        <Text style={styles.taskTitle}>{task.title}</Text>
        <StatusPill label={readableStatus(task.status)} tone={statusTone} />
      </View>
      {task.description ? (
        <Text numberOfLines={2} style={styles.taskDescription}>{task.description}</Text>
      ) : null}
      <View style={styles.taskMeta}>
        <Text style={styles.taskPriority}>{readableStatus(task.priority)}</Text>
        {task.deadline ? (
          <Text style={[styles.taskDeadline, task.isOverdue && styles.taskOverdue]}>
            {task.isOverdue ? 'Overdue · ' : 'Due · '}{formatDisplayDate(task.deadline)}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  today: {
    color: COLORS.body,
    fontSize: 13,
  },
  signOut: {
    color: COLORS.link,
    fontSize: 13,
    fontWeight: '700',
  },
  calendarButton: {
    marginBottom: 20,
  },
  taskHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  taskTitle: {
    color: COLORS.ink,
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  taskDescription: {
    color: COLORS.body,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 7,
  },
  taskMeta: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  taskPriority: {
    color: COLORS.body,
    fontSize: 11,
    fontWeight: '600',
  },
  taskDeadline: {
    color: COLORS.body,
    fontSize: 11,
  },
  taskOverdue: {
    color: COLORS.error,
    fontWeight: '700',
  },
  attendanceCard: {
    backgroundColor: COLORS.deepInk,
    borderColor: COLORS.deepInk,
  },
  cardHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  eyebrow: {
    color: COLORS.link,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  cardTitle: {
    color: COLORS.white,
    fontSize: 20,
    fontWeight: '700',
    marginTop: 3,
  },
  timeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    marginBottom: 17,
  },
  timeBlock: {
    flex: 1,
  },
  smallLabel: {
    color: COLORS.hairlineStrong,
    fontSize: 12,
  },
  time: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '700',
    marginTop: 3,
  },
  timeDivider: {
    width: 1,
    height: 32,
    backgroundColor: COLORS.hairlineStrong,
    marginHorizontal: 16,
  },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 18,
  },
  metric: {
    flex: 1,
    minWidth: 72,
    minHeight: 88,
    justifyContent: 'center',
    backgroundColor: COLORS.white,
    borderColor: COLORS.hairline,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  metricValue: {
    color: COLORS.ink,
    fontSize: 23,
    fontWeight: '700',
  },
  metricLabel: {
    color: COLORS.body,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 4,
  },
  quickRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  quickSecondRow: {
    borderTopColor: COLORS.hairline,
    borderTopWidth: 1,
    marginTop: 14,
    paddingTop: 14,
  },
  quickAccent: {
    width: 4,
    height: 35,
    borderRadius: 4,
    backgroundColor: COLORS.success,
    marginRight: 12,
  },
  quickContent: {
    flex: 1,
  },
  quickLabel: {
    color: COLORS.body,
    fontSize: 12,
  },
  quickValue: {
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 3,
  },
  noPayslip: {
    color: COLORS.body,
    fontSize: 13,
    marginTop: 14,
  },
});
