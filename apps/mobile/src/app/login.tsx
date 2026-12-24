import React, { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { ApiError, apiRequest } from '../services/api';
import { Button, ErrorNotice } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { COLORS, RADII } from '../theme';
import type { LoginSession } from '../types';
import { sessionHome } from '../utils/sessionRoute';

type TwoFactorSetup = {
  qrCodeUrl: string;
  secret: string;
  recoveryCodes: string[];
};

type AuthFlow =
  | { type: 'verify'; challengeToken: string }
  | { type: 'setup'; challengeToken: string; setup: TwoFactorSetup }
  | null;

export default function LoginScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { user, sessionError, retrySession, establishSession } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [flow, setFlow] = useState<AuthFlow>(null);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (user) return <Redirect href={sessionHome(user)} />;

  const finishLogin = async (session: LoginSession) => {
    await establishSession(session);
    router.replace('/');
  };

  const submitCredentials = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest<LoginSession>('/auth/login', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), password },
        useSession: false,
        retryOnUnauthorized: false,
      });

      if (result.requires2FA) {
        if (!result.challengeToken) {
          throw new ApiError('The API did not return a 2FA challenge token.', 502);
        }

        if (result.isEnrolled) {
          setFlow({ type: 'verify', challengeToken: result.challengeToken });
        } else {
          const setup = await apiRequest<TwoFactorSetup>('/auth/2fa/setup', {
            method: 'POST',
            body: {},
            bearerToken: result.challengeToken,
            useSession: false,
            retryOnUnauthorized: false,
          });
          setFlow({ type: 'setup', challengeToken: result.challengeToken, setup });
        }
        setCode('');
        return;
      }

      await finishLogin(result);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  const submitTwoFactor = async () => {
    if (!flow) return;
    const normalizedCode = code.trim();
    if (flow.type === 'setup' && !/^\d{6}$/.test(normalizedCode)) {
      setError('Enter the current 6-digit code from your authenticator app.');
      return;
    }
    if (flow.type === 'verify' && useRecoveryCode && normalizedCode.length < 8) {
      setError('Enter one of your saved recovery codes.');
      return;
    }
    if (flow.type === 'verify' && !useRecoveryCode && !/^\d{6}$/.test(normalizedCode)) {
      setError('Enter the current 6-digit code from your authenticator app.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (flow.type === 'setup') {
        await apiRequest('/auth/2fa/confirm', {
          method: 'POST',
          body: { code: normalizedCode },
          bearerToken: flow.challengeToken,
          useSession: false,
          retryOnUnauthorized: false,
        });
      }

      const verificationBody = flow.type === 'verify' && useRecoveryCode
        ? { recoveryCode: normalizedCode }
        : { code: normalizedCode };
      const session = await apiRequest<LoginSession>('/auth/2fa/verify-login', {
        method: 'POST',
        body: verificationBody,
        bearerToken: flow.challengeToken,
        useSession: false,
        retryOnUnauthorized: false,
      });
      await finishLogin(session);
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : '2FA verification failed.';
      setError(message);
      if (requestError instanceof ApiError && requestError.status === 401) {
        setFlow(null);
        setPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.root}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: width < 360 ? 16 : 24,
            width: '100%',
            maxWidth: 508,
            alignSelf: 'center',
          },
        ]}
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandRow}>
          <View style={styles.brandMark}><Text style={styles.brandMarkText}>OD</Text></View>
          <View>
            <Text style={styles.brandName}>OpsDeck</Text>
            <Text style={styles.brandMeta}>People, time, and pay</Text>
          </View>
        </View>
        <Text style={styles.title}>{flow ? 'Verify your identity' : 'Sign in'}</Text>
        <Text style={styles.subtitle}>
          {flow ? 'Enter the code from your authenticator app.' : 'Use your company email and password.'}
        </Text>

        {sessionError ? (
          <View style={styles.sessionError}>
            <ErrorNotice message={`We could not verify the saved session. ${sessionError}`} />
            <Button label="Retry session" onPress={() => void retrySession()} secondary />
          </View>
        ) : null}
        {error ? <ErrorNotice message={error} /> : null}

        {!flow ? (
          <View style={styles.form}>
            <Text style={styles.label}>Work email</Text>
            <TextInput
              accessibilityLabel="Work email"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="you@company.com"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={email}
            />
            <Text style={styles.label}>Password</Text>
            <TextInput
              accessibilityLabel="Password"
              autoComplete="password"
              onChangeText={setPassword}
              onSubmitEditing={() => void submitCredentials()}
              placeholder="Enter your password"
              placeholderTextColor={COLORS.muted}
              secureTextEntry
              style={styles.input}
              value={password}
            />
            <Button
              label="Sign in"
              onPress={() => void submitCredentials()}
              loading={busy}
              disabled={!email.trim() || !password}
              style={styles.submitButton}
            />
          </View>
        ) : (
          <View style={styles.form}>
            {flow.type === 'setup' ? (
              <View style={styles.setupCard}>
                <Text style={styles.setupTitle}>Set up two-factor authentication</Text>
                <Text style={styles.setupCopy}>
                  Scan this QR code with an authenticator app, then enter its current 6-digit code.
                </Text>
                <Image source={{ uri: flow.setup.qrCodeUrl }} style={styles.qrCode} />
                <Text style={styles.secretLabel}>Can’t scan? Enter this setup key:</Text>
                <Text selectable style={styles.secret}>{flow.setup.secret}</Text>
                <Text style={styles.secretLabel}>Save these recovery codes somewhere private:</Text>
                <Text selectable style={styles.recoveryCodes}>{flow.setup.recoveryCodes.join('  ·  ')}</Text>
              </View>
            ) : null}

            <Text style={styles.label}>
              {flow.type === 'setup'
                ? 'Authenticator code'
                : useRecoveryCode ? 'Recovery code' : 'Authenticator code'}
            </Text>
            <TextInput
              accessibilityLabel={flow.type === 'setup' || !useRecoveryCode ? 'Authenticator code' : 'Recovery code'}
              autoCapitalize="characters"
              autoCorrect={false}
              keyboardType={flow.type === 'setup' || !useRecoveryCode ? 'number-pad' : 'default'}
              onChangeText={setCode}
              onSubmitEditing={() => void submitTwoFactor()}
              placeholder={flow.type === 'setup' || !useRecoveryCode ? '000000' : 'Enter a saved recovery code'}
              placeholderTextColor={COLORS.muted}
              style={styles.input}
              value={code}
            />
            {flow.type === 'verify' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setUseRecoveryCode((current) => !current);
                  setCode('');
                  setError(null);
                }}
                style={styles.recoveryToggle}
              >
                <Text style={styles.recoveryToggleText}>
                  {useRecoveryCode ? 'Use authenticator code' : 'Use a recovery code'}
                </Text>
              </Pressable>
            ) : null}
            <Button label="Verify and continue" onPress={() => void submitTwoFactor()} loading={busy} style={styles.submitButton} />
            <Button
              label="Back to sign in"
              onPress={() => {
                setFlow(null);
                setCode('');
                setError(null);
              }}
              secondary
              style={styles.backButton}
            />
          </View>
        )}

        <Text style={styles.footer}>Your company role decides what you can open.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.paper,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 32,
  },
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    marginBottom: 28,
  },
  brandMark: {
    alignItems: 'center',
    backgroundColor: COLORS.link,
    borderRadius: 12,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  brandMarkText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
  brandName: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  brandMeta: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 2,
  },
  title: {
    color: COLORS.ink,
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  subtitle: {
    color: COLORS.body,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 25,
  },
  form: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.hairline,
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 19,
  },
  label: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 7,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: RADII.control,
    paddingHorizontal: 13,
    color: COLORS.ink,
    backgroundColor: COLORS.white,
    fontSize: 15,
    marginBottom: 17,
  },
  submitButton: {
    marginTop: 5,
  },
  backButton: {
    marginTop: 10,
  },
  sessionError: {
    marginBottom: 12,
  },
  setupCard: {
    alignItems: 'center',
    borderRadius: RADII.control,
    backgroundColor: COLORS.paper,
    padding: 14,
    marginBottom: 18,
  },
  setupTitle: {
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  setupCopy: {
    color: COLORS.body,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
    textAlign: 'center',
  },
  qrCode: {
    width: 176,
    height: 176,
    marginVertical: 12,
  },
  secretLabel: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 8,
    textAlign: 'center',
  },
  secret: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 5,
    textAlign: 'center',
  },
  recoveryCodes: {
    color: COLORS.ink,
    fontSize: 12,
    lineHeight: 19,
    marginTop: 5,
    textAlign: 'center',
  },
  recoveryToggle: {
    alignSelf: 'flex-end',
    paddingVertical: 4,
    marginTop: -8,
    marginBottom: 12,
  },
  recoveryToggleText: {
    color: COLORS.link,
    fontSize: 13,
    fontWeight: '600',
  },
  footer: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 24,
    textAlign: 'center',
  },
});
