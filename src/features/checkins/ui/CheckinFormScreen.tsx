import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { routeParam } from '@/core/utils/route-param';
import { useSessionUser } from '@/features/auth';
import { QueryStatus, useToast } from '@/features/feedback';
import { Box, Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  emptyFields,
  fieldsFromDraft,
  isAnswerErrorCode,
  toAnswers,
  type AnswerFields,
} from '../domain/answers';
import type { PendingCheckin } from '../domain/pending-checkin';
import { readCheckinDraft, saveCheckinDraft } from '../hooks/checkin-draft';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';
import { usePendingCheckin } from '../hooks/use-pending-checkin';
import { useSubmitCheckin } from '../hooks/use-submit-checkin';
import { checkinResolver, type CheckinFormValues } from './checkin-resolver';
import { QuestionField } from './QuestionField';

/** Dónde se vuelve tras enviar si la pantalla se abrió sin historial (por un enlace). */
const CHECKIN_TAB = '/client/check-in';

type FormProps = { checkin: PendingCheckin };

/**
 * El formulario: un campo por pregunta (`QuestionField`), validado con el esquema de las preguntas del check-in. Lo respondido se
 * guarda como borrador en cada cambio (`saveCheckinDraft`) y se recupera al volver a abrir. Al enviar (en la cola del dispositivo:
 * no espera al servidor) vuelve a la pestaña; si falla, el aviso lleva el texto de su código y «Reintentar», y el formulario
 * conserva lo escrito.
 */
function CheckinForm({ checkin }: FormProps) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useSessionUser()?.id;
  const { showError } = useToast();
  const { submit, isPending } = useSubmitCheckin();
  const mounted = useRef(true);
  const { questions } = checkin;

  // Se lee UNA vez, al abrir: lo que se escribe después ya vive en el formulario.
  const [initial] = useState<AnswerFields>(() =>
    userId === undefined
      ? emptyFields(questions)
      : fieldsFromDraft(questions, readCheckinDraft(queryClient, userId, checkin.id)),
  );
  const resolver = useMemo(() => checkinResolver(questions), [questions]);
  const { control, handleSubmit, formState } = useForm<CheckinFormValues>({
    resolver,
    defaultValues: { answers: initial },
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // El borrador se guarda en cada cambio: es la caché en memoria (el volcado a disco ya espera un segundo entre escrituras). La
  // primera vez guarda lo mismo que se acaba de leer.
  const answers = useWatch({ control, name: 'answers' });
  useEffect(() => {
    if (userId !== undefined) {
      saveCheckinDraft(queryClient, userId, checkin.id, fieldsFromDraft(questions, answers));
    }
  }, [answers, queryClient, userId, checkin.id, questions]);

  // `submit` lanza el fallo (y no un callback de `mutate`): el aviso sale aunque la pantalla se haya cerrado mientras guardaba.
  const send = async (values: CheckinFormValues) => {
    try {
      await submit({ checkin, answers: toAnswers(questions, values.answers) });
      if (mounted.current) {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace(CHECKIN_TAB);
        }
      }
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void submitForm();
        },
      });
    }
  };
  const submitForm = () => handleSubmit(send)();
  const hasErrors = Object.keys(formState.errors.answers ?? {}).length > 0;

  return (
    <>
      <Text variant="heading" accessibilityRole="header">
        {t('checkins:client.form.heading', { date: formatLocalDay(checkin.dueOn) })}
      </Text>
      {questions.map((question) => (
        <Card key={question.id}>
          <Controller
            control={control}
            name={`answers.${question.id}`}
            render={({ field, fieldState }) => {
              const code = fieldState.error?.message;
              return (
                <QuestionField
                  question={question}
                  value={field.value}
                  onChange={field.onChange}
                  error={isAnswerErrorCode(code) ? code : undefined}
                />
              );
            }}
          />
        </Card>
      ))}
      {hasErrors ? (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t('checkins:client.form.review')}
        </Text>
      ) : null}
      <Button
        testID="checkin-send"
        label={t('checkins:client.form.send')}
        onPress={() => void submitForm()}
        loading={isPending}
        fullWidth
      />
    </>
  );
}

/**
 * Responder el check-in pendiente (T7.9, ADR 0066): el de la ruta `/client/checkin/<id>`. Sin datos, la carga o el fallo con «Reintentar»
 * (sin red y sin nada guardado: «sin red», y se reanuda solo). Si el check-in de la ruta ya no es el pendiente (se envió, o el
 * profesional ya no lo tiene), lo dice y vuelve a la pestaña, pero solo cuando lo ha leído DESPUÉS de abrirse: quien llega desde el aviso
 * de un check-in recién creado (T8.11) trae en la caché el estado de antes de que existiera. El formulario se queda con el check-in con
 * el que se abrió aunque la consulta pase a «ninguno» al enviar: la pantalla no debe cambiar mientras se cierra.
 */
export function CheckinFormScreen() {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const checkinId = routeParam(useLocalSearchParams<{ id: string }>().id);
  const pending = usePendingCheckin();
  const current = pending.data?.id === checkinId ? pending.data : null;
  const [kept, setKept] = useState<PendingCheckin | null>(null);
  if (current !== null && current !== kept) {
    setKept(current);
  }
  const checkin = current ?? kept;
  // Lo que hubiera en la caché al abrir no dice nada de ESTE check-in: mientras no se lea, la pantalla está como sin datos.
  const answered = pending.isFetchedAfterMount && pending.isSuccess;
  const query =
    checkin !== null || answered ? pending : ({ ...pending, data: undefined } as typeof pending);
  useRefreshFailureToast(query);

  let body;
  if (checkin !== null) {
    body = <CheckinForm checkin={checkin} />;
  } else if (query.data === undefined) {
    body = (
      <QueryStatus
        query={query}
        loadingMessage={t('checkins:client.form.loading')}
        retryLabel={t('checkins:client.form.retry')}
      />
    );
  } else {
    body = (
      <Box gap={3}>
        <Text testID="checkin-gone">{t('checkins:client.form.gone')}</Text>
        <Button
          testID="checkin-back"
          variant="secondary"
          label={t('checkins:client.form.back')}
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace(CHECKIN_TAB);
            }
          }}
        />
      </Box>
    );
  }

  return (
    <>
      <StackHeader title={t('checkins:client.form.title')} />
      <Screen>{body}</Screen>
    </>
  );
}
