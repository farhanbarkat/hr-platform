import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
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
import { COLORS, RADII } from '../../theme';

type Address = {
  street?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
};

type EmergencyContact = {
  name?: string;
  relationship?: string;
  phone?: string;
};

type ProfileEmployee = {
  _id: string;
  employeeCode?: string;
  employeeId?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  cnic?: string;
  address?: Address | string;
  dateOfJoining?: string | null;
  joiningDate?: string | null;
  employmentStatus?: string;
  designation?: string;
  departmentId?: { _id?: string; name?: string } | null;
  reportingManagerId?: {
    _id?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
  } | null;
  emergencyContact?: EmergencyContact;
};

type ProfilePayload = {
  _id?: string;
  user?: {
    name?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    role?: string;
    isActive?: boolean;
  };
  employee?: ProfileEmployee;
};

const emptyEmergency: EmergencyContact = { name: '', relationship: '', phone: '' };
const emptyAddress: Address = { street: '', city: '', state: '', country: '', postalCode: '' };

const formatAddress = (address?: Address | string | null) => {
  if (!address) return '—';
  if (typeof address === 'string') return address.trim() || '—';
  const parts = [address.street, address.city, address.state, address.country, address.postalCode]
    .map((part) => String(part || '').trim())
    .filter(Boolean);
  return parts.length ? parts.join(', ') : '—';
};

