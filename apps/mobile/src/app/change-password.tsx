import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { Button, ErrorNotice, Page } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import { COLORS } from '../theme';
import { sessionHome } from '../utils/sessionRoute';

export default function ChangePasswordScreen() {
  const router = useRouter();
  const { user, refreshUser, signOut } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) return <Redirect href="/login" />;
  if (!user.mustChangePassword) return <Redirect href={sessionHome(user)} />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword, confirmPassword },
      });
      await signOut();
      router.replace('/login');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Password could not be changed.');
      await refreshUser().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Change password" subtitle="Set a new password before using the workspace.">
      {error ? <ErrorNotice message={error} /> : null}
      <Field label="Current password" value={currentPassword} onChangeText={setCurrentPassword} />
      <Field label="New password" value={newPassword} onChangeText={setNewPassword} />
      <Field label="Confirm new password" value={confirmPassword} onChangeText={setConfirmPassword} />
      <Button label="Save password" onPress={() => void submit()} loading={busy} />
    </Page>
  );
}

function Field({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ color: COLORS.ink, fontWeight: '700', marginBottom: 6 }}>{label}</Text>
      <TextInput
        secureTextEntry
        value={value}
        onChangeText={onChangeText}
        style={{ borderWidth: 1, borderColor: COLORS.hairlineStrong, borderRadius: 12, padding: 12, color: COLORS.ink, backgroundColor: COLORS.white }}
      />
    </View>
  );
}
