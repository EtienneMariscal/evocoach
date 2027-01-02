import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import errors from '@/core/i18n/locales/es/errors.json';
// Se cargan aquí las zonas enteras: la primera prueba que las abre las transformaría con la caché de Jest fría y pasaría de los 5 s.
import '@/features/checkins';
import '@/features/plans';
import '@/features/workouts';
import { accessRepository } from '@/features/access/data/access-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { checkinAssignmentRepository } from '@/features/checkins/data/assignment-repository';
import { checkinRecordsRepository } from '@/features/checkins/data/checkin-records-repository';
import { checkinsRepository } from '@/features/checkins/data/checkins-repository';
import { clientCheckinRepository } from '@/features/checkins/data/client-checkin-repository';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { dashboardRepository } from '@/features/dashboard/data/dashboard-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { invitationsRepository } from '@/features/invitations/data/invitations-repository';
import { exercisesRepository } from '@/features/library/data/exercises-repository';
import { foodsRepository } from '@/features/library/data/foods-repository';
import { linksRepository } from '@/features/links/data/links-repository';
import { notificationPreferencesRepository } from '@/features/notifications/data/notification-preferences-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { photosRepository } from '@/features/photos/data/photos-repository';
import { plansRepository } from '@/features/plans/data/plans-repository';
import { structureRepository } from '@/features/plans/data/structure-repository';
import { consentsRepository } from '@/features/privacy/data/consents-repository';
import { remindersRepository } from '@/features/reminders/data/reminders-repository';
import { mealCompletionsRepository } from '@/features/today/data/meal-completions-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

/**
 * La revisión «pantalla a pantalla» de T10.3 (ADR 0095), para que no se deshaga: TODAS las pantallas que leen algo pasan aquí por los
 * mismos cinco pasos (carga, fallo, «Reintentar», datos y refresco que falla), y toda ruta de `src/app` tiene que estar o en la tabla o
 * en la lista de las que no leen nada (con su motivo). Lo que solo se lee con un plan montado (las comidas hechas, «continuar» un
 * entreno) o al guardar una foto lo prueban `today-meal-completions`, `workout-session` y `photos`.
 */

jest.mock('@/features/access/data/access-repository', () => ({
  accessRepository: { list: jest.fn(), log: () => Promise.resolve() },
}));
jest.mock('@/features/checkins/data/assignment-repository', () => ({
  checkinAssignmentRepository: { read: jest.fn() },
}));
jest.mock('@/features/checkins/data/checkin-records-repository', () => ({
  checkinRecordsRepository: { inbox: jest.fn(), forClient: jest.fn(), read: jest.fn() },
}));
jest.mock('@/features/checkins/data/checkins-repository', () => ({
  checkinsRepository: { list: jest.fn(), read: jest.fn() },
}));
jest.mock('@/features/checkins/data/client-checkin-repository', () => ({
  clientCheckinRepository: { pending: jest.fn() },
}));
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/dashboard/data/dashboard-repository', () => ({
  dashboardRepository: { read: jest.fn(), readThreshold: jest.fn() },
}));
jest.mock('@/features/invitations/data/invitations-repository', () => ({
  invitationsRepository: { list: jest.fn() },
}));
jest.mock('@/features/library/data/exercises-repository', () => ({
  exercisesRepository: { search: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/library/data/foods-repository', () => ({
  foodsRepository: { search: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn() },
}));
jest.mock('@/features/notifications/data/notification-preferences-repository', () => ({
  notificationPreferencesRepository: { read: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: { readState: jest.fn() },
}));
jest.mock('@/features/photos/data/photos-repository', () => ({
  photosRepository: { list: jest.fn(), signedUrl: jest.fn() },
}));
jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn() },
}));
jest.mock('@/features/plans/data/structure-repository', () => ({
  structureRepository: { read: jest.fn() },
}));
jest.mock('@/features/privacy/data/consents-repository', () => ({
  consentsRepository: { current: jest.fn() },
}));
jest.mock('@/features/reminders/data/reminders-repository', () => ({
  remindersRepository: { list: jest.fn(), checkinWeekday: () => Promise.resolve(null) },
}));
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forDate: jest.fn(), forPeriod: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: {
    weightHistory: jest.fn(),
    measurementHistory: jest.fn(),
    recentMeasurements: jest.fn(),
  },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: {
    read: jest.fn(),
    openFor: jest.fn(),
    recentCompleted: jest.fn(),
    completedDays: jest.fn(),
    history: jest.fn(),
  },
}));

