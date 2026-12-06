import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Button, Card, ErrorNotice, StatusPill } from './ui';
import { COLORS } from '../theme';
import type { CalendarEvent } from '../types';
import { formatDisplayDate, formatTime, readableStatus } from '../utils/format';

export function CalendarEventCard({ event }: { event: CalendarEvent }) {
  const [linkError, setLinkError] = useState<string | null>(null);
  const startDate = formatDisplayDate(event.startDate);
  const endDate = formatDisplayDate(event.endDate);
  const dateRange = startDate === endDate ? startDate : `${startDate} – ${endDate}`;
  const timeRange = event.isAllDay
    ? 'All day'
    : `${formatTime(event.startDate)} – ${formatTime(event.endDate)}`;

  const openMeetingLink = async () => {
    if (!event.meetingLink || !/^https?:\/\/\S+$/i.test(event.meetingLink)) {
      setLinkError('This event has an invalid meeting link. Contact your company administrator.');
      return;
    }

    try {
      await Linking.openURL(event.meetingLink);
      setLinkError(null);
    } catch {
      setLinkError('The meeting link could not be opened. Please try again.');
    }
  };

  return (
    <Card>
      <View style={styles.header}>
        <Text style={styles.title}>{event.title}</Text>
        <StatusPill label={readableStatus(event.type)} />
      </View>
      <Text style={styles.date}>{dateRange}</Text>
      <Text style={styles.time}>{timeRange}</Text>
      {event.location ? <Text style={styles.location}>Location: {event.location}</Text> : null}
      {event.description ? <Text style={styles.description}>{event.description}</Text> : null}
      {event.meetingLink ? (
        <Button
          label={event.linkLabel || 'Join event'}
          onPress={() => void openMeetingLink()}
          secondary
          style={styles.joinButton}
        />
      ) : null}
      {linkError ? <ErrorNotice message={linkError} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    color: COLORS.ink,
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
  date: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 10,
  },
  time: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 3,
  },
  location: {
    color: COLORS.body,
    fontSize: 12,
    marginTop: 8,
  },
  description: {
    color: COLORS.body,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  joinButton: {
    marginTop: 12,
  },
});
