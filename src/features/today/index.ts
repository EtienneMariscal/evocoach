export { TodayScreen } from './ui/TodayScreen';
export { useMealMarks } from './hooks/use-meal-completions';
export {
  useClientDiet,
  useClientMealMarks,
  useRefreshClientDayOnFocus,
} from './hooks/use-client-day';
export { useLocalToday } from './hooks/use-local-today';
export { prefetchTodayPlan, seedMealCompletions } from './hooks/seed-snapshot';
export { useRefreshTodayOnFocus, useTodayPlan } from './hooks/use-today-plan';
export type { MealMark } from './domain/meal-completions';
export type { TodayPlan } from './domain/today-plan';
