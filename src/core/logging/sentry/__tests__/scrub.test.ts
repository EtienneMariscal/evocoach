import type { Breadcrumb, ErrorEvent } from '@sentry/react-native';

import { scrubBreadcrumb, scrubEvent, scrubUrl } from '../scrub';

const PERSONAL = 'María López maria@ejemplo.com 72,5 kg';

describe('scrubUrl', () => {
  it('quita la query y el fragmento', () => {
    expect(scrubUrl('https://abc.supabase.co/rest/v1/profiles?email=eq.maria@ejemplo.com#x')).toBe(
      'https://abc.supabase.co/rest/v1/profiles',
    );
  });

  it('deja los nombres de endpoint y cambia por :id todo lo demás', () => {
    expect(scrubUrl('https://abc.supabase.co/rest/v1/rpc/complete_onboarding')).toBe(
      'https://abc.supabase.co/rest/v1/rpc/complete_onboarding',
    );
    expect(
      scrubUrl(
        'https://abc.supabase.co/storage/v1/object/sign/progress-photos/0b6f8c5e-1d2a-4c3b-9e7f-123456789abc/foto.jpg',
      ),
    ).toBe('https://abc.supabase.co/storage/v1/object/sign/progress-photos/:id/:id');
    expect(scrubUrl('https://abc.supabase.co/functions/v1/photo-access/maria@ejemplo.com')).toBe(
      'https://abc.supabase.co/functions/v1/photo-access/:id',
    );
  });

  it('también limpia una ruta sin host (la de una pantalla)', () => {
    expect(scrubUrl('/professional/clients/0b6f8c5e-1d2a?name=María')).toBe(
      '/professional/clients/:id',
    );
  });

  it.each([undefined, null, 42, {}])('con %p devuelve un marcador', (value) => {
    expect(scrubUrl(value)).toBe('[redacted-url]');
  });
});

describe('scrubBreadcrumb', () => {
  it.each(['ui.click', 'navigation', 'console', 'device.event', 'sentry.event', 'touch'])(
    'descarta las migas de la categoría %s',
    (category) => {
      expect(
        scrubBreadcrumb({ category, message: PERSONAL, data: { label: PERSONAL } }),
      ).toBeNull();
    },
  );

  it('descarta una miga sin categoría', () => {
    expect(scrubBreadcrumb({ message: PERSONAL })).toBeNull();
  });

  it('conserva las del logger: el evento y los campos permitidos', () => {
    expect(
      scrubBreadcrumb({
        category: 'app',
        level: 'warning',
        message: 'boot.fonts_failed',
        data: { name: 'Error', email: 'maria@ejemplo.com', note: PERSONAL },
        timestamp: 1700000000,
      }),
    ).toEqual({
      category: 'app',
      level: 'warning',
      message: 'boot.fonts_failed',
      data: { name: 'Error' },
      timestamp: 1700000000,
    });
  });

  it('quita el mensaje de una miga de la app si no es un evento', () => {
    const crumb = scrubBreadcrumb({ category: 'app', message: PERSONAL });

    expect(crumb).not.toHaveProperty('message');
  });

  it('del ciclo de vida conserva el estado', () => {
    expect(
      scrubBreadcrumb({
        category: 'app.lifecycle',
        data: { state: 'background', extra: PERSONAL },
      }),
    ).toEqual({ category: 'app.lifecycle', data: { state: 'background' } });
  });

  it('de la red conserva el método, el estado y la ruta limpia; nada más', () => {
    const crumb = scrubBreadcrumb({
      category: 'fetch',
      type: 'http',
      message: PERSONAL,
      data: {
        method: 'POST',
        status_code: 401,
        url: 'https://abc.supabase.co/auth/v1/token?grant_type=password&email=maria@ejemplo.com',
        request_body: PERSONAL,
        reason: PERSONAL,
      },
    });

    expect(crumb).toEqual({
      category: 'fetch',
      type: 'http',
      data: { method: 'POST', status_code: 401, url: 'https://abc.supabase.co/auth/v1/token' },
    });
    expect(JSON.stringify(crumb)).not.toMatch(/María|@ejemplo|72/u);
  });

  it('de la red sin datos usa un marcador de URL', () => {
    expect(scrubBreadcrumb({ category: 'xhr' })).toEqual({
      category: 'xhr',
      type: 'http',
      data: { url: '[redacted-url]' },
    });
  });
});

