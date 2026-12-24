import React from 'react';
import { Text, TextInput } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionGate } from '../components/SessionGate';
import { AuthProvider } from '../context/AuthContext';
import { COLORS } from '../theme';

// Allow system font scaling up to ~1.3x; do not lock accessibility fonts completely.
const FONT_SCALE_CAP = 1.3;
const textDefaults = (Text as typeof Text & { defaultProps?: Record<string, unknown> }).defaultProps ?? {};
(Text as typeof Text & { defaultProps?: Record<string, unknown> }).defaultProps = {
  ...textDefaults,
  maxFontSizeMultiplier: FONT_SCALE_CAP,
};
const inputDefaults = (TextInput as typeof TextInput & { defaultProps?: Record<string, unknown> }).defaultProps ?? {};
(TextInput as typeof TextInput & { defaultProps?: Record<string, unknown> }).defaultProps = {
  ...inputDefaults,
  maxFontSizeMultiplier: FONT_SCALE_CAP,
};

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <SessionGate />
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.paper } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="login" />
          <Stack.Screen name="change-password" />
          <Stack.Screen name="complete-profile" />
          <Stack.Screen name="calendar" />
          <Stack.Screen name="(tabs)" />
        </Stack>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