const displayValue = (value?: string | null) => String(value || '').trim() || '—';

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function PasswordField({
  label,
  value,
  onChangeText,
  visible,
  onToggleVisible,
}: {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  visible: boolean;
  onToggleVisible: () => void;
}) {
  return (
    <View style={styles.fieldBlock}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.passwordRow}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={COLORS.muted}
          style={styles.passwordInput}
        />
        <Pressable accessibilityRole="button" onPress={onToggleVisible} style={styles.eyeButton}>
          <MaterialCommunityIcons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color={COLORS.body} />
        </Pressable>
      </View>
    </View>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const [contactForm, setContactForm] = useState({
    phone: '',
    address: emptyAddress,
    emergencyContact: emptyEmergency,
  });
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPasswords, setShowPasswords] = useState({ current: false, next: false, confirm: false });
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<ProfilePayload>('/employees/me');
      setProfile(data);
      const employee: ProfileEmployee = data?.employee || { _id: '' };
      const address = employee.address && typeof employee.address === 'object'
        ? { ...emptyAddress, ...employee.address }
        : emptyAddress;
      setContactForm({
        phone: employee.phone || '',
        address,
        emergencyContact: { ...emptyEmergency, ...(employee.emergencyContact || {}) },
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to load your profile.');
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void loadProfile();
  }, [loadProfile]));

  const account = profile?.user || {};
  const employee: ProfileEmployee = profile?.employee || { _id: '' };
  const manager = employee.reportingManagerId;
  const displayName = useMemo(() => {
    const fromEmployee = `${employee.firstName || ''} ${employee.lastName || ''}`.trim();
    const fromUser = `${account.firstName || ''} ${account.lastName || ''}`.trim();
    return fromEmployee || account.name || fromUser || user?.name || user?.email || 'Your profile';
  }, [account, employee, user]);

  const managerName = manager
    ? `${manager.firstName || ''} ${manager.lastName || ''}`.trim() || '—'
    : '—';

  const saveContact = async () => {
    setSavingContact(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/employees/me', {
        method: 'PATCH',
        body: {
          phone: contactForm.phone,
          address: contactForm.address,
          emergencyContact: contactForm.emergencyContact,
        },
      });
      setNotice('Contact and emergency details updated.');
      setEditing(false);
      await loadProfile();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to update contact details.');
    } finally {
      setSavingContact(false);
    }
  };

  const submitPassword = async () => {
    setPasswordError(null);
    if (passwordForm.newPassword.length < 10) {
      setPasswordError('New password must be at least 10 characters.');
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    if (passwordForm.currentPassword === passwordForm.newPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }

    setSavingPassword(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: passwordForm,
      });
      setPasswordOpen(false);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      Alert.alert('Password updated', 'Sign in again on other devices.', [
        {
          text: 'OK',
          onPress: () => {
            void signOut()
              .then(() => router.replace('/login'))
              .catch(() => router.replace('/login'));
          },
        },
      ]);
    } catch (requestError) {
      setPasswordError(requestError instanceof Error ? requestError.message : 'Unable to change password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const clearLocalSession = async () => {
    try {
      await signOut();
    } catch {
      // Local logout still proceeds to login.
    }
    router.replace('/login');
  };

  const handleSignOut = () => {
    Alert.alert('Sign out', 'Sign out of this OpsDeck account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void clearLocalSession();
        },
      },
    ]);
  };

  const submitDeleteAccount = async () => {
    setDeleteError(null);
    if (deleteConfirmation.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE to confirm.');
      return;
    }
    setDeletingAccount(true);
    try {
      await apiRequest('/auth/delete-account', {
        method: 'POST',
        body: { confirmation: 'DELETE' },
      });
      setDeleteOpen(false);
      await clearLocalSession();
    } catch (requestError) {
      setDeleteError(requestError instanceof Error ? requestError.message : 'Unable to delete account.');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <Page title="My Profile" subtitle="Personal details, emergency contact, and password">
      {error ? <ErrorNotice message={error} /> : null}
      {notice ? (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}

      {loading && !profile ? (
        <Card><EmptyState title="Loading profile" detail="Fetching your account details." /></Card>
      ) : null}

      {profile ? (
        <>
          <Card>
            <Text style={styles.heroName}>{displayName}</Text>
            <Text style={styles.heroEmail}>{displayValue(account.email || employee.email || user?.email)}</Text>
            <View style={styles.badgeRow}>
              <StatusPill label={account.role || user?.role || 'MEMBER'} tone="default" />
            </View>
          </Card>

          <SectionHeading title="Work information" detail="Read-only" />
          <Card>
            <DetailRow label="Employee code" value={displayValue(employee.employeeCode || employee.employeeId)} />
            <DetailRow label="Department" value={displayValue(employee.departmentId?.name)} />
            <DetailRow label="Designation" value={displayValue(employee.designation)} />
            <DetailRow label="Reports to" value={managerName} />
            <DetailRow label="Manager email" value={displayValue(manager?.email)} />
            <DetailRow
              label="Date of joining"
              value={
                employee.dateOfJoining || employee.joiningDate
                  ? new Date(String(employee.dateOfJoining || employee.joiningDate)).toLocaleDateString()
                  : '—'
              }
            />
            <DetailRow label="Employment status" value={displayValue(employee.employmentStatus)} />
            <DetailRow label="CNIC" value={displayValue(employee.cnic)} />
          </Card>

          <SectionHeading title="Contact & emergency" />
          <Card>
            {!editing ? (
              <>
                <DetailRow label="Phone" value={displayValue(employee.phone)} />
                <DetailRow label="Address" value={formatAddress(employee.address)} />
                <DetailRow label="Emergency name" value={displayValue(employee.emergencyContact?.name)} />
                <DetailRow label="Relationship" value={displayValue(employee.emergencyContact?.relationship)} />
                <DetailRow label="Emergency phone" value={displayValue(employee.emergencyContact?.phone)} />
                <Button label="Edit contact & emergency info" onPress={() => setEditing(true)} secondary style={styles.sectionButton} />
              </>
            ) : (
              <>
                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldLabel}>Phone</Text>
                  <TextInput
                    value={contactForm.phone}
                    onChangeText={(phone) => setContactForm((prev) => ({ ...prev, phone }))}
                    keyboardType="phone-pad"
                    placeholderTextColor={COLORS.muted}
                    style={styles.input}
                  />
                </View>
                {(['street', 'city', 'state', 'country', 'postalCode'] as const).map((key) => (
                  <View key={key} style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>{key === 'postalCode' ? 'Postal code' : key}</Text>
                    <TextInput
                      value={contactForm.address[key] || ''}
                      onChangeText={(value) =>
                        setContactForm((prev) => ({
                          ...prev,
                          address: { ...prev.address, [key]: value },
                        }))
                      }
                      placeholderTextColor={COLORS.muted}
                      style={styles.input}
                    />
                  </View>
                ))}
                {(['name', 'relationship', 'phone'] as const).map((key) => (
                  <View key={`emergency-${key}`} style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Emergency {key}</Text>
                    <TextInput
                      value={contactForm.emergencyContact[key] || ''}
                      onChangeText={(value) =>
                        setContactForm((prev) => ({
                          ...prev,
                          emergencyContact: { ...prev.emergencyContact, [key]: value },
                        }))
                      }
                      keyboardType={key === 'phone' ? 'phone-pad' : 'default'}
                      placeholderTextColor={COLORS.muted}
                      style={styles.input}
                    />
                  </View>
                ))}
                <View style={styles.editActions}>
                  <Button label="Cancel" onPress={() => setEditing(false)} secondary style={styles.editActionButton} />
                  <Button label="Save" onPress={() => { void saveContact(); }} loading={savingContact} style={styles.editActionButton} />
                </View>
              </>
            )}
          </Card>

          <SectionHeading title="Security" />
          <Card>
            <Text style={styles.securityCopy}>
              Change your password. Other devices will need to sign in again.
            </Text>
            <Button
              label="Change password"
              onPress={() => {
                setPasswordError(null);
                setPasswordOpen(true);
              }}
              style={styles.sectionButton}
            />
            <Button label="Sign out" onPress={handleSignOut} danger style={styles.sectionButton} />
          </Card>

          <SectionHeading title="Account" />
          <Card>
            <Text style={styles.securityCopy}>
              Delete your OpsDeck login. Your account is disabled immediately; company HR may retain payroll records as required by law.
            </Text>
            <Button
              label="Delete account"
              danger
              onPress={() => {
                setDeleteError(null);
                setDeleteConfirmation('');
                setDeleteOpen(true);
              }}
              style={styles.sectionButton}
            />
          </Card>
        </>
      ) : null}

      <Modal visible={passwordOpen} animationType="slide" transparent onRequestClose={() => setPasswordOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Change password</Text>
              <Pressable accessibilityRole="button" onPress={() => setPasswordOpen(false)}>
                <MaterialCommunityIcons name="close" size={22} color={COLORS.body} />
              </Pressable>
            </View>
            {passwordError ? <ErrorNotice message={passwordError} /> : null}
            <PasswordField
              label="Current password"
              value={passwordForm.currentPassword}
              onChangeText={(currentPassword) => setPasswordForm((prev) => ({ ...prev, currentPassword }))}
              visible={showPasswords.current}
              onToggleVisible={() => setShowPasswords((prev) => ({ ...prev, current: !prev.current }))}
            />
            <PasswordField
              label="New password"
              value={passwordForm.newPassword}
              onChangeText={(newPassword) => setPasswordForm((prev) => ({ ...prev, newPassword }))}
              visible={showPasswords.next}
              onToggleVisible={() => setShowPasswords((prev) => ({ ...prev, next: !prev.next }))}
            />
            <PasswordField
              label="Confirm new password"
              value={passwordForm.confirmPassword}
              onChangeText={(confirmPassword) => setPasswordForm((prev) => ({ ...prev, confirmPassword }))}
              visible={showPasswords.confirm}
              onToggleVisible={() => setShowPasswords((prev) => ({ ...prev, confirm: !prev.confirm }))}
            />
            <Text style={styles.hint}>Minimum 10 characters.</Text>
            <Button label="Update password" onPress={() => { void submitPassword(); }} loading={savingPassword} />
          </View>
        </View>
      </Modal>

      <Modal visible={deleteOpen} animationType="slide" transparent onRequestClose={() => setDeleteOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Delete account</Text>
              <Pressable accessibilityRole="button" onPress={() => setDeleteOpen(false)}>
                <MaterialCommunityIcons name="close" size={22} color={COLORS.body} />
              </Pressable>
            </View>
            <Text style={styles.securityCopy}>
              This disables your login immediately. Type DELETE to confirm.
            </Text>
            {deleteError ? <ErrorNotice message={deleteError} /> : null}
            <View style={styles.fieldBlock}>
              <Text style={styles.fieldLabel}>Confirmation</Text>
              <TextInput
                value={deleteConfirmation}
                onChangeText={setDeleteConfirmation}
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder="DELETE"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
              />
            </View>
            <Button
              label="Permanently delete account"
              danger
              onPress={() => { void submitDeleteAccount(); }}
              loading={deletingAccount}
            />
          </View>
        </View>
      </Modal>
    </Page>
  );
}

const styles = StyleSheet.create({
  notice: {
    borderRadius: RADII.control,
    backgroundColor: COLORS.successSoft,
    borderColor: COLORS.linkSoft,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
  },
  noticeText: {
    color: COLORS.linkDeep,
    fontSize: 14,
    fontWeight: '600',
  },
  heroName: {
    color: COLORS.ink,
    fontSize: 22,
    fontWeight: '700',
  },
  heroEmail: {
    color: COLORS.body,
    fontSize: 13,
    marginTop: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  detailRow: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.hairline,
  },
  detailLabel: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  detailValue: {
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  sectionButton: {
    marginTop: 12,
  },
  fieldBlock: {
    marginBottom: 12,
  },
  fieldLabel: {
    color: COLORS.body,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.control,
    backgroundColor: COLORS.paper,
    color: COLORS.ink,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.control,
    backgroundColor: COLORS.paper,
  },
  passwordInput: {
    flex: 1,
    color: COLORS.ink,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  eyeButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  editActions: {
    flexDirection: 'row',
    gap: 10,
  },
  editActionButton: {
    flex: 1,
  },
  securityCopy: {
    color: COLORS.body,
    fontSize: 14,
    lineHeight: 20,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23,23,23,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    color: COLORS.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  hint: {
    color: COLORS.muted,
    fontSize: 12,
    marginBottom: 10,
  },
});
