import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { CalendarEventCard } from '../components/CalendarEventCard';
import { Card, EmptyState, ErrorNotice, Page } from '../components/ui';
import { getUpcomingCalendarEvents } from '../services/calendar';
import type { CalendarEvent } from '../types';

export default function CalendarScreen() {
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