type Role = 'professional' | 'client';
type Read = jest.Mock<Promise<unknown>, unknown[]>;

/** Todas las lecturas, por su nombre, con lo que responden cuando nadie dice otra cosa: «no hay nada». */
const READS = {
  access: [accessRepository.list, []],
  assignment: [checkinAssignmentRepository.read, null],
  inbox: [checkinRecordsRepository.inbox, []],
  clientCheckins: [checkinRecordsRepository.forClient, []],
  checkin: [checkinRecordsRepository.read, null],
  templates: [checkinsRepository.list, []],
  template: [checkinsRepository.read, null],
  pendingCheckin: [clientCheckinRepository.pending, null],
  clients: [clientsRepository.list, []],
  client: [
    clientsRepository.get,
    {
      linkId: 'link-1',
      clientId: 'cli-1',
      fullName: 'Ana Pérez',
      startedAt: '2026-12-01T10:00:00Z',
    },
  ],
  dashboard: [dashboardRepository.read, []],
  threshold: [dashboardRepository.readThreshold, 3],
  invitations: [invitationsRepository.list, []],
  exercises: [exercisesRepository.search, []],
  exercise: [exercisesRepository.get, null],
  foods: [foodsRepository.search, []],
  food: [foodsRepository.get, null],
  professional: [linksRepository.myProfessional, null],
  preferences: [notificationPreferencesRepository.read, []],
  photos: [photosRepository.list, []],
  plans: [plansRepository.list, []],
  plan: [structureRepository.read, null],
  consents: [consentsRepository.current, []],
  reminders: [remindersRepository.list, []],
  mealMarks: [mealCompletionsRepository.forPeriod, []],
  mealsDone: [mealCompletionsRepository.forDate, []],
  diet: [todayRepository.activeDiet, null],
  weight: [bodyMeasurementsRepository.weightHistory, []],
  measurements: [bodyMeasurementsRepository.measurementHistory, []],
  recentMeasurements: [bodyMeasurementsRepository.recentMeasurements, []],
  routine: [routineRepository.activeRoutine, null],
  session: [workoutSessionsRepository.read, null],
  openSession: [workoutSessionsRepository.openFor, null],
  recent: [workoutSessionsRepository.recentCompleted, []],
  trainedDays: [workoutSessionsRepository.completedDays, []],
  history: [workoutSessionsRepository.history, []],
} as const;
type ReadName = keyof typeof READS;

const mockOf = (name: ReadName): Read => READS[name][0] as unknown as Read;

type ScreenCase = {
  readonly name: string;
  readonly role: Role;
  /** El fichero de la ruta, desde `src/app`: con él se comprueba que no falta ninguna. */
  readonly route: string;
  readonly path: string;
  /** Lo que se pulsa para llegar, si no basta con la ruta (una pestaña de dentro de la pantalla). */
  readonly press?: string;
  /** Lo mismo, si es una de las secciones de la ficha del cliente (un `tab`, no un botón). */
  readonly tab?: string;
  readonly read: ReadName;
  readonly loading: string;
  /** Lo que se ve con los datos por defecto: el estado vacío o el «ya no está». */
  readonly loaded: string | RegExp;
  /** El botón, si no se llama «Reintentar» (pantallas con dos lecturas, para distinguirlos). */
  readonly retry?: string;
  /** Un refresco que falla sustituye lo que se veía por el fallo, en vez de dejarlo y avisar. Con su motivo en la fila. */
  readonly refreshReplaces?: boolean;
};

