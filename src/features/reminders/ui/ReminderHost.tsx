import { useReminderSchedule } from '../hooks/use-reminder-schedule';

/** Mantiene al día los recordatorios de este móvil mientras hay un cliente con sesión. No pinta nada. */
export function ReminderHost() {
  useReminderSchedule();
  return null;
}
