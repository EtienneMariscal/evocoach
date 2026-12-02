/**
 * Textos de la landing (español de España, tuteo cercano).
 *
 * Reglas (ver web/README.md): solo se promete lo que contempla el MVP del plan (Android primero; sin chat, cobros, PDF ni
 * wearables), nada de afirmaciones de salud ni de resultados, «UE» y no una ciudad, y la beta es gratuita. Todo lo que aún
 * no existe se redacta en futuro («incluirá», «será»).
 */
import type { IconName } from '../lib/icons';

export const HERO = {
  eyebrow: 'En desarrollo · Beta gratuita en Android',
  title: 'Dieta, rutina y seguimiento de tus clientes, en un solo sitio.',
  lede: 'evocoach es la app para nutricionistas y entrenadores personales. Tú montas los planes, tus clientes los siguen desde el móvil y tú ves cómo avanzan, sin hojas de cálculo sueltas.',
  statusTitle: 'Estamos construyendo la primera versión',
  status:
    'La beta será gratuita y empezará en Android. Todavía no hay lista de espera: cuando abramos plazas, lo publicaremos en esta web.',
} as const;

export const AUDIENCES_INTRO = {
  eyebrow: 'Una app, dos perfiles',
  title: 'Cada uno ve lo que necesita',
  lede: 'El profesional y su cliente usan la misma app, con una pantalla pensada para cada uno: más datos para ti, más sencillez para tu cliente.',
} as const;

export interface Audience {
  id: 'profesional' | 'cliente';
  label: string;
  title: string;
  points: readonly string[];
}

export const AUDIENCES: readonly Audience[] = [
  {
    id: 'profesional',
    label: 'Para profesionales',
    title: 'Si eres nutricionista o entrenador',
    points: [
      'Monta dietas y rutinas desde tu biblioteca y tus plantillas.',
      'Asigna el plan a cada cliente y actualízalo cuando haga falta.',
      'Mira quién necesita atención hoy y quién va según lo previsto.',
    ],
  },
  {
    id: 'cliente',
    label: 'Para clientes',
    title: 'Si eres cliente de un profesional',
    points: [
      'Abre la app y ve qué te toca hoy: comidas y entreno.',
      'Registra tus series y tus comidas en pocos toques, incluso sin cobertura.',
      'Envía tu check-in semanal y mira cómo evoluciona tu progreso.',
    ],
  },
];

export interface Feature {
  icon: IconName;
  title: string;
  text: string;
}

export const FEATURES_INTRO = {
  eyebrow: 'Funciones',
  title: 'Lo que incluirá la primera versión',
  lede: 'Todo lo de aquí está en construcción. Empezamos por lo esencial y por Android.',
} as const;

export const FEATURES: readonly Feature[] = [
  {
    icon: 'utensils',
    title: 'Planes de dieta',
    text: 'Comidas, cantidades y macros del día, con los totales a la vista mientras montas el plan.',
  },
  {
    icon: 'dumbbell',
    title: 'Planes de rutina',
    text: 'Días, ejercicios, series y repeticiones. Reordena arrastrando y guarda plantillas para reutilizarlas.',
  },
  {
    icon: 'chart-line',
    title: 'Seguimiento de cada cliente',
    text: 'Peso, medidas, entrenos y fotos de progreso en gráficas sencillas, con comparador entre dos fechas.',
  },
  {
    icon: 'clipboard-check',
    title: 'Check-ins semanales',
    text: 'Tus clientes responden un cuestionario que configuras tú, y tú les das tu feedback.',
  },
  {
    icon: 'bell',
    title: 'Avisos de atención',
    text: 'Te avisamos cuando un cliente lleva días sin registrar o tiene un check-in vencido.',
  },
  {
    icon: 'wifi-off',
    title: 'También sin conexión',
    text: 'Tu cliente consulta su plan y registra comidas y entrenos sin cobertura; todo se sincroniza al volver.',
  },
];

