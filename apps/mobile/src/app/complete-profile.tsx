import React, { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { Button, ErrorNotice, Page } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
import { COLORS } from '../theme';
import { sessionHome } from '../utils/sessionRoute';

type ProfileForm = {
  firstName: string;
  lastName: string;
  phone: string;
  cnic: string;
  dateOfBirth: string;
  address: { street: string; city: string; state: string; country: string; postalCode: string };
  emergencyContact: { name: string; relationship: string; phone: string };
  bankDetails: { bankName: string; accountTitle: string; accountNumber: string; iban: string };
};

const emptyProfile = (): ProfileForm => ({
  firstName: '',
  lastName: '',
  phone: '',
  cnic: '',
  dateOfBirth: '',
  address: { street: '', city: '', state: '', country: 'Pakistan', postalCode: '' },
  emergencyContact: { name: '', relationship: '', phone: '' },
  bankDetails: { bankName: '', accountTitle: '', accountNumber: '', iban: '' },
});

export default function CompleteProfileScreen() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const [profile, setProfile] = useState<ProfileForm>(emptyProfile());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ profile?: ProfileForm }>('/employees/me/complete-profile')
      .then((data) => {
        if (data?.profile) setProfile({ ...emptyProfile(), ...data.profile, address: { ...emptyProfile().address, ...data.profile.address }, emergencyContact: { ...emptyProfile().emergencyContact, ...data.profile.emergencyContact }, bankDetails: { ...emptyProfile().bankDetails, ...data.profile.bankDetails } });
      })
      .catch((requestError) => setError(requestError instanceof Error ? requestError.message : 'Profile could not be loaded.'));
  }, []);

  if (!user) return <Redirect href="/login" />;
  if (user.mustChangePassword) return <Redirect href="/change-password" />;
  if (user.profileComplete !== false) return <Redirect href={sessionHome(user)} />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/employees/me/complete-profile', { method: 'PUT', body: { profile } });
      await refreshUser();
      router.replace('/(tabs)/home');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Profile could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Complete profile" subtitle="These details are required before you can use OpsDeck.">
      {error ? <ErrorNotice message={error} /> : null}
      <Field label="First name" value={profile.firstName} onChangeText={(firstName) => setProfile({ ...profile, firstName })} />
      <Field label="Last name" value={profile.lastName} onChangeText={(lastName) => setProfile({ ...profile, lastName })} />
      <Field label="Phone" value={profile.phone} onChangeText={(phone) => setProfile({ ...profile, phone })} />
      <Field label="CNIC" value={profile.cnic} onChangeText={(cnic) => setProfile({ ...profile, cnic })} />
      <Field label="Date of birth (YYYY-MM-DD)" value={profile.dateOfBirth} onChangeText={(dateOfBirth) => setProfile({ ...profile, dateOfBirth })} />
      <Field label="Street" value={profile.address.street} onChangeText={(street) => setProfile({ ...profile, address: { ...profile.address, street } })} />
      <Field label="City" value={profile.address.city} onChangeText={(city) => setProfile({ ...profile, address: { ...profile.address, city } })} />
      <Field label="Country" value={profile.address.country} onChangeText={(country) => setProfile({ ...profile, address: { ...profile.address, country } })} />
      <Field label="Emergency contact name" value={profile.emergencyContact.name} onChangeText={(name) => setProfile({ ...profile, emergencyContact: { ...profile.emergencyContact, name } })} />
      <Field label="Relationship" value={profile.emergencyContact.relationship} onChangeText={(relationship) => setProfile({ ...profile, emergencyContact: { ...profile.emergencyContact, relationship } })} />
      <Field label="Emergency phone" value={profile.emergencyContact.phone} onChangeText={(phone) => setProfile({ ...profile, emergencyContact: { ...profile.emergencyContact, phone } })} />
      <Field label="Bank name" value={profile.bankDetails.bankName} onChangeText={(bankName) => setProfile({ ...profile, bankDetails: { ...profile.bankDetails, bankName } })} />
      <Field label="Account title" value={profile.bankDetails.accountTitle} onChangeText={(accountTitle) => setProfile({ ...profile, bankDetails: { ...profile.bankDetails, accountTitle } })} />
      <Field label="Account number" value={profile.bankDetails.accountNumber} onChangeText={(accountNumber) => setProfile({ ...profile, bankDetails: { ...profile.bankDetails, accountNumber } })} />
      <Field label="IBAN (optional)" value={profile.bankDetails.iban} onChangeText={(iban) => setProfile({ ...profile, bankDetails: { ...profile.bankDetails, iban } })} />
      <Button label="Save profile" onPress={() => void submit()} loading={busy} />
    </Page>
  );
}

function Field({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ color: COLORS.ink, fontWeight: '700', marginBottom: 6 }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        style={{ borderWidth: 1, borderColor: COLORS.hairline, borderRadius: 12, padding: 12, color: COLORS.ink }}
      />
    </View>
  );
}
