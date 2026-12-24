import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Button, Card, EmptyState, ErrorNotice, Page, SectionHeading, StatusPill } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { apiRequest } from '../../services/api';
import { submitAttendancePunch } from '../../services/attendancePunch';
import { COLORS } from '../../theme';
import type { AttendanceRecord, EssDashboard, MyAttendancePayload } from '../../types';
import { formatDateKey, formatDisplayDate, formatTime, previousDateKey } from '../../utils/format';

type MonthCursor = { month: number; year: number };

const monthLabel = (cursor: MonthCursor) =>
  new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
    .format(new Date(cursor.year, cursor.month - 1, 1));

const shiftMonth = (cursor: MonthCursor, delta: number): MonthCursor => {
  const date = new Date(cursor.year, cursor.month - 1 + delta, 1);
  return { month: date.getMonth() + 1, year: date.getFullYear() };
};

const compareMonth = (a: MonthCursor, b: MonthCursor) =>
  a.year === b.year ? a.month - b.month : a.year - b.year;

const formatDayLabel = (dateKey: string) => {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return dateKey;
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
};

const formatDuration = (hours?: number, minutes?: number) => {
  const totalMinutes = Number.isFinite(minutes)
    ? Number(minutes)
    : Math.round(Number(hours || 0) * 60);
  if (!totalMinutes || totalMinutes <= 0) return '—';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h <= 0) return `${m}m`;
  if (m <= 0) return `${h}h`;
  return `${h}h ${m}m`;
};

const statusPresentation = (record: AttendanceRecord) => {
  const status = String(record.status || '').toUpperCase();
  if (status === 'PRESENT' || status === 'WORK_FROM_HOME' || status === 'ON_DUTY') {
    return { label: status === 'WORK_FROM_HOME' ? 'WFH' : 'ON TIME', tone: 'success' as const };
  }
  if (status === 'LATE' || (Number(record.lateMinutes || 0) > 0 && status !== 'LEAVE')) {
    const late = Number(record.lateMinutes || 0);
    return { label: late > 0 ? `LATE (+${late} min)` : 'LATE', tone: 'warning' as const };
  }
  if (status === 'HALF_DAY') return { label: 'HALF DAY', tone: 'warning' as const };
  if (status === 'HALF_DAY_LEAVE') return { label: 'HALF DAY LEAVE', tone: 'default' as const };
  if (status === 'LEAVE' || status === 'ON_LEAVE' || status === 'COMP_OFF') {
    return { label: 'LEAVE', tone: 'default' as const };
  }
  if (status === 'WEEKLY_OFF') return { label: 'OFF', tone: 'default' as const };
  if (status === 'HOLIDAY') return { label: 'HOLIDAY', tone: 'default' as const };
  if (status === 'NOT_MARKED') return { label: 'NOT MARKED', tone: 'default' as const };
  if (status === 'UPCOMING') return { label: 'UPCOMING', tone: 'default' as const };
  if (status === 'ABSENT' || status === 'MISSING_CHECKOUT') return { label: 'ABSENT', tone: 'danger' as const };
  return { label: status.replaceAll('_', ' ') || 'ABSENT', tone: 'danger' as const };
};

const openPunchRecord = (records: AttendanceRecord[], todayKey: string) => {
  const today = records.find((record) => record.date === todayKey);
  if (today?.checkInTime && !today.checkOutTime) return today;
  const yesterday = records.find((record) => record.date === previousDateKey(todayKey));
  if (yesterday?.checkInTime && !yesterday.checkOutTime) return yesterday;
  return today || null;
};