const CASES: readonly ScreenCase[] = [
  {
    name: 'Panel',
    role: 'professional',
    route: 'professional/(tabs)/index.tsx',
    path: '/professional',
    read: 'dashboard',
    loading: 'Cargando tu panel…',
    loaded: 'Aquí verás cómo va cada cliente en cuanto tengas el primero.',
  },
  {
    name: 'Clientes',
    role: 'professional',
    route: 'professional/(tabs)/clients.tsx',
    path: '/professional/clients',
    read: 'clients',
    loading: 'Cargando tus clientes…',
    loaded: /Todavía no tienes clientes/,
  },
  {
    name: 'Biblioteca › Alimentos',
    role: 'professional',
    route: 'professional/(tabs)/library.tsx',
    path: '/professional/library',
    read: 'foods',
    loading: 'Cargando alimentos…',
    loaded: 'Todavía no hay alimentos en tu biblioteca.',
  },
  {
    name: 'Biblioteca › Ejercicios',
    role: 'professional',
    route: 'professional/(tabs)/library.tsx',
    path: '/professional/library',
    press: 'Ejercicios',
    read: 'exercises',
    loading: 'Cargando ejercicios…',
    loaded: 'Todavía no hay ejercicios en tu biblioteca.',
  },
  {
    name: 'Biblioteca › Plantillas',
    role: 'professional',
    route: 'professional/(tabs)/library.tsx',
    path: '/professional/library',
    press: 'Plantillas',
    read: 'plans',
    loading: 'Cargando los planes…',
    loaded: /Todavía no tienes plantillas/,
  },
  {
    name: 'Biblioteca › Cuestionarios',
    role: 'professional',
    route: 'professional/(tabs)/library.tsx',
    path: '/professional/library',
    press: 'Cuestionarios',
    read: 'templates',
    loading: 'Cargando los cuestionarios…',
    loaded: 'Aún no tienes ningún cuestionario. Crea el primero.',
  },
  {
    name: 'Ajustes del profesional › Inactividad',
    role: 'professional',
    route: 'professional/(tabs)/settings.tsx',
    path: '/professional/settings',
    read: 'threshold',
    loading: 'Cargando este ajuste…',
    loaded: /./,
  },
  {
    name: 'Ajustes del profesional › Avisos',
    role: 'professional',
    route: 'professional/(tabs)/settings.tsx',
    path: '/professional/settings',
    read: 'preferences',
    loading: 'Cargando tus preferencias…',
    loaded: /./,
  },
  {
    name: 'Ficha del cliente',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    read: 'client',
    loading: 'Cargando al cliente…',
    loaded: 'Ana Pérez',
  },
  {
    name: 'Ficha del cliente › Resumen, su plan',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    read: 'plans',
    loading: 'Cargando los planes…',
    loaded: 'Ana Pérez',
  },
  {
    name: 'Ficha del cliente › Resumen, su semana',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    read: 'mealMarks',
    loading: 'Cargando su semana…',
    loaded: 'Ana Pérez',
  },
  {
    name: 'Ficha del cliente › Resumen, su peso',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    read: 'weight',
    loading: 'Cargando el peso…',
    loaded: 'Ana Pérez',
  },
  {
    name: 'Ficha del cliente › Resumen, sus medidas',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    read: 'recentMeasurements',
    loading: 'Cargando las medidas…',
    loaded: 'Ana Pérez',
  },
  {
    name: 'Ficha del cliente › Resumen, su último check-in',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    read: 'clientCheckins',
    loading: 'Cargando su último check-in…',
    loaded: 'Ana Pérez',
    retry: 'Reintentar los check-ins recibidos',
  },
  {
    name: 'Ficha del cliente › Check-ins, los recibidos',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    tab: 'Check-ins',
    read: 'clientCheckins',
    loading: 'Cargando los check-ins…',
    loaded: 'Ana Pérez aún no ha enviado ningún check-in.',
    retry: 'Reintentar los check-ins recibidos',
  },
  {
    name: 'Ficha del cliente › Check-ins, la asignación',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    tab: 'Check-ins',
    read: 'assignment',
    loading: 'Cargando el check-in…',
    loaded: /Ana Pérez aún no tiene un cuestionario de check-in/,
  },
  {
    name: 'Ficha del cliente › Progreso, el peso',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    tab: 'Progreso',
    read: 'weight',
    loading: 'Cargando el peso…',
    loaded: 'Aún no ha registrado su peso.',
  },
  {
    name: 'Ficha del cliente › Progreso, las medidas',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    tab: 'Progreso',
    read: 'measurements',
    loading: 'Cargando las medidas…',
    loaded: 'Aún no ha registrado esta medida.',
  },
  {
    name: 'Ficha del cliente › Progreso, los entrenos',
    role: 'professional',
    route: 'professional/client/[id].tsx',
    path: '/professional/client/cli-1',
    tab: 'Progreso',
    read: 'history',
    loading: 'Cargando los entrenos…',
    loaded: 'Aún no ha terminado ningún entreno.',
  },
  {
    name: 'Fotos del cliente',
    role: 'professional',
    route: 'professional/client/[id]/photos.tsx',
    path: '/professional/client/cli-1/photos',
    read: 'photos',
    loading: 'Cargando las fotos…',
    loaded: 'No hay fotos que puedas ver',
  },
  {
    name: 'Foto del cliente',
    role: 'professional',
    route: 'professional/client/[id]/photos/[photoId].tsx',
    path: '/professional/client/cli-1/photos/f-1',
    read: 'photos',
    loading: 'Cargando las fotos…',
    loaded: 'Esa foto ya no está o ya no puedes verla.',
  },
  {
    name: 'Asignar un cuestionario',
    role: 'professional',
    route: 'professional/client/[id]/checkin.tsx',
    path: '/professional/client/cli-1/checkin',
    read: 'templates',
    loading: 'Cargando los cuestionarios…',
    loaded: /Aún no tienes ningún cuestionario que asignar/,
  },
  {
    name: 'Bandeja de check-ins',
    role: 'professional',
    route: 'professional/checkins.tsx',
    path: '/professional/checkins',
    read: 'inbox',
    loading: 'Cargando los check-ins…',
    loaded: 'No tienes ningún check-in por revisar.',
  },
  {
    name: 'Revisar un check-in',
    role: 'professional',
    route: 'professional/checkin/[id].tsx',
    path: '/professional/checkin/c-1',
    read: 'checkin',
    loading: 'Cargando el check-in…',
    loaded: /Este check-in ya no está disponible/,
  },
  {
    name: 'Cuestionario',
    role: 'professional',
    route: 'professional/checkin-template/[id].tsx',
    path: '/professional/checkin-template/t-1',
    read: 'template',
    loading: 'Cargando el cuestionario…',
    loaded: 'Este cuestionario ya no está',
  },
  {
    name: 'Pregunta de un cuestionario',
    role: 'professional',
    route: 'professional/checkin-template/[id]/question.tsx',
    path: '/professional/checkin-template/t-1/question?questionId=q-1',
    read: 'template',
    loading: 'Cargando la pregunta…',
    loaded: 'Este cuestionario ya no está',
  },
  {
    name: 'Editar un alimento',
    role: 'professional',
    route: 'professional/food/[id].tsx',
    path: '/professional/food/f-1',
    read: 'food',
    loading: 'Cargando el alimento…',
    loaded: 'Este alimento no existe o no es tuyo.',
  },
  {
    name: 'Editar un ejercicio',
    role: 'professional',
    route: 'professional/exercise/[id].tsx',
    path: '/professional/exercise/e-1',
    read: 'exercise',
    loading: 'Cargando el ejercicio…',
    loaded: /No se encuentra este ejercicio/,
  },
  {
    name: 'Invitaciones',
    role: 'professional',
    route: 'professional/invitations.tsx',
    path: '/professional/invitations',
    read: 'invitations',
    loading: 'Cargando invitaciones…',
    loaded: 'Todavía no has creado ninguna invitación.',
  },
  {
    name: 'Plan',
    role: 'professional',
    route: 'professional/plan/[id].tsx',
    path: '/professional/plan/p-1',
    read: 'plan',
    loading: 'Cargando el plan…',
    loaded: 'Este plan no existe o no es tuyo.',
  },
  {
    name: 'Añadir un alimento al plan',
    role: 'professional',
    route: 'professional/plan/[id]/add-food.tsx',
    path: '/professional/plan/p-1/add-food?mealId=m-1',
    read: 'foods',
    loading: 'Cargando alimentos…',
    loaded: 'Todavía no hay alimentos en tu biblioteca.',
  },
  {
    name: 'Añadir un ejercicio al plan',
    role: 'professional',
    route: 'professional/plan/[id]/add-exercise.tsx',
    path: '/professional/plan/p-1/add-exercise?dayId=d-1',
    read: 'exercises',
    loading: 'Cargando ejercicios…',
    loaded: 'Todavía no hay ejercicios en tu biblioteca.',
  },
  {
    name: 'Asignar una plantilla',
    role: 'professional',
    route: 'professional/plan/[id]/assign.tsx',
    path: '/professional/plan/p-1/assign',
    read: 'clients',
    loading: 'Cargando tus clientes…',
    loaded: /Todavía no tienes clientes a quienes asignar el plan/,
  },
  {
    name: 'Privacidad del profesional',
    role: 'professional',
    route: 'professional/privacy.tsx',
    path: '/professional/privacy',
    read: 'consents',
    loading: 'Cargando lo que has aceptado…',
    loaded: /./,
  },
  {
    name: 'Hoy › Tu profesional',
    role: 'client',
    route: 'client/(tabs)/index.tsx',
    path: '/client',
    read: 'professional',
    loading: 'Buscando a tu profesional…',
    loaded: 'Aún no tienes profesional',
  },
  {
    name: 'Hoy › La dieta',
    role: 'client',
    route: 'client/(tabs)/index.tsx',
    path: '/client',
    read: 'diet',
    loading: 'Cargando tu dieta…',
    loaded: 'Todavía no tienes dieta',
  },
  {
    name: 'Hoy › El entreno',
    role: 'client',
    route: 'client/(tabs)/index.tsx',
    path: '/client',
    read: 'routine',
    loading: 'Cargando tu entreno…',
    loaded: 'Todavía no tienes dieta',
  },
  {
    name: 'Plan (la semana)',
    role: 'client',
    route: 'client/(tabs)/plan.tsx',
    path: '/client/plan',
    read: 'trainedDays',
    loading: 'Cargando tu semana…',
    loaded: 'Todavía no tienes plan',
  },
  {
    name: 'Progreso › Peso',
    role: 'client',
    route: 'client/(tabs)/progress.tsx',
    path: '/client/progress',
    read: 'weight',
    loading: 'Cargando tu peso…',
    loaded: 'Aún no has registrado tu peso',
  },
  {
    name: 'Progreso › Medidas',
    role: 'client',
    route: 'client/(tabs)/progress.tsx',
    path: '/client/progress',
    press: 'Medidas',
    read: 'measurements',
    loading: 'Cargando tus medidas…',
    loaded: 'Aún no has registrado esta medida',
  },
  {
    name: 'Progreso › Entrenos',
    role: 'client',
    route: 'client/(tabs)/progress.tsx',
    path: '/client/progress',
    press: 'Entrenos',
    read: 'history',
    loading: 'Cargando tus entrenos…',
    loaded: 'Aún no has terminado ningún entreno',
  },
  {
    name: 'Progreso › Fotos',
    role: 'client',
    route: 'client/(tabs)/progress.tsx',
    path: '/client/progress',
    press: 'Fotos',
    read: 'photos',
    loading: 'Cargando tus fotos…',
    loaded: 'Aún no tienes fotos',
  },
  {
    name: 'Check-in › El pendiente',
    role: 'client',
    route: 'client/(tabs)/check-in.tsx',
    path: '/client/check-in',
    read: 'pendingCheckin',
    loading: 'Cargando tu check-in…',
    loaded: 'No tienes ningún check-in pendiente.',
  },
  {
    name: 'Check-in › El historial',
    role: 'client',
    route: 'client/(tabs)/check-in.tsx',
    path: '/client/check-in',
    read: 'clientCheckins',
    loading: 'Cargando tus check-ins…',
    loaded: 'Todavía no has enviado ningún check-in.',
    retry: 'Reintentar el historial',
  },
  {
    name: 'Ajustes del cliente › Avisos',
    role: 'client',
    route: 'client/(tabs)/settings.tsx',
    path: '/client/settings',
    read: 'preferences',
    loading: 'Cargando tus preferencias…',
    loaded: /./,
  },
  {
    name: 'Quién ha visto mis datos',
    role: 'client',
    route: 'client/access-log.tsx',
    path: '/client/access-log',
    read: 'access',
    loading: 'Cargando los accesos…',
    loaded: 'Todavía no hay ningún acceso anotado.',
  },
  {
    name: 'Responder un check-in',
    role: 'client',
    route: 'client/checkin/[id].tsx',
    path: '/client/checkin/c-1',
    read: 'pendingCheckin',
    loading: 'Cargando el check-in…',
    loaded: 'Este check-in ya no está pendiente.',
    // Sin él no hay nada que conservar: si no se puede releer, la pantalla dice el fallo en vez de «ya no está pendiente».
    refreshReplaces: true,
  },
  {
    name: 'Check-in enviado',
    role: 'client',
    route: 'client/checkin/sent/[id].tsx',
    path: '/client/checkin/sent/c-1',
    read: 'checkin',
    loading: 'Cargando tu check-in…',
    loaded: 'Este check-in ya no está disponible.',
  },
  {
    name: 'Una foto',
    role: 'client',
    route: 'client/photos/[id].tsx',
    path: '/client/photos/f-1',
    read: 'photos',
    loading: 'Cargando tus fotos…',
    loaded: /Esa foto ya no está/,
  },
  {
    name: 'Comparar dos fotos',
    role: 'client',
    route: 'client/photos/compare.tsx',
    path: '/client/photos/compare?photoId=f-1',
    read: 'photos',
    loading: 'Cargando tus fotos…',
    loaded: /Esa foto ya no está/,
  },
  {
    name: 'Privacidad del cliente',
    role: 'client',
    route: 'client/privacy.tsx',
    path: '/client/privacy',
    read: 'consents',
    loading: 'Cargando lo que has aceptado…',
    loaded: /./,
  },
  {
    name: 'Recordatorios',
    role: 'client',
    route: 'client/reminders/index.tsx',
    path: '/client/reminders',
    read: 'reminders',
    loading: 'Cargando tus recordatorios…',
    loaded: 'Aún no tienes recordatorios.',
  },
  {
    name: 'Editar un recordatorio',
    role: 'client',
    route: 'client/reminders/[id].tsx',
    path: '/client/reminders/r-1',
    read: 'reminders',
    loading: 'Cargando tus recordatorios…',
    loaded: 'Este recordatorio ya no existe.',
  },
  {
    name: 'El día de entreno',
    role: 'client',
    route: 'client/workout/[dayId].tsx',
    path: '/client/workout/d-1',
    read: 'routine',
    loading: 'Cargando tu entreno…',
    loaded: /Este día ya no está en tu rutina/,
  },
  {
    name: 'Un ejercicio de la rutina',
    role: 'client',
    route: 'client/workout/exercise/[id].tsx',
    path: '/client/workout/exercise/e-1',
    read: 'routine',
    loading: 'Cargando tu entreno…',
    loaded: /Este ejercicio ya no está en tu rutina/,
  },
  {
    name: 'El entreno en curso',
    role: 'client',
    route: 'client/workout/session/[logId].tsx',
    path: '/client/workout/session/s-1',
    read: 'session',
    loading: 'Cargando tu entreno…',
    loaded: /No encontramos este entreno/,
  },
];

