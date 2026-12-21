// Une course enregistrée par erreur en « marche » sur la montre : on la reconnaît à son allure (et à sa cadence
// quand l'app l'envoie) et on la range en course, en gardant ce qui avait été enregistré (`recordedAs`).
// Seuils choisis par Mijote : la marche la plus rapide tient rarement 7 km/h sur plus d'un kilomètre, alors qu'un
// footing lent ou une marche-course y est déjà ; une cadence de 140 pas par minute ou plus, c'est de la course.
// Module pur (src/lib/health/ingest-v2.ts à la réception, la migration 0019 pour les séances déjà reçues).

export const RUN_FROM_WALK = { kmh: 7, minKm: 1, minMinutes: 8, cadence: 140, cadenceKmh: 6 } as const;

/** L'activité à ranger : `running` pour une marche qui était une course, sinon l'activité reçue. */
export function recordedActivity(activity: string, minutes: number, distanceM: number | null | undefined, cadenceAvg?: number | null): { activity: string; recordedAs?: string } {
  if (activity !== "walking" || !distanceM || minutes < RUN_FROM_WALK.minMinutes || distanceM < RUN_FROM_WALK.minKm * 1000) return { activity };
  const kmh = distanceM / 1000 / (minutes / 60);
  const run = kmh >= RUN_FROM_WALK.kmh || (cadenceAvg != null && cadenceAvg >= RUN_FROM_WALK.cadence && kmh >= RUN_FROM_WALK.cadenceKmh);
  return run ? { activity: "running", recordedAs: "walking" } : { activity };
}