export default function AttendanceScreen() {
  const { user } = useAuth();
  const timezone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';

  const currentMonth = useMemo(() => {
    const key = formatDateKey(new Date(), timezone);
    const [year, month] = key.split('-').map(Number);
    return { month, year };
  }, [timezone]);

  const lastMonth = useMemo(() => shiftMonth(currentMonth, -1), [currentMonth]);
  const [cursor, setCursor] = useState<MonthCursor>(currentMonth);
  const [payload, setPayload] = useState<MyAttendancePayload | null>(null);
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [remoteAccess, setRemoteAccess] = useState<{
    active: boolean;
    workMode?: string;
    until?: string | null;
  }>({ active: false });
  const [loading, setLoading] = useState(true);
  const [punching, setPunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [correction, setCorrection] = useState({ date: '', checkIn: '', checkOut: '', reason: '' });
  const [correctionNotice, setCorrectionNotice] = useState<string | null>(null);

  const isCurrentMonth = compareMonth(cursor, currentMonth) === 0;
  const canGoNext = compareMonth(cursor, currentMonth) < 0;

  const loadMonth = useCallback(async (target: MonthCursor) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<MyAttendancePayload>(
        `/attendance/my?month=${target.month}&year=${target.year}`
      );
      const todayKey = formatDateKey(new Date(), timezone);
      if (todayKey.endsWith('-01')) {
        const previous = shiftMonth(target, -1);
        try {
          const prior = await apiRequest<MyAttendancePayload>(
            `/attendance/my?month=${previous.month}&year=${previous.year}`
          );
          setPayload({ ...data, records: [...(prior.records || []), ...(data.records || [])] });
          return;
        } catch {
          // Current month is enough when the previous month cannot be loaded.
        }
      }
      setPayload(data);
    } catch (requestError) {
      setPayload(null);
      setError(requestError instanceof Error ? requestError.message : 'Attendance could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [timezone]);

  const loadTodayPunch = useCallback(async () => {
    try {
      const dashboard = await apiRequest<EssDashboard>('/ess/dashboard');
      const todayKey = formatDateKey(new Date(), timezone);
      const match = dashboard?.attendance?.currentMonthRecords?.find(
        (record) => formatDateKey(record.date, timezone) === todayKey
      );
      setTodayRecord(match || null);
    } catch {
      // Monthly payload can still show today's row.
    }
  }, [timezone]);

  const loadRemoteAccess = useCallback(async () => {
    try {
      const profile = await apiRequest<{
        employee?: {
          allowRemoteAttendance?: boolean;
          remoteAccessUntil?: string | null;
          workMode?: string;
          remoteAttendanceActive?: boolean;
        };
      }>('/employees/me');
      const employee = profile?.employee || {};
      const until = employee.remoteAccessUntil || null;
      const untilActive = until ? new Date(until).getTime() >= Date.now() : false;
      setRemoteAccess({
        active: Boolean(employee.remoteAttendanceActive ?? (employee.allowRemoteAttendance || untilActive)),
        workMode: employee.workMode || 'ON_SITE',
        until,
      });
    } catch {
      setRemoteAccess({ active: false });
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void loadMonth(cursor);
    void loadTodayPunch();
    void loadRemoteAccess();
  }, [cursor, loadMonth, loadTodayPunch, loadRemoteAccess]));

  const activeToday = useMemo(() => {
    const todayKey = formatDateKey(new Date(), timezone);
    const records = [
      ...(payload?.records || []),
      ...(todayRecord ? [todayRecord] : []),
    ];
    return openPunchRecord(records, todayKey);
  }, [todayRecord, payload, timezone]);

  const visibleRecords = useMemo(
    () => (payload?.records || []).filter((record) => {
      const monthKey = `${cursor.year}-${String(cursor.month).padStart(2, '0')}`;
      return String(record.status).toUpperCase() !== 'UPCOMING' && String(record.date).startsWith(monthKey);
    }),
    [payload, cursor]
  );

  const summary = payload?.summary;

  const submitPunch = async (direction: 'in' | 'out') => {
    setPunching(true);
    setError(null);
    try {
      await submitAttendancePunch(direction);
      await Promise.all([loadMonth(cursor), loadTodayPunch()]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Attendance punch failed.');
    } finally {
      setPunching(false);
    }
  };

  const goToMonth = (next: MonthCursor) => {
    if (compareMonth(next, currentMonth) > 0) return;
    setCursor(next);
  };

  return (
    <Page
      title="Attendance"
      subtitle="Browse previous months and punch in or out for today."
      refreshing={loading}
      onRefresh={() => {
        void loadMonth(cursor);
        void loadTodayPunch();
        void loadRemoteAccess();
      }}
    >
      {error ? <ErrorNotice message={error} /> : null}

      {remoteAccess.active ? (
        <Card style={styles.remoteBanner}>
          <StatusPill label="REMOTE / WFH AUTHORIZED" tone="success" />
          <Text style={styles.remoteTitle}>Check-in allowed from any location</Text>
          <Text style={styles.remoteDetail}>
            Office geofence is bypassed for your account
            {remoteAccess.workMode ? ` · Mode: ${remoteAccess.workMode.replace('_', '-')}` : ''}
            {remoteAccess.until
              ? ` · Until ${new Date(remoteAccess.until).toLocaleDateString()}`
              : remoteAccess.active
                ? ' · Permanent'
                : ''}
            . GPS is still captured for audit.
          </Text>
        </Card>
      ) : null}

      <Card style={styles.todayCard}>
        <Text style={styles.eyebrow}>TODAY · {formatDisplayDate(new Date(), timezone)}</Text>
        <View style={styles.statusRow}>
          <Text style={styles.todayTitle}>Your shift</Text>
          <StatusPill
            label={activeToday ? statusPresentation(activeToday).label : 'Not checked in'}
            tone={activeToday ? statusPresentation(activeToday).tone : 'default'}
          />
        </View>
        <View style={styles.times}>
          <PunchTime label="Check in" value={activeToday?.checkInTime} timeZone={timezone} />
          <PunchTime label="Check out" value={activeToday?.checkOutTime} timeZone={timezone} />
        </View>
        {activeToday?.checkInTime && !activeToday.checkOutTime ? (
          <PunchButton label="Check out" onPress={() => void submitPunch('out')} loading={punching} />
        ) : !activeToday?.checkInTime ? (
          <PunchButton label="Check in" onPress={() => void submitPunch('in')} loading={punching} />
        ) : (
          <View style={styles.completed}>
            <Text style={styles.completedText}>Your attendance for today is complete.</Text>
          </View>
        )}
        <Text style={styles.locationNote}>
          {remoteAccess.active
            ? 'Remote attendance is authorized — you can punch from anywhere.'
            : 'Location is requested only when you tap a punch button. Office radius still applies.'}
        </Text>
      </Card>

      <Card>
        <View style={styles.switcherRow}>
          <Pressable accessibilityRole="button" onPress={() => goToMonth(shiftMonth(cursor, -1))} style={styles.navButton}>
            <MaterialCommunityIcons name="chevron-left" size={22} color={COLORS.link} />
            <Text style={styles.navLabel}>Prev</Text>
          </Pressable>
          <Text style={styles.monthTitle}>{monthLabel(cursor)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !canGoNext }}
            disabled={!canGoNext}
            onPress={() => goToMonth(shiftMonth(cursor, 1))}
            style={[styles.navButton, !canGoNext && styles.navDisabled]}
          >
            <Text style={[styles.navLabel, !canGoNext && styles.navLabelDisabled]}>Next</Text>
            <MaterialCommunityIcons name="chevron-right" size={22} color={canGoNext ? COLORS.link : COLORS.muted} />
          </Pressable>
        </View>
        <View style={styles.chipRow}>
          <Chip label="This Month" active={isCurrentMonth} onPress={() => goToMonth(currentMonth)} />
          <Chip label="Last Month" active={compareMonth(cursor, lastMonth) === 0} onPress={() => goToMonth(lastMonth)} />
        </View>
      </Card>

      <SectionHeading title="Monthly summary" detail={summary ? `${summary.totalWorkedHours || 0}h worked` : undefined} />
      <View style={styles.kpiRow}>
        <KpiCard label="On Time" value={summary?.presentOnTimeDays ?? '—'} tone="success" />
        <KpiCard label="Late" value={summary?.lateDays ?? '—'} detail={summary ? `${summary.totalLateMinutes} min` : undefined} tone="warning" />
        <KpiCard label="Absent" value={summary?.absentDays ?? '—'} tone="danger" />
        <KpiCard
          label="Leaves"
          value={summary ? (summary.leaveDays ?? summary.paidLeaveDays + summary.unpaidLeaveDays) : '—'}
          tone="default"
        />
      </View>

      <SectionHeading title="Daily timeline" detail={`${visibleRecords.length} days`} />
      {loading && !payload ? (
        <Card><EmptyState title="Loading attendance" detail="Fetching your monthly attendance history." /></Card>
      ) : null}
      {!loading && visibleRecords.length === 0 ? (
        <Card>
          <EmptyState
            title="No attendance records"
            detail={`Nothing was logged for ${monthLabel(cursor)}. Try Previous Month or check in today.`}
          />
        </Card>
      ) : null}
      {visibleRecords.map((record) => (
        <AttendanceRow key={`${record._id}-${record.date}`} record={record} timeZone={timezone} />
      ))}

      <SectionHeading title="Forgot to punch?" detail="A past day needs both times" />
      <Card>
        {correctionNotice ? <Text style={styles.recordMeta}>{correctionNotice}</Text> : null}
        <Text style={styles.fieldLabel}>Date (YYYY-MM-DD)</Text>
        <TextInput value={correction.date} onChangeText={(date) => setCorrection({ ...correction, date })} placeholder="2026-12-22" placeholderTextColor={COLORS.muted} style={styles.input} />
        <Text style={styles.fieldLabel}>Check in (HH:MM)</Text>
        <TextInput value={correction.checkIn} onChangeText={(checkIn) => setCorrection({ ...correction, checkIn })} placeholder="09:00" placeholderTextColor={COLORS.muted} style={styles.input} />
        <Text style={styles.fieldLabel}>Check out (HH:MM)</Text>
        <TextInput value={correction.checkOut} onChangeText={(checkOut) => setCorrection({ ...correction, checkOut })} placeholder="17:00" placeholderTextColor={COLORS.muted} style={styles.input} />
        <Text style={styles.fieldLabel}>Reason</Text>
        <TextInput value={correction.reason} onChangeText={(reason) => setCorrection({ ...correction, reason })} placeholder="Forgot to punch" placeholderTextColor={COLORS.muted} style={styles.input} />
        <Button
          label="Send correction"
          onPress={() => {
            void (async () => {
              setError(null);
              setCorrectionNotice(null);
              try {
                await apiRequest('/attendance/corrections', {
                  method: 'POST',
                  body: {
                    date: correction.date,
                    requestedCheckIn: correction.checkIn ? `${correction.date}T${correction.checkIn}:00` : null,
                    requestedCheckOut: correction.checkOut ? `${correction.date}T${correction.checkOut}:00` : null,
                    reason: correction.reason,
                  },
                });
                setCorrection({ date: '', checkIn: '', checkOut: '', reason: '' });
                setCorrectionNotice('Correction sent. The day stays absent until it is approved.');
              } catch (requestError) {
                setError(requestError instanceof Error ? requestError.message : 'Correction could not be sent.');
              }
            })();
          }}
        />
      </Card>
    </Page>
  );
}

function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

function KpiCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: number | string;
  detail?: string;
  tone: 'success' | 'warning' | 'danger' | 'default';
}) {
  const palette = tone === 'success'
    ? { bg: COLORS.successSoft, fg: COLORS.success }
    : tone === 'warning'
      ? { bg: COLORS.warningSoft, fg: COLORS.warningDeep }
      : tone === 'danger'
        ? { bg: COLORS.errorSoft, fg: COLORS.errorDeep }
        : { bg: COLORS.paper, fg: COLORS.body };

  return (
    <View style={[styles.kpiCard, { backgroundColor: palette.bg }]}>
      <Text style={[styles.kpiValue, { color: palette.fg }]}>{value}</Text>
      <Text style={styles.kpiLabel}>{label}</Text>
      {detail ? <Text style={[styles.kpiDetail, { color: palette.fg }]}>{detail}</Text> : null}
    </View>
  );
}

function PunchTime({ label, value, timeZone }: { label: string; value?: string | null; timeZone?: string }) {
  return (
    <View style={styles.punchTime}>
      <Text style={styles.punchLabel}>{label}</Text>
      <Text style={styles.punchValue}>{formatTime(value, timeZone)}</Text>
    </View>
  );
}

function PunchButton({ label, onPress, loading }: { label: string; onPress: () => void; loading: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: loading }}
      disabled={loading}
      onPress={onPress}
      style={[styles.punchButton, loading && styles.punchDisabled]}
    >
      <Text style={styles.punchButtonText}>{loading ? 'Getting location…' : label}</Text>
      {loading ? <ActivityIndicator color={COLORS.white} size="small" style={styles.spinner} /> : null}
    </Pressable>
  );
}

