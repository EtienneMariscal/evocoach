// Las pantallas que se revisan (T10.1). `__tests__/a11y-audit.test.ts` comprueba que está cada ruta de `src/app`: una pantalla nueva no se queda fuera.

export type Step =
  /** Toca el control con ese `testID` o, si no lo hay, con ese nombre. */
  { tap: string } | { type: string; into: string };

export type Visit = {
  /** La ruta de `src/app`, tal cual. */
  route: string;
  /** Cómo se abre: la ruta con sus parámetros puestos. Sin él, `route` ya vale. */
  open?: string;
  /** Lo que hay que hacer después de abrirla para llegar a lo que se revisa. */
  steps?: Step[];
  /** Distingue dos visitas a la misma ruta. */
  as?: string;
  /** Una lista larga de filas iguales: basta con mirar estos tramos. */
  parts?: number;
  /** Controles con una explicación a la vista que va en su pista: TalkBack la lee, pero el volcado de Android no la trae. */
  hinted?: string[];
};

export type Zone = { name: string; email: string | null; visits: Visit[] };

const PLAN = '31000000-0000-4000-8000-000000000001';
const ROUTINE = '32000000-0000-4000-8000-000000000001';
const TEMPLATE = '34000000-0000-4000-8000-000000000001';
const MEAL = '51000000-0000-4000-8000-000000000001';
const ROUTINE_DAY = '42000000-0000-4000-8000-000000000001';
const FOOD = 'a1000000-0000-4000-8000-000000000001';
const EXERCISE = 'a2000000-0000-4000-8000-000000000001';
const ROUTINE_EXERCISE = '61000000-0000-4000-8000-000000000001';
const QUESTIONNAIRE = 'a8000000-0000-4000-8000-000000000001';
const SENT_CHECKIN = 'aa000000-0000-4000-8000-000000000001';
const PENDING_CHECKIN = 'e3000000-0000-4000-8000-000000000001';
const PHOTO = 'c0000000-0000-4000-8000-000000000001';
const SESSION = 'b3000000-0000-4000-8000-000000000001';
const REMINDER = 'd1000000-0000-4000-8000-000000000001';
const CLIENT = '41414141-4141-4141-8141-414141414141';

const OPTIONS = 'Opciones de .*';

