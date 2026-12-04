import { useState } from 'react';

import { Box, Text } from '@/ui/primitives';

import type { PlanDay } from '../domain/plan-structure';
import { DayActions, OptionsToggle, type PanelMode } from './StructureActions';
import { EditDayForm } from './StructureForms';

type Props = {
  planId: string;
  day: PlanDay;
  /** El nombre que se enseña: el del día o «Día N». */
  title: string;
  /** Los ids de todos los días del plan, por orden (lo que se manda a reordenar). */
  dayIds: readonly string[];
  /** El plan admite cambios (no está archivado): sin esto no hay «Opciones». */
  editable: boolean;
};

/**
 * La cabecera de un día, igual en una dieta y en una rutina: su nombre y, si el plan se puede editar, el botón «Opciones» que abre
 * subir, bajar, duplicar, editar el nombre y borrar el día (T4.11, ADR 0038) o el formulario del nombre. Subir, bajar, duplicar
 * y borrar valen para cualquier plan: la RPC y la RLS son las mismas, y el día se lleva lo que tenga dentro (comidas o ejercicios).
 */
export function DayHeader({ planId, day, title, dayIds, editable }: Props) {
  const [panel, setPanel] = useState<PanelMode>('closed');
  return (
    <>
      <Box row align="center" gap={2}>
        <Box flex={1}>
          <Text variant="heading" accessibilityRole="header">
            {title}
          </Text>
        </Box>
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
      {editable && panel === 'actions' ? (
        <DayActions
          planId={planId}
          day={day}
          title={title}
          dayIds={dayIds}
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
          day={day}
          title={title}
          onDone={() => {
            setPanel('closed');
          }}
        />
      ) : null}
    </>
  );
}