export interface Step {
  title: string;
  text: string;
}

export const STEPS_INTRO = {
  eyebrow: 'Cómo funciona',
  title: 'De la invitación al seguimiento, en tres pasos',
} as const;

export const STEPS: readonly Step[] = [
  {
    title: 'Invitas a tu cliente',
    text: 'Generas un código de un solo uso y se lo envías. Tu cliente lo introduce al crear su cuenta.',
  },
  {
    title: 'Le asignas su plan',
    text: 'Montas la dieta y la rutina, o partes de una plantilla, y las publicas. Tu cliente recibe un aviso.',
  },
  {
    title: 'El seguimiento, en la misma app',
    text: 'Tu cliente registra su día y envía su check-in cada semana. Tú ves cómo va y decides a quién atender primero.',
  },
];

export interface PrivacyPoint {
  icon: IconName;
  title: string;
  text: string;
}

export const PRIVACY_INTRO = {
  eyebrow: 'Privacidad',
  title: 'Datos de salud, tratados con cuidado',
  lede: 'Peso, medidas y fotos son datos sensibles. Por eso la privacidad forma parte del diseño desde el principio.',
  note: 'Esta página es informativa. La política de privacidad y las condiciones definitivas se publicarán antes de abrir la beta.',
} as const;

export const PRIVACY_POINTS: readonly PrivacyPoint[] = [
  {
    icon: 'server',
    title: 'Servidores en la UE',
    text: 'Los datos de la app se guardan en servidores de la Unión Europea.',
  },
  {
    icon: 'lock',
    title: 'Cada profesional ve solo a sus clientes',
    text: 'El acceso se controla en el propio servidor, no solo en la app: un profesional nunca ve a los clientes de otro.',
  },
  {
    icon: 'shield-check',
    title: 'Tú decides qué compartes',
    text: 'Pedimos un consentimiento aparte para los datos de salud y para las fotos, y podrás retirarlo, exportar tus datos o borrar tu cuenta desde la app.',
  },
  {
    icon: 'users',
    title: 'Sin publicidad ni rastreadores',
    text: 'La app no lleva anuncios. Esta web no usa cookies ni scripts de terceros.',
  },
];

export interface Faq {
  question: string;
  answer: string;
}

export const FAQ_INTRO = {
  eyebrow: 'Preguntas frecuentes',
  title: 'Lo que suelen preguntar',
} as const;

export const FAQS: readonly Faq[] = [
  {
    question: '¿Cuánto cuesta?',
    answer:
      'La beta será gratuita. Todavía no hay planes de pago; si los hubiera más adelante, se anunciarían antes de cobrar nada.',
  },
  {
    question: '¿Cómo me apunto a la beta?',
    answer:
      'Todavía no hay lista de espera ni plazas abiertas. Cuando las abramos, lo publicaremos en esta web.',
  },
  {
    question: '¿Hay app para iPhone?',
    answer:
      'Empezamos por Android. La versión para iPhone llegará más tarde y todavía no tiene fecha.',
  },
  {
    question: '¿Puedo usar evocoach sin un profesional?',
    answer:
      'No. evocoach conecta a un profesional con sus clientes: el cliente entra con el código de invitación de su profesional. No está pensada para llevar tu plan por tu cuenta.',
  },
  {
    question: '¿Habrá versión para ordenador?',
    answer:
      'Hoy evocoach es solo móvil. Un panel web para profesionales está en los planes para después de la app, sin fecha todavía.',
  },
  {
    question: '¿Dónde se guardan los datos?',
    answer:
      'En servidores de la Unión Europea. Cuando publiquemos la política de privacidad, detallaremos quién trata los datos, para qué y cómo ejercer tus derechos.',
  },
];

export const FOOTER = {
  status: 'evocoach está en desarrollo. La información de esta web es orientativa y puede cambiar.',
  privacy: 'Sin cookies ni rastreadores.',
} as const;