function AttendanceRow({ record, timeZone }: { record: AttendanceRecord; timeZone?: string }) {
  const presentation = statusPresentation(record);
  const worked = formatDuration(record.workedHours, record.workedMinutes ?? record.totalWorkingMinutes);
  const hasPunches = Boolean(record.checkInTime || record.checkOutTime);
  const remoteMode = String((record as AttendanceRecord & { locationMode?: string }).locationMode || '').toUpperCase();
  const isRemote = remoteMode === 'REMOTE_ALLOWED' || remoteMode === 'WORK_FROM_HOME';

  return (
    <Card style={styles.recordCard}>
      <View style={styles.recordTop}>
        <View style={styles.recordCopy}>
          <Text style={styles.recordDate}>{formatDayLabel(record.date)}</Text>
          {hasPunches ? (
            <Text style={styles.recordTimes}>
              In: {formatTime(record.checkInTime, timeZone)} · Out: {formatTime(record.checkOutTime, timeZone)}
            </Text>
          ) : (
            <Text style={styles.recordTimes}>
              {presentation.label === 'LEAVE' || presentation.label === 'HALF DAY LEAVE'
                ? record.leaveType?.name || 'Approved leave'
                : presentation.label === 'OFF'
                  ? 'Weekly off'
                  : presentation.label === 'HOLIDAY'
                    ? 'Company holiday'
                    : 'No punches recorded'}
            </Text>
          )}
          {hasPunches ? <Text style={styles.recordMeta}>Worked {worked}</Text> : null}
          {isRemote ? (
            <Text style={styles.remoteMeta}>
              {remoteMode === 'WORK_FROM_HOME' ? 'WFH punch' : 'Remote punch'}
            </Text>
          ) : null}
        </View>
        <StatusPill label={presentation.label} tone={presentation.tone} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  remoteBanner: {
    backgroundColor: COLORS.successSoft,
    borderColor: COLORS.linkSoft,
  },
  remoteTitle: {
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 8,
  },
  remoteDetail: {
    color: COLORS.body,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  todayCard: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.hairline,
  },
  eyebrow: {
    color: COLORS.link,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  statusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  todayTitle: {
    color: COLORS.ink,
    fontSize: 24,
    fontWeight: '700',
  },
  times: {
    flexDirection: 'row',
    marginTop: 18,
    marginBottom: 18,
    gap: 16,
  },
  punchTime: {
    flex: 1,
  },
  punchLabel: {
    color: COLORS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  punchValue: {
    color: COLORS.ink,
    fontSize: 22,
    fontWeight: '700',
    marginTop: 6,
  },
  punchButton: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    backgroundColor: COLORS.link,
  },
  punchDisabled: {
    opacity: 0.7,
  },
  punchButtonText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 14,
  },
  spinner: {
    marginLeft: 8,
  },
  locationNote: {
    color: COLORS.body,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 12,
    textAlign: 'center',
  },
  completed: {
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: COLORS.successSoft,
    borderWidth: 1,
    borderColor: '#ABEFC6',
    padding: 12,
  },
  completedText: {
    color: COLORS.success,
    fontSize: 13,
    fontWeight: '700',
  },
  switcherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  navButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 6,
    minWidth: 64,
  },
  navDisabled: {
    opacity: 0.45,
  },
  navLabel: {
    color: COLORS.link,
    fontSize: 13,
    fontWeight: '700',
  },
  navLabelDisabled: {
    color: COLORS.muted,
  },
  monthTitle: {
    flex: 1,
    textAlign: 'center',
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    backgroundColor: COLORS.paper,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipActive: {
    backgroundColor: COLORS.linkSoft,
    borderColor: COLORS.linkSoft,
  },
  chipText: {
    color: COLORS.body,
    fontSize: 12,
    fontWeight: '700',
  },
  chipTextActive: {
    color: COLORS.linkDeep,
  },
  kpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
    minWidth: 140,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '700',
  },
  kpiLabel: {
    marginTop: 4,
    color: COLORS.body,
    fontSize: 12,
    fontWeight: '700',
  },
  kpiDetail: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: '700',
  },
  recordCard: {
    paddingVertical: 14,
  },
  fieldLabel: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.ink,
  },
  recordTop: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  recordCopy: {
    flex: 1,
  },
  recordDate: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  recordTimes: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 4,
    lineHeight: 18,
  },
  recordMeta: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 4,
  },
  remoteMeta: {
    color: COLORS.linkDeep,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 4,
  },
});
