import React, { useCallback, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useFocusEffect } from 'expo-router';
import { Button, Card, EmptyState, ErrorNotice, Page, SectionHeading, StatusPill } from '../../components/ui';
import { apiRequest } from '../../services/api';
import { COLORS, RADII } from '../../theme';
import type { LeaveBalance, LeaveRequest, LeaveType } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { formatApiDate, formatDisplayDate, readableStatus } from '../../utils/format';

type DateField = 'start' | 'end' | null;

export default function LeaveScreen() {
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [selectedTypeId, setSelectedTypeId] = useState('');
  const [startDate, setStartDate] = useState(new Date());
  const [endDate, setEndDate] = useState(new Date());
  const [dateField, setDateField] = useState<DateField>(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typeError, setTypeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dayType, setDayType] = useState<'FULL' | 'HALF_FIRST' | 'HALF_SECOND'>('FULL');
  const { user } = useAuth();
  const timezone = user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi';

  const loadLeaveData = useCallback(async () => {
    setError(null);
    setTypeError(null);
    const [requestResult, balanceResult, typesResult] = await Promise.allSettled([
      apiRequest<LeaveRequest[]>('/leave/my-requests'),
      apiRequest<LeaveBalance[]>('/leave/my-balances'),
      apiRequest<LeaveType[]>('/leave/types'),
    ]);

    if (requestResult.status === 'fulfilled') {
      setRequests(requestResult.value);
    } else {
      setError(requestResult.reason instanceof Error ? requestResult.reason.message : 'Your leave requests could not be loaded.');
    }

    if (balanceResult.status === 'fulfilled') {
      setBalances(balanceResult.value);
    } else {
      setError((current) => current || (balanceResult.reason instanceof Error ? balanceResult.reason.message : 'Your leave balances could not be loaded.'));
    }

    if (typesResult.status === 'fulfilled') {
      const activeTypes = typesResult.value.filter((type) => type.isActive);
      setLeaveTypes(activeTypes);
      setSelectedTypeId((current) => current || activeTypes[0]?._id || '');
    } else {
      setTypeError(typesResult.reason instanceof Error ? typesResult.reason.message : 'Leave types could not be loaded.');
    }

    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => {
    void loadLeaveData();
  }, [loadLeaveData]));

  const selectedType = useMemo(
    () => leaveTypes.find((type) => type._id === selectedTypeId),
    [leaveTypes, selectedTypeId]
  );

  const submitLeaveRequest = async () => {
    if (!selectedTypeId) {
      setError('Choose a leave type before submitting.');
      return;
    }
    if (!reason.trim()) {
      setError('Add a short reason for your leave request.');
      return;
    }
    if (formatApiDate(endDate, timezone) < formatApiDate(startDate, timezone)) {
      setError('The end date must be on or after the start date.');
      return;
    }
    if (dayType !== 'FULL' && formatApiDate(endDate, timezone) !== formatApiDate(startDate, timezone)) {
      setError('A half-day leave must start and end on the same date.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/leave/apply', {
        method: 'POST',
        body: {
          leaveTypeId: selectedTypeId,
          startDate: formatApiDate(startDate, timezone),
          endDate: formatApiDate(dayType === 'FULL' ? endDate : startDate, timezone),
          dayType,
          reason: reason.trim(),
        },
      });
      setNotice('Leave request submitted to your approval workflow.');
      setReason('');
      await loadLeaveData();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Your leave request could not be submitted.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedDate = dateField === 'start' ? startDate : endDate;
  const onDateChange = (event: DateTimePickerEvent, value?: Date) => {
    if (value) {
      if (dateField === 'start') setStartDate(value);
      if (dateField === 'end') setEndDate(value);
    }
    if (Platform.OS !== 'ios' || event.type === 'dismissed') setDateField(null);
  };

  return (
    <Page
      title="Leave"
      subtitle="Check your balances, follow requests, or send a new request."
      refreshing={loading}
      onRefresh={() => void loadLeaveData()}
    >
      {error ? <ErrorNotice message={error} /> : null}
      {notice ? <View style={styles.successNotice}><Text style={styles.successText}>{notice}</Text></View> : null}

      <SectionHeading title="Your balances" />
      {balances.length ? (
        <View style={styles.balanceGrid}>
          {balances.map((balance) => (
            <BalanceCard key={balance._id} balance={balance} />
          ))}
        </View>
      ) : !loading ? (
        <Card><EmptyState title="No balances found" detail="Your company may not have initialized leave balances for this year yet." /></Card>
      ) : null}

      <SectionHeading title="Request time off" />
      <Card>
        {typeError ? <ErrorNotice message={typeError} /> : null}
        <Text style={styles.fieldLabel}>Leave type</Text>
        {leaveTypes.length ? (
          <View style={styles.typeChoices}>
            {leaveTypes.map((type) => {
              const selected = type._id === selectedTypeId;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  key={type._id}
                  onPress={() => setSelectedTypeId(type._id)}
                  style={[styles.typeChoice, selected && styles.typeChoiceSelected]}
                >
                  <Text style={[styles.typeName, selected && styles.typeNameSelected]}>{type.name}</Text>
                  <Text style={[styles.typeDetail, selected && styles.typeNameSelected]}>{type.isPaid ? 'Paid' : 'Unpaid'}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Text style={styles.mutedText}>No active leave types are available.</Text>
        )}

        <Text style={styles.fieldLabel}>Duration</Text>
        <View style={styles.typeChoices}>
          {([
            ['FULL', 'Full day'],
            ['HALF_FIRST', 'Half day morning'],
            ['HALF_SECOND', 'Half day afternoon'],
          ] as const).map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              onPress={() => {
                setDayType(value);
                if (value !== 'FULL') setEndDate(startDate);
              }}
              style={[styles.typeChoice, dayType === value && styles.typeChoiceSelected]}
            >
              <Text style={[styles.typeName, dayType === value && styles.typeNameSelected]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.fieldLabel}>Start date</Text>
        <DateButton label={formatDisplayDate(startDate, timezone)} onPress={() => setDateField('start')} />
        <Text style={styles.fieldLabel}>End date</Text>
        <DateButton label={formatDisplayDate(endDate, timezone)} onPress={() => setDateField('end')} />
        <Text style={styles.fieldLabel}>Reason</Text>
        <TextInput
          accessibilityLabel="Reason for leave"
          multiline
          onChangeText={setReason}
          placeholder="Add a short reason"
          placeholderTextColor={COLORS.muted}
          style={styles.reasonInput}
          textAlignVertical="top"
          value={reason}
        />
        <Button
          label="Submit leave request"
          onPress={() => void submitLeaveRequest()}
          loading={submitting}
          disabled={!selectedType || !reason.trim()}
        />
      </Card>

      <SectionHeading title="Recent requests" detail={`${requests.length} shown`} />
      {requests.length ? requests.map((request) => (
        <RequestCard
          key={request._id}
          request={request}
          timezone={timezone}
          onCancel={async () => {
            try {
              await apiRequest(`/leave/requests/${request._id}/cancel`, { method: 'PATCH' });
              await loadLeaveData();
            } catch (requestError) {
              setError(requestError instanceof Error ? requestError.message : 'Leave could not be cancelled.');
            }
          }}
        />
      )) : !loading ? (
        <Card><EmptyState title="No requests yet" detail="Your leave requests will appear here." /></Card>
      ) : null}

      {dateField && Platform.OS === 'ios' ? (
        <Modal animationType="slide" transparent visible onRequestClose={() => setDateField(null)}>
          <View style={styles.modalScrim}>
            <View style={styles.dateModal}>
              <Text style={styles.dateModalTitle}>Choose {dateField === 'start' ? 'start' : 'end'} date</Text>
              <DateTimePicker
                display="spinner"
                mode="date"
                onChange={onDateChange}
                value={selectedDate}
              />
              <Button label="Done" onPress={() => setDateField(null)} />
            </View>
          </View>
        </Modal>
      ) : dateField ? (
        <DateTimePicker
          display="default"
          mode="date"
          onChange={onDateChange}
          value={selectedDate}
        />
      ) : null}
    </Page>
  );
}

function DateButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.dateButton}>
      <Text style={styles.dateButtonText}>{label}</Text>
      <Text style={styles.dateButtonHint}>Change</Text>
    </Pressable>
  );
}

function BalanceCard({ balance }: { balance: LeaveBalance }) {
  const reference = balance.leaveTypeId;
  const name = typeof reference === 'object'
    ? reference.name || 'Leave'
    : balance.leaveType || 'Leave';

  return (
    <Card style={styles.balanceCard}>
      <Text style={styles.balanceName}>{name}</Text>
      <Text style={styles.balanceCount}>{Math.max(0, Number(balance.remaining || 0) - Number(balance.pending || 0))}</Text>
      <Text style={styles.balanceDetail}>of {balance.allotted ?? '—'} days available{balance.pending ? ` · ${balance.pending} pending` : ''}</Text>
    </Card>
  );
}

function RequestCard({ request, timezone, onCancel }: { request: LeaveRequest; timezone: string; onCancel: () => void }) {
  const reference = request.leaveTypeId;
  const name = typeof reference === 'object'
    ? reference.name || 'Leave request'
    : 'Leave request';
  const tone = request.status === 'APPROVED'
    ? 'success'
    : request.status === 'REJECTED'
      ? 'danger'
      : 'warning';

  return (
    <Card style={styles.requestCard}>
      <View style={styles.requestTop}>
        <Text style={styles.requestTitle}>{name}</Text>
        <StatusPill label={readableStatus(request.status)} tone={tone} />
      </View>
      <Text style={styles.requestDates}>
        {formatDisplayDate(request.startDate, timezone)} – {formatDisplayDate(request.endDate, timezone)}
        {request.totalDays ? ` · ${request.totalDays} days` : ''}
        {request.dayType && request.dayType !== 'FULL' ? ' · half day' : ''}
      </Text>
      {request.reason ? <Text style={styles.requestReason}>{request.reason}</Text> : null}
      {['PENDING_MANAGER', 'PENDING_HR', 'APPROVED'].includes(request.status) ? (
        <Button label="Cancel leave" secondary onPress={onCancel} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  balanceGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  balanceCard: {
    width: '48%',
    minHeight: 105,
    marginRight: '2%',
    padding: 14,
  },
  balanceName: {
    color: COLORS.body,
    fontSize: 12,
    fontWeight: '600',
  },
  balanceCount: {
    color: COLORS.ink,
    fontSize: 25,
    fontWeight: '700',
    marginTop: 6,
  },
  balanceDetail: {
    color: COLORS.body,
    fontSize: 11,
    marginTop: 2,
  },
  fieldLabel: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 7,
    marginTop: 13,
  },
  typeChoices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 3,
  },
  typeChoice: {
    backgroundColor: COLORS.paper,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.control,
    paddingHorizontal: 11,
    paddingVertical: 9,
    marginRight: 7,
    marginBottom: 7,
  },
  typeChoiceSelected: {
    backgroundColor: COLORS.ink,
    borderColor: COLORS.ink,
  },
  typeName: {
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  typeNameSelected: {
    color: COLORS.white,
  },
  typeDetail: {
    color: COLORS.body,
    fontSize: 10,
    marginTop: 2,
  },
  mutedText: {
    color: COLORS.body,
    fontSize: 13,
  },
  dateButton: {
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderColor: COLORS.hairline,
    borderRadius: RADII.control,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 13,
  },
  dateButtonText: {
    color: COLORS.ink,
    fontSize: 14,
  },
  dateButtonHint: {
    color: COLORS.link,
    fontSize: 12,
    fontWeight: '700',
  },
  reasonInput: {
    minHeight: 84,
    backgroundColor: COLORS.white,
    borderColor: COLORS.hairline,
    borderRadius: RADII.control,
    borderWidth: 1,
    color: COLORS.ink,
    fontSize: 14,
    padding: 12,
    marginBottom: 15,
  },
  requestCard: {
    paddingVertical: 14,
  },
  requestTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  requestTitle: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
    marginRight: 8,
  },
  requestDates: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 8,
  },
  requestReason: {
    color: COLORS.ink,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  successNotice: {
    backgroundColor: COLORS.successSoft,
    borderColor: COLORS.link,
    borderRadius: RADII.control,
    borderWidth: 1,
    padding: 12,
    marginBottom: 13,
  },
  successText: {
    color: COLORS.success,
    fontSize: 13,
    fontWeight: '600',
  },
  modalScrim: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(23,23,23,0.42)',
  },
  dateModal: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
  },
  dateModalTitle: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
});