/** Las rutas que no leen nada del servidor al abrirse, o cuya lectura tiene su propia prueba, con el motivo. */
const WITHOUT_READS: Readonly<Record<string, string>> = {
  '(auth)/forgot-password.tsx': 'formulario',
  '(auth)/login.tsx': 'formulario',
  '(auth)/register.tsx': 'formulario',
  '(auth)/reset-password.tsx': 'formulario',
  '(auth)/verify-code.tsx': 'formulario',
  '(leaving)/account-deletion.tsx': 'enseña lo que ya leyó el ancla; `account-deletion.test.tsx`',
  '(onboarding)/client-profile.tsx': 'formulario con el borrador en memoria',
  '(onboarding)/consents.tsx': 'formulario con el borrador en memoria',
  '(onboarding)/invite-code.tsx': 'comprueba el código al pulsar',
  '(onboarding)/professional-profile.tsx': 'formulario con el borrador en memoria',
  '(onboarding)/role.tsx': 'elige con el borrador en memoria',
  '+not-found.tsx': 'estática',
  'client/delete-account.tsx': 'formulario',
  'client/invitation-code.tsx': 'comprueba el código al pulsar',
  'client/measurements/new.tsx': 'formulario; el permiso no bloquea (HealthConsentGate)',
  'client/pending-sync.tsx': 'lee la cola del dispositivo; `pending-sync.test.tsx`',
  'client/photos/new.tsx': 'cámara; el permiso se lee al guardar (`photos.test.tsx`)',
  'client/reminders/new.tsx': 'formulario',
  'client/report.tsx': 'formulario',
  'client/weight/new.tsx': 'formulario; el permiso no bloquea (HealthConsentGate)',
  'dev/gallery.tsx': 'solo desarrollo',
  'dev/monitoring.tsx': 'solo desarrollo',
  'index.tsx': 'el ancla; `navigation.test.tsx`',
  'invite/[code].tsx': 'guarda el código y vuelve al ancla',
  'professional/checkin-template/new.tsx': 'formulario',
  'professional/client/[id]/report.tsx': 'formulario',
  'professional/delete-account.tsx': 'formulario',
  'professional/exercise/new.tsx': 'formulario',
  'professional/food/new.tsx': 'formulario',
  'professional/plan/new.tsx': 'formulario',
  'renewal/delete-account.tsx': 'formulario',
  'renewal/index.tsx': 'enseña lo que ya leyó el ancla; `renew-consents.test.tsx`',
};

