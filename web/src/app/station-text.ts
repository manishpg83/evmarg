import { useI18n } from 'vue-i18n';
import type { StationDetail, StationSummary } from './api/client.ts';
import { useFormat } from './format.ts';

/** Wording that the list, the map and the station page share. */
export function useStationText() {
  const { t } = useI18n();
  const { date, number } = useFormat();
  return {
    /** "N1", or "Network not known" (AC-52) */
    network: (network: { name: string } | null): string =>
      network?.name ?? t('app.station.networkNotKnown'),
    /** "up to 50 kW", or "power not known". For the list and markers */
    highestPower: (kw: number | null): string =>
      kw === null ? t('app.station.powerNotKnown') : t('app.station.powerUpTo', { kw: number(kw) }),
    /** "50 kW", or "Not known" (AC-21). For one connector */
    power: (kw: number | null): string =>
      kw === null ? t('app.station.notKnown') : t('app.station.power', { kw: number(kw) }),
    /** "NH-48, towards Vadodara only" (AC-106) */
    road({ name, direction, towards }: NonNullable<StationSummary['road']>): string {
      if (direction === 'towards' && towards) {
        return t('app.station.roadTowards', { road: name, place: towards });
      }
      return t(direction === 'both' ? 'app.station.roadBoth' : 'app.station.roadUnknown', {
        road: name,
      });
    },
    /** The warning of BR-15, or null for a station that suits cars. Also for a value we do not know */
    vehicleWarning(fit: StationSummary['vehicleFit']): string | null {
      if (fit === 'light_only') return t('app.station.lightVehiclesOnly');
      return fit === 'car' ? null : t('app.station.mayNotSuitCars');
    },
    /** "Checked in person on 13 December 2026" (AC-24, AC-79, AC-111) */
    confirmation({ kind, on }: StationDetail['confirmation']): string {
      if (on === null) return t('app.station.dateNotKnown');
      const values = { date: date(on) };
      if (kind === 'in_person') return t('app.station.checkedInPerson', values);
      if (kind === 'operator') return t('app.station.confirmedByOperator', values);
      return t('app.station.updatedBySource', values);
    },
  };
}