export const JOBS: Record<string, Zone[]> = {
  professional: [
    {
      name: 'professional',
      email: 'pro-e@evocoach.test',
      visits: [
        { route: 'professional/(tabs)/index', open: 'professional' },
        { route: 'professional/(tabs)/clients', open: 'professional/clients' },
        { route: 'professional/(tabs)/library', open: 'professional/library' },
        {
          route: 'professional/(tabs)/library',
          open: 'professional/library',
          as: 'exercises',
          steps: [{ tap: 'library-section-exercises' }],
          parts: 6,
        },
        {
          route: 'professional/(tabs)/library',
          open: 'professional/library',
          as: 'templates',
          steps: [{ tap: 'library-section-templates' }],
        },
        {
          route: 'professional/(tabs)/library',
          open: 'professional/library',
          as: 'questionnaires',
          steps: [{ tap: 'library-section-checkins' }],
        },
        { route: 'professional/(tabs)/settings', open: 'professional/settings' },
        { route: 'professional/invitations' },
        { route: 'professional/checkins' },
        { route: 'professional/checkin/[id]', open: `professional/checkin/${SENT_CHECKIN}` },
        { route: 'professional/checkin-template/new' },
        {
          route: 'professional/checkin-template/[id]',
          open: `professional/checkin-template/${QUESTIONNAIRE}`,
          steps: [{ tap: OPTIONS }],
        },
        {
          route: 'professional/checkin-template/[id]/question',
          open: `professional/checkin-template/${QUESTIONNAIRE}/question`,
        },
        { route: 'professional/client/[id]', open: `professional/client/${CLIENT}` },
        {
          route: 'professional/client/[id]',
          open: `professional/client/${CLIENT}`,
          as: 'plans',
          steps: [{ tap: 'client-tab-plans' }],
        },
        {
          route: 'professional/client/[id]',
          open: `professional/client/${CLIENT}`,
          as: 'tracking',
          steps: [{ tap: 'client-tab-tracking' }],
        },
        {
          route: 'professional/client/[id]',
          open: `professional/client/${CLIENT}`,
          as: 'checkins',
          steps: [{ tap: 'client-tab-checkins' }],
        },
        {
          route: 'professional/client/[id]/checkin',
          open: `professional/client/${CLIENT}/checkin`,
        },
        { route: 'professional/client/[id]/photos', open: `professional/client/${CLIENT}/photos` },
        {
          route: 'professional/client/[id]/photos/[photoId]',
          open: `professional/client/${CLIENT}/photos/${PHOTO}`,
        },
        { route: 'professional/client/[id]/report', open: `professional/client/${CLIENT}/report` },
        { route: 'professional/plan/new', open: `professional/plan/new?clientId=${CLIENT}` },
        { route: 'professional/plan/[id]', open: `professional/plan/${PLAN}` },
        {
          route: 'professional/plan/[id]',
          open: `professional/plan/${PLAN}`,
          as: 'options',
          steps: [{ tap: OPTIONS }],
        },
        {
          route: 'professional/plan/[id]',
          open: `professional/plan/${ROUTINE}`,
          as: 'routine',
          steps: [{ tap: OPTIONS }],
        },
        {
          route: 'professional/plan/[id]/add-food',
          open: `professional/plan/${PLAN}/add-food?meal=${MEAL}`,
        },
        {
          route: 'professional/plan/[id]/add-exercise',
          open: `professional/plan/${ROUTINE}/add-exercise?day=${ROUTINE_DAY}`,
          parts: 6,
        },
        { route: 'professional/plan/[id]/assign', open: `professional/plan/${TEMPLATE}/assign` },
        { route: 'professional/food/new' },
        { route: 'professional/food/[id]', open: `professional/food/${FOOD}` },
        { route: 'professional/exercise/new' },
        { route: 'professional/exercise/[id]', open: `professional/exercise/${EXERCISE}` },
        { route: 'professional/privacy' },
        { route: 'professional/delete-account' },
        { route: '+not-found', open: 'professional/no-existe' },
      ],
    },
  ],
  client: [
    {
      name: 'client',
      email: 'cli-e@evocoach.test',
      visits: [
        { route: 'client/(tabs)/index', open: 'client' },
        { route: 'client/(tabs)/plan', open: 'client/plan' },
        { route: 'client/(tabs)/progress', open: 'client/progress', parts: 10 },
        {
          route: 'client/(tabs)/progress',
          open: 'client/progress',
          as: 'measurements',
          steps: [{ tap: 'progress-section-measurements' }],
        },
        {
          route: 'client/(tabs)/progress',
          open: 'client/progress',
          as: 'photos',
          steps: [{ tap: 'progress-section-photos' }],
        },
        {
          route: 'client/(tabs)/progress',
          open: 'client/progress',
          as: 'workouts',
          steps: [{ tap: 'progress-section-workouts' }],
        },
        { route: 'client/(tabs)/check-in', open: 'client/check-in' },
        { route: 'client/(tabs)/settings', open: 'client/settings' },
        { route: 'client/access-log' },
        { route: 'client/checkin/[id]', open: `client/checkin/${PENDING_CHECKIN}` },
        { route: 'client/checkin/sent/[id]', open: `client/checkin/sent/${SENT_CHECKIN}` },
        { route: 'client/delete-account' },
        { route: 'client/invitation-code' },
        { route: 'client/measurements/new' },
        { route: 'client/weight/new' },
        { route: 'client/pending-sync' },
        { route: 'client/report' },
        { route: 'client/photos/new' },
        { route: 'client/photos/[id]', open: `client/photos/${PHOTO}` },
        { route: 'client/photos/compare', open: `client/photos/compare?photoId=${PHOTO}` },
        { route: 'client/privacy' },
        { route: 'client/reminders/index', open: 'client/reminders' },
        { route: 'client/reminders/new' },
        { route: 'client/reminders/[id]', open: `client/reminders/${REMINDER}` },
        { route: 'client/workout/[dayId]', open: `client/workout/${ROUTINE_DAY}` },
        { route: 'client/workout/session/[logId]', open: `client/workout/session/${SESSION}` },
        {
          route: 'client/workout/exercise/[id]',
          open: `client/workout/exercise/${ROUTINE_EXERCISE}`,
        },
      ],
    },
  ],
  account: [
    {
      name: 'signed-out',
      email: null,
      visits: [
        { route: '(auth)/login', open: 'login' },
        { route: '(auth)/register', open: 'register' },
        { route: '(auth)/forgot-password', open: 'forgot-password' },
        { route: '(auth)/verify-code', open: 'verify-code?email=cli-a@evocoach.test' },
        { route: '(auth)/reset-password', open: 'reset-password?email=cli-a@evocoach.test' },
      ],
    },
    {
      name: 'onboarding',
      email: 'cli-sin-rol@evocoach.test',
      visits: [
        { route: '(onboarding)/role', open: 'role', hinted: ['Soy profesional', 'Soy cliente'] },
        {
          route: '(onboarding)/professional-profile',
          open: 'role',
          steps: [{ tap: 'Soy profesional' }],
        },
        { route: '(onboarding)/invite-code', open: 'role', steps: [{ tap: 'Soy cliente' }] },
        {
          route: '(onboarding)/client-profile',
          open: 'role',
          steps: [
            { tap: 'Soy cliente' },
            { type: 'JKMN6789', into: 'onboarding-invite-code' },
            { tap: 'Comprobar código' },
            { tap: 'Sí, continuar' },
          ],
        },
        {
          route: '(onboarding)/consents',
          open: 'role',
          steps: [
            { tap: 'Soy profesional' },
            { type: 'Marta Ruiz', into: 'onboarding-full-name' },
            { tap: 'Entrenamiento' },
            { tap: 'Continuar' },
          ],
        },
      ],
    },
    {
      name: 'leaving',
      email: 'pro-c@evocoach.test',
      visits: [{ route: '(leaving)/account-deletion', open: '' }],
    },
    {
      name: 'renewal',
      email: 'cli-d@evocoach.test',
      visits: [{ route: 'renewal/index', open: '' }, { route: 'renewal/delete-account' }],
    },
  ],
};

/** Rutas sin pantalla propia (redirigen o esperan) o que no van en la app publicada. */
export const NOT_VISITED = ['index', 'invite/[code]', 'dev/gallery', 'dev/monitoring'];
