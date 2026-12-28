import { useState } from 'react';

import { Box, Column, Text } from '@/ui/primitives';

import type { PlanDay } from '../domain/plan-structure';
import type { PlanKind } from '../domain/plan';
import { DaySchedule } from './DaySchedule';
import { DayActions, OptionsToggle, type PanelMode } from './StructureActions';
import { EditDayForm } from './StructureForms';

type Props = {
  planId: string;
  kind: PlanKind;
  day: PlanDay;
  /** El nombre que se enseña: el del día o «Día N». */
  title: string;
  /** Todos los días del plan, por orden. */
  days: readonly PlanDay[];
  /** El plan admite cambios (no está archivado): sin esto no hay «Opciones». */
  editable: boolean;
};

/**
 * La cabecera de un día, igual en una dieta y en una rutina: su nombre, los días de la semana en que toca (ADR 0089) y, si el plan se puede editar, el botón «Opciones» que abre
 * subir, bajar, duplicar, editar y borrar el día (T4.11, ADR 0038) o el formulario de edición. Subir, bajar, duplicar
 * y borrar valen para cualquier plan: la RPC y la RLS son las mismas, y el día se lleva lo que tenga dentro (comidas o ejercicios).
 */
export function DayHeader({ planId, kind, day, title, days, editable }: Props) {
  const [panel, setPanel] = useState<PanelMode>('closed');
  return (
    <>
      <Box row wrap align="center" gap={2}>
        <Column min="text">
          <Text variant="heading" accessibilityRole="header">
            {title}
          </Text>
        </Column>
        {editable ? (
          <OptionsToggle
            testID={`day-options-${day.id}`}
            name={title}
            open={panel !== 'closed'}
            onToggle={() => {
              setPanel(panel === 'closed' ? 'actions' : 'closed');
            }}
          />
        ) : null}
      </Box>
      <DaySchedule day={day} days={days} />
      {editable && panel === 'actions' ? (
        <DayActions
          planId={planId}
          day={day}
          title={title}
          dayIds={days.map(({ id }) => id)}
          onEdit={() => {
            setPanel('edit');
          }}
          onDone={() => {
            setPanel('closed');
          }}
        />
      ) : null}
      {editable && panel === 'edit' ? (
        <EditDayForm
          planId={planId}
          kind={kind}
          day={day}
          days={days}
          title={title}
          onDone={() => {
            setPanel('closed');
          }}
        />
      ) : null}
    </>
  );
}
