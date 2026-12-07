import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { CalendarEventCard } from '../components/CalendarEventCard';
import { Card, EmptyState, ErrorNotice, Page } from '../components/ui';
import { getUpcomingCalendarEvents } from '../services/calendar';
import { COLORS } from '../theme';
import type { CalendarEvent } from '../types';

export default function CalendarScreen() {
  const router = useRouter();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEvents(await getUpcomingCalendarEvents());
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Calendar events could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void loadEvents();
  }, [loadEvents]));

  return (
    <Page
      title="Company calendar"
      subtitle="Company and team events scheduled over the next 30 days."
      refreshing={loading}
      onRefresh={() => void loadEvents()}
    >
      <View style={styles.backRow}>
        <Pressable accessibilityRole="button" onPress={() => router.back()}>
          <Text style={styles.backLink}>← Back</Text>
        </Pressable>
      </View>
      {error ? <ErrorNotice message={error} /> : null}
      {loading && !events.length ? (
        <Card><EmptyState title="Loading calendar" detail="Fetching upcoming company events." /></Card>
      ) : null}
      {!loading && !error && !events.length ? (
        <Card><EmptyState title="No upcoming events" detail="New company events will appear here when scheduled." /></Card>
      ) : null}
      {events.map((event) => <CalendarEventCard key={event._id} event={event} />)}
    </Page>
  );
}

const styles = StyleSheet.create({
  backRow: {
    marginBottom: 12,
  },
  backLink: {
    color: COLORS.link,
    fontSize: 14,
    fontWeight: '700',
  },
});