const refresh = async (client: QueryClient): Promise<void> => {
  await act(async () => {
    await client.refetchQueries({ type: 'active' });
  });
};

async function open({ role, path, press, tab }: ScreenCase): Promise<QueryClient> {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  const app = await renderApp(`/${role}`);
  await waitFor(() => {
    expect(app.getPathname()).toBe(`/${role}`);
  });
  if (path !== `/${role}`) {
    await testRouter.push(path);
  }
  if (press !== undefined) {
    await fireEvent.press(await screen.findByRole('button', { name: press }));
  }
  if (tab !== undefined) {
    await fireEvent.press(await screen.findByRole('tab', { name: tab }));
  }
  return app.queryClient;
}

beforeEach(() => {
  mockNativeSettings();
  for (const name of Object.keys(READS) as ReadName[]) {
    mockOf(name).mockReset().mockResolvedValue(READS[name][1]);
  }
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Cada pantalla que lee algo: carga, fallo, «Reintentar» y refresco (T10.3)', () => {
  it.each(CASES)('$role · $name', async (testCase) => {
    const { role, read, loading, loaded, retry = 'Reintentar' } = testCase;
    jest
      .mocked(onboardingRepository.readState)
      .mockResolvedValue({ completed: true, role } as never);
    const mock = mockOf(read);
    let fail: (error: AppError) => void = () => undefined;
    mock.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );

    // 1. Mientras lee, lo dice; y no enseña ya un «no hay nada» que aún no sabe.
    const client = await open(testCase);
    expect((await screen.findAllByText(loading)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: retry })).toBeNull();

    // 2. Si falla, dice por qué (el texto del código) y deja reintentar.
    await act(async () => {
      fail(new AppError('network'));
    });
    expect((await screen.findAllByText(errors.network)).length).toBeGreaterThan(0);
    expect(screen.queryByText(loading)).toBeNull();
    expect(useToastStore.getState().toast).toBeNull();

    // 3. «Reintentar» vuelve a leer y enseña lo que llega.
    mock.mockReset().mockResolvedValue(READS[read][1]);
    const button = screen.getAllByRole('button', { name: retry }).at(-1);
    expect(button).toBeDefined();
    if (button !== undefined) {
      await fireEvent.press(button);
    }
    await waitFor(() => {
      expect(mock).toHaveBeenCalled();
      expect(screen.queryByText(errors.network)).toBeNull();
    });
    expect((await screen.findAllByText(loaded)).length).toBeGreaterThan(0);

    // 4. Un refresco que falla deja lo que había y avisa, con «Reintentar».
    mock.mockReset().mockRejectedValue(new AppError('server'));
    await refresh(client);
    expect(await screen.findByText(errors.server)).toBeOnTheScreen();
    if (testCase.refreshReplaces === true) {
      expect(useToastStore.getState().toast).toBeNull();
    } else {
      expect(screen.getAllByText(loaded).length).toBeGreaterThan(0);
      expect(useToastStore.getState().toast).not.toBeNull();
    }

    // 5. Su «Reintentar» (el del aviso, o el de la pantalla) vuelve a leer.
    mock.mockReset().mockResolvedValue(READS[read][1]);
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => {
      expect(mock).toHaveBeenCalled();
    });
  });
});

describe('Ninguna ruta se queda sin revisar', () => {
  const routes = readdirSync(join(__dirname, '..', 'app'), { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.tsx') && !file.endsWith('_layout.tsx'));

  it('toda ruta de `src/app` está en la tabla o dice por qué no lee nada', () => {
    const covered = new Set([...CASES.map(({ route }) => route), ...Object.keys(WITHOUT_READS)]);
    expect(routes.filter((route) => !covered.has(route))).toEqual([]);
  });

  it('y ninguna de las que se citan ha dejado de existir', () => {
    const cited = [...CASES.map(({ route }) => route), ...Object.keys(WITHOUT_READS)];
    expect(cited.filter((route) => !routes.includes(route))).toEqual([]);
  });
});
