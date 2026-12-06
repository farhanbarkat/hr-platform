import { apiRequest } from './api';
import type { CalendarEvent } from '../types';

type CalendarResponse = {
  events: CalendarEvent[];
};

export const getUpcomingCalendarEvents = async (days = 30): Promise<CalendarEvent[]> => {
  const start = new Date();
  const end = new Date(start);
  end.setDate(end.getDate() + days);

  const params = `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
  const response = await apiRequest<CalendarResponse>(`/calendar?${params}`);

  if (!Array.isArray(response.events)) {
    throw new Error('The calendar response did not contain an event list.');
  }

  return response.events;
};
