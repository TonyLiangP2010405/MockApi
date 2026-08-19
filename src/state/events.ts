import type { EventType, MockEvent } from "../models/types";

export interface PaginatedEvents {
  data: MockEvent[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

let events: MockEvent[] = [];

export function appendEvent(event: MockEvent): void {
  events.push({ ...event });
}

export function getEvents(): MockEvent[] {
  return events.map((event) => ({ ...event }));
}

export function getEvent(id: string): MockEvent | undefined {
  const event = events.find((candidate) => candidate.id === id);
  return event ? { ...event } : undefined;
}

export function filterEvents(filters: { type?: EventType; deviceId?: string }): MockEvent[] {
  return events
    .filter((event) => !filters.type || event.type === filters.type)
    .filter((event) => !filters.deviceId || event.deviceId === filters.deviceId)
    .map((event) => ({ ...event }));
}

export function queryEvents(filters: { page: number; limit: number; type?: EventType; deviceId?: string }): PaginatedEvents {
  const filtered = filterEvents(filters).reverse();
  const start = (filters.page - 1) * filters.limit;
  const pageItems = filtered.slice(start, start + filters.limit);
  return {
    data: pageItems,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total: filtered.length,
      pages: filtered.length === 0 ? 0 : Math.ceil(filtered.length / filters.limit),
    },
  };
}

export function clearEvents(): number {
  const deleted = events.length;
  events = [];
  return deleted;
}
