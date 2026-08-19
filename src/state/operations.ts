import type { Operation } from "../models/types";

let operations = new Map<string, Operation>();
let operationSequence = 0;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function getOperations(): Operation[] {
  return Array.from(operations.values(), (operation) => ({ ...operation }));
}

export function getOperation(operationId: string): Operation | undefined {
  const operation = operations.get(operationId);
  return operation ? { ...operation } : undefined;
}

export function addOperation(operation: Operation): void {
  operations.set(operation.operationId, { ...operation });
}

export function replaceOperation(operation: Operation): void {
  addOperation(operation);
}

export function nextOperationId(): string {
  return `op-${++operationSequence}`;
}

export function trackOperationTimer(operationId: string, timer: ReturnType<typeof setTimeout>): void {
  timers.set(operationId, timer);
}

export function untrackOperationTimer(operationId: string): void {
  timers.delete(operationId);
}

export function resetOperations(): void {
  for (const timer of timers.values()) {
    clearTimeout(timer);
  }
  timers.clear();
  operations = new Map();
  operationSequence = 0;
}
