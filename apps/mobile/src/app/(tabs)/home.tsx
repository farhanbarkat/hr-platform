import React, { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Card, EmptyState, ErrorNotice, Page, SectionHeading, StatusPill, Button } from '../../components/ui';
import { CalendarEventCard } from '../../components/CalendarEventCard';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../services/api';
import { submitAttendancePunch } from '../../services/attendancePunch';
import { getUpcomingCalendarEvents } from '../../services/calendar';
import { COLORS } from '../../theme';
import type { CalendarEvent, EssDashboard } from '../../types';
import { formatDateKey, formatDisplayDate, formatMoney, formatPeriod, formatTime, previousDateKey, readableStatus } from '../../utils/format';
import type { MyAttendancePayload } from '../../types';

export default function HomeScreen() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [dashboard, setDashboard] = useState<EssDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [punchError, setPunchError] = useState<string | null>(null);
  const [punching, setPunching] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [monthRecords, setMonthRecords] = useState<MyAttendancePayload['records']>([]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<EssDashboard>('/ess/dashboard');
      setDashboard(data);
      const timezone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';
      const todayKey = formatDateKey(new Date(), timezone);
      const [year, month] = todayKey.split('-').map(Number);
      const current = await apiRequest<MyAttendancePayload>(`/attendance/my?month=${month}&year=${year}`);
      let records = current.records || [];
      if (todayKey.endsWith('-01')) {
        const previousMonth = month === 1 ? 12 : month - 1;
        const previousYear = month === 1 ? year - 1 : year;
        const prior = await apiRequest<MyAttendancePayload>(`/attendance/my?month=${previousMonth}&year=${previousYear}`).catch(() => null);
        records = [...(prior?.records || []), ...records];
      }
      setMonthRecords(records);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Dashboard could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [user]);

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

  const handlePunch = async (direction: 'in' | 'out') => {
    setPunching(true);
    setPunchError(null);
    try {
      await submitAttendancePunch(direction);
      await loadDashboard();
    } catch (requestError) {
      setPunchError(requestError instanceof Error ? requestError.message : 'Attendance punch failed.');
    } finally {
      setPunching(false);
    }
  };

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
  const todayRecord = monthRecords.find((record) => record.date === todayKey)
    || dashboard?.attendance.currentMonthRecords.find((record) => formatDateKey(record.date, timezone) === todayKey);
  const yesterdayRecord = monthRecords.find((record) => record.date === previousDateKey(todayKey));
  const openPunch = todayRecord?.checkInTime && !todayRecord.checkOutTime
    ? todayRecord
    : yesterdayRecord?.checkInTime && !yesterdayRecord.checkOutTime
      ? yesterdayRecord
      : todayRecord;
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
        <Text style={styles.today}>{formatDisplayDate(new Date(), timezone)}</Text>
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
              <View style={styles.cardHeadingText}>
                <Text style={styles.eyebrow}>TODAY</Text>
                <Text style={styles.cardTitle}>Attendance</Text>
              </View>
              <StatusPill
                label={openPunch ? readableStatus(openPunch.status) : 'Not checked in'}
                tone={openPunch ? 'success' : 'default'}
              />
            </View>
            <View style={styles.timeRow}>
              <View style={styles.timeBlock}>
                <Text style={styles.smallLabel}>Check in</Text>
                <Text style={styles.time}>{formatTime(openPunch?.checkInTime, timezone)}</Text>
              </View>
              <View style={styles.timeDivider} />
              <View style={styles.timeBlock}>
                <Text style={styles.smallLabel}>Check out</Text>
                <Text style={styles.time}>{formatTime(openPunch?.checkOutTime, timezone)}</Text>
              </View>
            </View>
            {punchError ? (
              <View style={styles.punchErrorBox}>
                <Text style={styles.punchErrorText}>{punchError}</Text>
              </View>
            ) : null}
            {openPunch?.checkInTime && !openPunch?.checkOutTime ? (
              <Button
                label="Punch out"
                onPress={() => { void handlePunch('out'); }}
                loading={punching}
                style={styles.punchButton}
              />
            ) : !todayRecord?.checkInTime ? (
              <Button
                label="Punch in"
                onPress={() => { void handlePunch('in'); }}
                loading={punching}
                style={styles.punchButton}
              />
            ) : (
              <Text style={styles.punchDone}>Today’s punches are complete.</Text>
            )}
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

          <SectionHeading title="Your month" />
          <View style={styles.metrics}>
            <Metric label="Present" value={dashboard.attendance.presentDays} />
            <Metric label="Late" value={dashboard.attendance.lateDays} />
            <Metric label="Absent" value={dashboard.attendance.absentDays} />
            <Metric label="Leave" value={dashboard.attendance.leaveDays || 0} />
          </View>

          <SectionHeading title="Quick look" />
          <Card>
            <View style={styles.quickRow}>
              <View style={styles.quickAccent} />
              <View style={styles.quickContent}>
                <Text style={styles.quickLabel}>{balanceName}</Text>
                <Text style={styles.quickValue}>{Math.max(0, Number(firstBalance?.remaining || 0) - Number(firstBalance?.pending || 0))} days remaining</Text>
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
  attendanceCard: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.hairline,
  },
  cardHeading: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 16,
  },
  cardHeadingText: {
    flex: 1,
    flexShrink: 1,
  },
  eyebrow: {
    color: COLORS.link,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  cardTitle: {
    color: COLORS.ink,
    fontSize: 20,
    fontWeight: '700',
    marginTop: 3,
  },
  timeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    marginBottom: 17,
  },
  punchButton: {
    marginBottom: 10,
    backgroundColor: COLORS.link,
  },
  punchDone: {
    color: COLORS.body,
    fontSize: 13,
    marginBottom: 10,
  },
  punchErrorBox: {
    backgroundColor: COLORS.errorSoft,
    borderColor: COLORS.errorSoft,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  punchErrorText: {
    color: COLORS.errorDeep,
    fontSize: 13,
    lineHeight: 18,
  },
  timeBlock: {
    flex: 1,
  },
  smallLabel: {
    color: COLORS.body,
    fontSize: 12,
  },
  time: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: '700',
    marginTop: 3,
  },
  timeDivider: {
    width: 1,
    height: 32,
    backgroundColor: COLORS.hairline,
    marginHorizontal: 16,
  },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 18,
  },
  metric: {
    flexGrow: 1,
    flexBasis: '42%',
    maxWidth: '100%',
    minWidth: 120,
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
    lineHeight: 16,
    marginTop: 4,
    flexShrink: 1,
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
