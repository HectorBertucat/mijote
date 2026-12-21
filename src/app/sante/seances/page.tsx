import Link from "next/link";
import { History, type ProgramForm } from "@/components/sante/history/History";
import { ProgressCards } from "@/components/sante/history/Progress";
import { ReadinessCard } from "@/components/sante/history/Readiness";
import { AskCoach } from "@/components/sante/course/AskCoach";
import { aiEnabled } from "@/lib/ai";
import { progress } from "@/lib/training/progress";
import { KeyFigure, NB, Section } from "@/components/sante/carnet";
import { BarChart } from "@/components/ui/charts";
import { fmt, hmin } from "@/components/ui/charts/core";
import { db } from "@/lib/db/client";
import { activePerson } from "@/lib/health/active";
import { todayParis } from "@/lib/health/store";
import { isMinorWalk, weeklySummary, type HistorySport } from "@/lib/training/history";
import { loadHistory, readinessFor } from "@/lib/training/history-store";
import { usesKettlebell } from "@/lib/training/library";
import { lastFor, nextType } from "@/lib/training/program";
import { mainProgramFor, programFor } from "@/lib/training/programs";
import { listWorkouts } from "@/lib/training/store";
import { addDays } from "@/lib/week/propose";

export const dynamic = "force-dynamic";

/** Les sports regroupés pour les barres de la semaine : force, course, natation, le reste. */
const GROUPS: { key: string; label: string; color: string; sports: HistorySport[] }[] = [
  { key: "force", label: "Renforcement", color: "var(--c-viz-cat-3)", sports: ["kettlebell", "poids_du_corps", "renfo"] },
  { key: "course", label: "Course", color: "var(--c-viz-cat-1)", sports: ["course"] },
  { key: "natation", label: "Natation", color: "var(--c-viz-cat-2)", sports: ["natation"] },
  { key: "autre", label: "Marche, vélo, autre", color: "var(--c-viz-other)", sports: ["marche", "velo", "autre"] },
];

/** Santé › Séances : l'historique de toutes les séances, la semaine en barres, noter une séance après coup. */
export default async function Seances({ searchParams }: { searchParams: Promise<{ toutes?: string }> }) {
  const person = await activePerson();
  const { toutes } = await searchParams;
  const today = todayParis();
  const all = loadHistory(db, person.id);
  const items = toutes ? all : all.filter((i) => !isMinorWalk(i));
  const hidden = all.length - items.length;

  // 12 semaines, la plus ancienne d'abord.
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const weeks = new Map(weeklySummary(items).map((w) => [w.week, w]));
  const data = Array.from({ length: 12 }, (_, k) => {
    const week = addDays(monday, -7 * (11 - k));
    const w = weeks.get(week);
    const parts = Object.fromEntries(GROUPS.map((g) => [g.key, g.sports.reduce((a, s) => a + (w?.bySport[s]?.minutes ?? 0), 0)]));
    return { week, value: w ? w.minutes : 0, parts, partial: week === monday, title: `semaine du ${new Date(`${week}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`, note: w ? `${w.count} séance${w.count > 1 ? "s" : ""}` : "aucune séance" };
  });
  const last4 = data.slice(-5, -1);
  const perWeek = last4.reduce((a, d) => a + (weeks.get(d.week)?.count ?? 0), 0) / 4;
  const minutesPerWeek = last4.reduce((a, d) => a + d.value, 0) / 4;
  const thisWeek = weeks.get(monday);

  const program = programFor(db, person.id, today);
  const workouts = listWorkouts(db, person.id);
  const form: ProgramForm | null = program
    ? {
        name: program.short,
        next: nextType(program, workouts),
        sessions: Object.entries(program.sessions).map(([type, s]) => ({
          type,
          name: s.name,
          exercises: [...new Map(s.blocks.flatMap((b) => b.items.map((id) => [id, b.emom ? 1 : (b.sets ?? 1)] as const))).entries()].map(([id, sets]) => {
            const x = program.exercises[id];
            return { id, name: x?.short ?? id, unit: x?.unit === "s" ? ("s" as const) : ("reps" as const), uni: !!x?.uni, sets, last: lastFor(workouts, id)?.sets ?? null };
          }),
        })),
      }
    : null;
  const main = mainProgramFor(db, person.id);
  const kettlebell = { kg: main?.kettlebellKg ?? null, uses: !!main && Object.keys(main.exercises).some(usesKettlebell) };

  return (
    <div className="grid gap-12">
      <div className="grid gap-8 lg:grid-cols-12 lg:gap-6">
        <div className="grid content-start gap-4 lg:col-span-5">
          <h2 className="text-h2">Séances</h2>
          <p className="text-lead text-ink-2">Tout ce que tu as fait : séances guidées, celles de la montre, et celles que tu notes ici quand rien ne les a enregistrées.</p>
          <div className="grid grid-cols-3 gap-6">
            <KeyFigure size="lg" label="Cette semaine" value={thisWeek?.count ?? 0} sub={thisWeek ? hmin(thisWeek.minutes) : "rien encore"} />
            <KeyFigure size="lg" label="Par semaine" value={fmt(perWeek, 1)} sub="sur 4 semaines" />
            <KeyFigure size="lg" label="Minutes" value={fmt(minutesPerWeek)} sub="par semaine" />
          </div>
        </div>
        <figure className="grid min-w-0 content-start gap-3 lg:col-span-7">
          <figcaption className="label text-ink-2">Minutes par semaine, sur 12 semaines</figcaption>
          <BarChart
            data={data}
            series={GROUPS.map((g) => ({ key: g.key, label: g.label, color: g.color }))}
            format={(v) => `${fmt(v)}${NB}min`}
            label="Minutes de séance par semaine, par sport"
            xTicks={data.map((d, i) => ({ i, label: new Date(`${d.week}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) })).filter((_, i) => i % 3 === 2)}
            unit="min"
          />
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-small text-ink-2">
            {GROUPS.map((g) => (
              <li key={g.key} className="flex items-center gap-2">
                <span aria-hidden className="inline-block size-2.5 rounded-full" style={{ background: g.color }} />
                {g.label}
              </li>
            ))}
          </ul>
        </figure>
      </div>
      <Section title="Le bon moment" id="conseil">
        <div className="grid gap-8 lg:grid-cols-12 lg:gap-6">
          <div className="lg:col-span-9">
            <ReadinessCard r={readinessFor(db, person.id, today, all)} />
          </div>
          {aiEnabled() && (
            <div className="lg:col-span-3">
              <AskCoach questions={["Je peux courir demain ?", "Combien de repos avant ma prochaine sortie ?", "Pourquoi ce conseil aujourd’hui ?"]} />
            </div>
          )}
        </div>
      </Section>
      <Section title="Est-ce que je progresse ?" id="progression">
        <ProgressCards list={progress(all, today, { forcePerWeek: main?.perWeek ?? null })} />
      </Section>
      <Section title="Historique" id="historique" aside={hidden > 0 ? <Link className="text-small text-ink-2 underline" href="/sante/seances?toutes=1">{`+${NB}${hidden} petites marches`}</Link> : toutes ? <Link className="text-small text-ink-2 underline" href="/sante/seances">Cacher les petites marches</Link> : null}>
        <History personId={person.id} items={items} today={today} program={form} kettlebell={kettlebell} />
      </Section>
    </div>
  );
}
