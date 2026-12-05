import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  EMPTY_ASSIGN_FORM,
  assignFormSchema,
  formatStartDateInput,
  isAssignFormErrorCode,
  toAssignInput,
  type AssignFormValues,
  type PickedClient,
} from '../domain/assign-form';
import { useAssignTemplate } from '../hooks/use-plans';

/**
 * El selector de clientes que pone la ruta (`ClientPicker` de `features/clients`): `plans` no importa de `clients` porque la ficha
 * del cliente ya importa de `plans` (su pestaña «Planes») y sería un ciclo. Quien lo pone es `src/app` (ADR 0043).
 */
export type ClientPickerComponent = ComponentType<{ onSelect: (client: PickedClient) => void }>;

const firstParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? '') : (value ?? '');

type FormProps = {
  templateId: string;
  client: PickedClient;
  /** Lo escrito antes de «Cambiar» de cliente: la fecha no se pierde al elegir a otro. */
  initialStartsOn: string;
  /** Recibe la fecha tal como está escrita para devolverla como `initialStartsOn` al volver. */
  onChangeClient: (startsOn: string) => void;
};

/** Paso 2: la fecha de inicio (opcional) y «Asignar». */
function AssignForm({ templateId, client, initialStartsOn, onChangeClient }: FormProps) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const { showError } = useToast();
  const assign = useAssignTemplate(templateId);
  const mounted = useRef(true);
  const { control, handleSubmit, setValue, getValues } = useForm<AssignFormValues>({
    resolver: zodResolver(assignFormSchema),
    defaultValues: { startsOn: initialStartsOn },
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // `mutateAsync` y no los callbacks de `mutate`: estos no se ejecutan si la pantalla se desmonta antes de que acabe la RPC (atrás
  // mientras asigna), y el fallo quedaría sin aviso. Así el aviso sale aunque la persona ya se haya ido.
  const send = async (values: AssignFormValues) => {
    const input = toAssignInput(values);
    if (input === null) {
      return;
    }
    try {
      const planId = await assign.mutateAsync({
        clientId: client.clientId,
        startsOn: input.startsOn,
      });
      // Sustituye esta pantalla por el plan nuevo: al volver atrás se llega a la plantilla, no al formulario ya enviado. Si la
      // persona ya salió, no se la arrastra al plan: el borrador aparece en la lista de planes del cliente (el hook la invalida).
      if (mounted.current) {
        router.replace(`/professional/plan/${planId}`);
      }
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void submit();
        },
      });
    }
  };
  const submit = () => handleSubmit(send)();

  return (
    <Screen density="pro">
      <Box gap={1} testID="assign-client">
        <Text variant="label">{t('plans:assign.client')}</Text>
        <Text variant="heading">{client.name}</Text>
        <Box row>
          <Button
            testID="assign-change-client"
            variant="ghost"
            label={t('plans:assign.changeClient')}
            accessibilityLabel={t('plans:assign.changeClientFrom', { name: client.name })}
            disabled={assign.isPending}
            onPress={() => {
              onChangeClient(getValues('startsOn'));
            }}
          />
        </Box>
      </Box>
      <Controller
        control={control}
        name="startsOn"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Box gap={2}>
              <Input
                testID="assign-starts-on"
                label={t('plans:assign.startsOn')}
                helper={t('plans:assign.startsOnHint')}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="numeric"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={10}
                error={
                  isAssignFormErrorCode(code) ? t(`plans:assign.validation.${code}`) : undefined
                }
              />
              <Box row>
                <Button
                  testID="assign-today"
                  variant="secondary"
                  label={t('plans:assign.today')}
                  onPress={() => {
                    setValue('startsOn', formatStartDateInput(new Date()), {
                      shouldValidate: true,
                    });
                  }}
                />
              </Box>
            </Box>
          );
        }}
      />
      <Text tone="secondary">{t('plans:assign.draftHint', { name: client.name })}</Text>
      <Button
        testID="assign-save"
        label={t('plans:assign.save')}
        onPress={() => void submit()}
        loading={assign.isPending}
        fullWidth
      />
    </Screen>
  );
}

/**
 * Asignar una plantilla a un cliente (T4.16, ADR 0043), en dos pasos en la misma pantalla: elegir el cliente con el selector y,
 * si se quiere, decir desde qué día (`dd/mm/aaaa`; «Hoy» lo rellena). Copia la plantilla como BORRADOR del cliente (RPC
 * `assign_template`: los cambios posteriores en la plantilla o en el plan no se afectan) y abre el plan nuevo. La plantilla llega por
 * la ruta (`/professional/plan/<id>/assign`).
 */
export function AssignTemplateScreen({ picker: Picker }: { picker: ClientPickerComponent }) {
  const { t } = useTranslation(['plans']);
  const params = useLocalSearchParams<{ id: string }>();
  const templateId = firstParam(params.id);
  const [client, setClient] = useState<PickedClient | null>(null);
  // La fecha escrita vive aquí (no en el formulario) para sobrevivir a «Cambiar» de cliente, que desmonta el formulario.
  const [startsOn, setStartsOn] = useState(EMPTY_ASSIGN_FORM.startsOn);

  const header = <StackHeader title={t('plans:assign.title')} />;

  if (client === null) {
    return (
      <>
        {header}
        <Picker onSelect={setClient} />
      </>
    );
  }
  return (
    <>
      {header}
      <AssignForm
        templateId={templateId}
        client={client}
        initialStartsOn={startsOn}
        onChangeClient={(written) => {
          setStartsOn(written);
          setClient(null);
        }}
      />
    </>
  );
}
