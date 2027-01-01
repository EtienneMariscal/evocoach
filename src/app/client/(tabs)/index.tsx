import { PendingCheckinCard } from '@/features/checkins';
import { TodayScreen } from '@/features/today';
import { WeightSummaryCard } from '@/features/tracking';
import { WeekSummaryCard } from '@/features/week';

// `today` no importa de `week` (que ya importa de `today`: sería un ciclo), así que la ruta une las tarjetas de otras features (ADR 0105).
export default function TodayRoute() {
  return (
    <TodayScreen
      checkin={<PendingCheckinCard />}
      summary={
        <>
          <WeekSummaryCard />
          <WeightSummaryCard />
        </>
      }
    />
  );
}
