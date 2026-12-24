import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ScrollViewProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COLORS, RADII } from '../theme';

type PageProps = ScrollViewProps & {
  title: string;
  subtitle?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
};

export function Page({ title, subtitle, children, refreshing = false, onRefresh, ...scrollProps }: PageProps) {
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 360 ? 16 : width < 600 ? 20 : 28;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        {...scrollProps}
        refreshControl={onRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.link} />
        ) : undefined}
        contentContainerStyle={[
          styles.pageContent,
          { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: horizontalPadding },
          scrollProps.contentContainerStyle,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandRow}>
          <View style={styles.brandMark}><Text style={styles.brandMarkText}>OD</Text></View>
          <Text style={styles.brandName}>OpsDeck</Text>
        </View>
        <Text style={styles.pageTitle} maxFontSizeMultiplier={1.3}>{title}</Text>
        {subtitle ? <Text style={styles.pageSubtitle} maxFontSizeMultiplier={1.3}>{subtitle}</Text> : null}
        <View style={styles.pageBody}>{children}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  secondary?: boolean;
  danger?: boolean;
  style?: ViewStyle;
  labelStyle?: TextStyle;
};

export function Button({
  label,
  onPress,
  disabled = false,
  loading = false,
  secondary = false,
  danger = false,
  style,
  labelStyle,
}: ButtonProps) {
  const backgroundColor = danger ? COLORS.error : secondary ? COLORS.white : COLORS.link;
  const textColor = secondary ? COLORS.ink : COLORS.white;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary ? styles.buttonSecondary : null,
        { backgroundColor, opacity: disabled ? 0.55 : pressed ? 0.84 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={textColor} /> : <Text style={[styles.buttonLabel, { color: textColor }, labelStyle]}>{label}</Text>}
    </Pressable>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return (
    <View accessibilityRole="alert" style={styles.errorNotice}>
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export function SectionHeading({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {detail ? <Text style={styles.sectionDetail}>{detail}</Text> : null}
    </View>
  );
}

export function StatusPill({ label, tone = 'default' }: { label: string; tone?: 'default' | 'success' | 'warning' | 'danger' }) {
  const palette = tone === 'success'
    ? { background: COLORS.successSoft, color: COLORS.success }
    : tone === 'warning'
      ? { background: COLORS.warningSoft, color: COLORS.warningDeep }
      : tone === 'danger'
        ? { background: COLORS.errorSoft, color: COLORS.errorDeep }
        : { background: COLORS.paper, color: COLORS.body };

  return (
    <View style={[styles.statusPill, { backgroundColor: palette.background }]}>
      <Text style={[styles.statusText, { color: palette.color }]}>{label}</Text>
    </View>
  );
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <View style={styles.emptyState}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyDetail}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.paper,
  },
  pageContent: {
    paddingTop: 12,
    paddingBottom: 34,
  },
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  brandMark: {
    alignItems: 'center',
    backgroundColor: COLORS.link,
    borderRadius: 9,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  brandMarkText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '700',
  },
  brandName: {
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  pageTitle: {
    color: COLORS.ink,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.7,
    flexShrink: 1,
  },
  pageSubtitle: {
    color: COLORS.body,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 5,
    flexShrink: 1,
  },
  pageBody: {
    marginTop: 20,
  },
  card: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.hairline,
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#101828',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 1,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  buttonSecondary: {
    borderColor: COLORS.hairlineStrong,
    borderWidth: 1,
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  errorNotice: {
    borderRadius: RADII.control,
    backgroundColor: COLORS.errorSoft,
    borderColor: COLORS.error,
    borderWidth: 1,
    padding: 13,
    marginBottom: 14,
  },
  errorText: {
    color: COLORS.error,
    fontSize: 14,
    lineHeight: 20,
  },
  sectionHeading: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 10,
  },
  sectionTitle: {
    color: COLORS.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  sectionDetail: {
    color: COLORS.body,
    fontSize: 12,
    flexShrink: 1,
    textAlign: 'right',
  },
  statusPill: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 22,
  },
  emptyTitle: {
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  emptyDetail: {
    color: COLORS.body,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 5,
    textAlign: 'center',
  },
});
