export { BACKOFF_BASE_MS, BACKOFF_MAX_MS, backoffDelayMs } from './backoff';
export { classifyFailure, isGlobalFailure, type FailureClass, type OutboxFailure } from './failure';
export {
  OUTBOX_STATUSES,
  compareEntries,
  createEntry,
  type NewOutboxEntry,
  type OutboxEntry,
  type OutboxStatus,
} from './outbox-entry';
export { FAILED_RETENTION_MS, expiredFailedIds, isBlocked, nextDueAt, selectNext } from './queue';
export {
  MAX_UNKNOWN_ATTEMPTS,
  transition,
  type OutboxEvent,
  type OutboxEventType,
  type Transition,
  type TransitionContext,
} from './transitions';
