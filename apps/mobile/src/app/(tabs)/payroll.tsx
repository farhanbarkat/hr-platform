import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Card, EmptyState, ErrorNotice, Page, StatusPill } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { ApiError, apiRequest } from '../../services/api';
import { COLORS } from '../../theme';
import type { Payslip } from '../../types';
import { formatMoney, formatPeriod, readableStatus } from '../../utils/format';

export default function PayrollScreen() {
  const { user } = useAuth();
  const companyName = user?.company?.name || 'Company';
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);

  const loadPayslips = useCallback(async () => {
    setError(null);
    setAccessDenied(false);
    try {
      setPayslips(await apiRequest<Payslip[]>('/payroll/my-payslips'));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Payslips could not be loaded.');
      setAccessDenied(requestError instanceof ApiError && requestError.status === 403);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void loadPayslips();
  }, [loadPayslips]));

  return (
    <Page
      title="Payslips"
      subtitle="Your published payroll records, retrieved securely from your workspace."
      refreshing={loading}
      onRefresh={() => void loadPayslips()}
    >
      {error ? <ErrorNotice message={error} /> : null}
      {payslips.length ? payslips.map((payslip) => <PayslipCard key={payslip._id} payslip={payslip} companyName={companyName} />) : !loading && !error ? (
        <Card><EmptyState title="No payslips available" detail="Approved and paid payslips will appear here when published." /></Card>
      ) : null}
      {loading && !payslips.length ? (
        <Card><EmptyState title="Loading payslips" detail="Checking for your latest payroll records." /></Card>
      ) : null}
      {accessDenied ? (
        <Card style={styles.lockedCard}>
          <Text style={styles.lockedTitle}>Payroll access is controlled by your company</Text>
          <Text style={styles.lockedCopy}>Ask your company administrator to enable payroll access or confirm your permissions.</Text>
        </Card>
      ) : null}
    </Page>
  );
}

function PayslipCard({ payslip, companyName }: { payslip: Payslip; companyName: string }) {
  return (
    <Card>
      <View style={styles.payslipHeader}>
        <View style={styles.payslipMeta}>
          <Text style={styles.companyName}>{companyName}</Text>
          <Text style={styles.period}>{formatPeriod(payslip.period, payslip.payPeriodMonth, payslip.payPeriodYear)}</Text>
          <Text style={styles.description}>Net pay</Text>
        </View>
        <StatusPill label={readableStatus(payslip.status)} tone="success" />
      </View>
      <Text style={styles.netPay}>{formatMoney(payslip.netPay)}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  payslipHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  payslipMeta: {
    flex: 1,
    flexShrink: 1,
  },
  companyName: {
    color: COLORS.body,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  period: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  description: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 4,
    lineHeight: 17,
  },
  netPay: {
    color: COLORS.ink,
    fontSize: 28,
    fontWeight: '700',
    marginTop: 14,
  },
  lockedCard: {
    backgroundColor: COLORS.warningSoft,
    borderColor: COLORS.warning,
  },
  lockedTitle: {
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  lockedCopy: {
    color: COLORS.body,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 5,
  },
});