function leakyEvent(): ErrorEvent {
  return {
    type: undefined,
    event_id: 'abc',
    level: 'error',
    release: 'es.evocoach.dev@0.1.0+1',
    environment: 'development',
    server_name: 'Móvil de María',
    transaction: '/reset-password?email=maria@ejemplo.com',
    user: { id: 'u1', email: 'maria@ejemplo.com', ip_address: '1.2.3.4' },
    request: {
      url: 'https://abc.supabase.co/rest/v1/profiles?email=eq.maria@ejemplo.com',
      query_string: 'email=maria@ejemplo.com',
      headers: { Authorization: 'Bearer secreto', 'User-Agent': 'Dalvik' },
      cookies: { sesion: 'secreto' },
    },
    extra: { peso: '72,5', nota: PERSONAL },
    tags: {
      hermes: 'true',
      'event.origin': 'javascript',
      nota: PERSONAL,
      log_event: 'ui.error_boundary',
    },
    contexts: {
      device: { name: 'Móvil de María', model: 'Pixel 8', family: 'Pixel' },
      os: { name: 'Android', version: '15' },
      peso_actual: { valor: 72.5 },
      log: { code: 'server', kind: 'server', email: 'maria@ejemplo.com', note: PERSONAL },
      user_notes: { texto: PERSONAL },
    },
    breadcrumbs: [
      { category: 'ui.click', message: `Botón «${PERSONAL}»` },
      { category: 'navigation', data: { to: '/reset-password?email=maria@ejemplo.com' } },
      { category: 'app', message: 'boot.fonts_failed', data: { name: 'Error' } },
    ],
    message: PERSONAL,
    logentry: { message: '%s pesa %s', params: ['María', '72,5'] },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: `No se puede leer ${PERSONAL}`,
          stacktrace: {
            frames: [{ filename: 'app:///index.android.bundle', function: 'render', lineno: 10 }],
          },
          mechanism: { type: 'generic', handled: false },
        },
        { type: `Error de ${PERSONAL}`, value: 'server' },
      ],
    },
  };
}

describe('scrubEvent', () => {
  it('no deja salir NINGÚN dato personal del evento', () => {
    const serialized = JSON.stringify(scrubEvent(leakyEvent()));

    expect(serialized).not.toMatch(/María/u);
    expect(serialized).not.toMatch(/ejemplo\.com/u);
    expect(serialized).not.toMatch(/72/u);
    expect(serialized).not.toMatch(/secreto|Bearer/u);
    expect(serialized).not.toMatch(/reset-password/u);
    expect(serialized).not.toMatch(/1\.2\.3\.4/u);
  });

  it('quita el usuario, la petición, extra, el nombre del servidor y la transacción', () => {
    const event = scrubEvent(leakyEvent());

    expect(event).not.toHaveProperty('user');
    expect(event).not.toHaveProperty('request');
    expect(event).not.toHaveProperty('extra');
    expect(event).not.toHaveProperty('server_name');
    expect(event).not.toHaveProperty('transaction');
    expect(event).not.toHaveProperty('logentry');
  });

  it('oculta el mensaje de la excepción y el del evento, pero deja la traza', () => {
    const event = scrubEvent(leakyEvent());
    const [first, second] = event.exception?.values ?? [];

    expect(first?.value).toBe('[redacted]');
    expect(first?.type).toBe('TypeError');
    expect(first?.stacktrace?.frames?.[0]).toMatchObject({ function: 'render', lineno: 10 });
    expect(first?.mechanism).toEqual({ type: 'generic', handled: false });
    // Un tipo con datos se cambia por `Error`; el valor que es un código se conserva.
    expect(second).toMatchObject({ type: 'Error', value: 'server' });
    expect(event.message).toBe('[redacted]');
  });

  it('deja el código de un AppError y el nombre de un evento: son palabras fijas', () => {
    const event = scrubEvent({
      ...leakyEvent(),
      message: 'dev.monitoring_check',
      exception: { values: [{ type: 'AppError', value: 'invalid_credentials' }] },
    });

    expect(event.message).toBe('dev.monitoring_check');
    expect(event.exception?.values?.[0]).toMatchObject({
      type: 'AppError',
      value: 'invalid_credentials',
    });
  });

  it('conserva el release, el entorno y el nivel', () => {
    expect(scrubEvent(leakyEvent())).toMatchObject({
      release: 'es.evocoach.dev@0.1.0+1',
      environment: 'development',
      level: 'error',
    });
  });

  it('de las etiquetas solo deja las que son identificadores', () => {
    expect(scrubEvent(leakyEvent()).tags).toEqual({
      hermes: 'true',
      'event.origin': 'javascript',
      log_event: 'ui.error_boundary',
    });
  });

  it('deja las que dicen qué actualización corría (ADR 0088): sin ellas un fallo suyo parecería de la build', () => {
    const tags = {
      'expo.updates.update_id': '0194f3a2-7c1e-7b3a-9d42-5e8f0a1b2c3d',
      'expo.updates.channel': 'preview',
      'expo.updates.runtime_version': '0.1.0-93f63eaadbf1',
    };
    expect(scrubEvent({ ...leakyEvent(), tags }).tags).toEqual(tags);
  });

  it('de los contextos deja los conocidos, sin el nombre del dispositivo, y filtra el del logger', () => {
    expect(scrubEvent(leakyEvent()).contexts).toEqual({
      device: { model: 'Pixel 8', family: 'Pixel' },
      os: { name: 'Android', version: '15' },
      log: { code: 'server', kind: 'server' },
    });
  });

  it('de las migas de pan deja solo las permitidas, ya limpias', () => {
    expect(scrubEvent(leakyEvent()).breadcrumbs).toEqual([
      { category: 'app', message: 'boot.fonts_failed', data: { name: 'Error' } },
    ]);
  });

  it('un evento sin nada de eso no falla', () => {
    expect(() => scrubEvent({ type: undefined })).not.toThrow();
    expect(scrubEvent({ type: undefined })).toMatchObject({
      tags: {},
      contexts: {},
      breadcrumbs: [],
    });
  });
});

describe('tipos', () => {
  it('una miga de Sentry es asignable a lo que filtra scrubBreadcrumb', () => {
    const crumb: Breadcrumb = { category: 'app', message: 'a.b' };

    expect(scrubBreadcrumb(crumb)).not.toBeNull();
  });
});
