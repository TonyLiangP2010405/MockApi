import type { MockEvent, NewEvent } from "../models/types";
import { appendEvent } from "../state/events";

const listeners = new Set<(event: MockEvent) => void>();
let eventSequence = 0;

export function publishEvent(input: NewEvent): MockEvent {
  const event: MockEvent = {
    ...input,
    id: `event-${Date.now()}-${eventSequence++}`,
    timestamp: Date.now(),
  };
  appendEvent(event);
  for (const listener of listeners) {
    listener({ ...event });
  }
  return { ...event };
}

export function onMockEvent(listener: (event: MockEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
