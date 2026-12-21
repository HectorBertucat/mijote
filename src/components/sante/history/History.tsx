"use client";

// Santé › Séances : toutes les séances (carnet guidé, Apple Santé, notées à la main), filtrées par sport, avec le
// détail d'une séance guidée (séries, charge, volume, temps de travail). Noter une séance que la montre n'a pas
// enregistrée, ou une séance du programme faite sans la séance guidée. Les chiffres viennent de history.ts.
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Chip, Chips, Field, Input, Segmented, Textarea } from "@/components/ui";
import { fmt, fmtDay, hmin } from "@/components/ui/charts/core";
import { useToast } from "@/components/cart/Toast";
import { NB } from "../carnet";
import { addManualAction, addProgramAction, kettlebellAction, removeAction } from "@/app/sante/seances/actions";
import { MANUAL_ACTIVITIES, SPORT_LABEL, type HistoryItem, type HistorySport } from "@/lib/training/history";

export type ProgramForm = {
  name: string;
  sessions: { type: string; name: string; exercises: { id: string; name: string; unit: "reps" | "s"; uni: boolean; sets: number; last: number[] | null }[] }[];
  next: string;
};

const EFFORTS = [
  { value: 3, label: "Facile" },
  { value: 5, label: "Correct" },
  { value: 7, label: "Dur" },
  { value: 9, label: "Très dur" },
];
const effortWord = (e: number) => (e <= 3 ? "facile" : e <= 5 ? "correct" : e <= 7 ? "dur" : "très dur");

/** « 5:45 /km », « 1:55 /100 m ». */
export const paceText = (p: NonNullable<HistoryItem["pace"]>) => `${Math.floor(p.sec / 60)}:${String(p.sec % 60).padStart(2, "0")}${NB}/${p.per === "km" ? "km" : `100${NB}m`}`;
const distText = (m: number, sport: HistorySport) => (sport === "natation" || m < 1000 ? `${fmt(Math.round(m / 10) * 10)}${NB}m` : `${fmt(m / 1000, 1)}${NB}km`);
const monthOf = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

export function History({ personId, items, today, program, kettlebell }: { personId: string; items: HistoryItem[]; today: string; program: ProgramForm | null; kettlebell: { kg: number | null; uses: boolean } }) {
  const [sport, setSport] = useState<HistorySport | "tout">("tout");
  const [shown, setShown] = useState(40);
  const [adding, setAdding] = useState(false);
  const counts = useMemo(() => {
    const c = new Map<HistorySport, number>();
    for (const i of items) c.set(i.sport, (c.get(i.sport) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const list = items.filter((i) => sport === "tout" || i.sport === sport);
  const months: { month: string; items: HistoryItem[] }[] = [];
  for (const i of list.slice(0, shown)) {
    const m = monthOf(i.date);
    if (months.at(-1)?.month !== m) months.push({ month: m, items: [] });
    months.at(-1)!.items.push(i);
  }
  return (
    <div className="grid gap-10">
      {kettlebell.uses && !kettlebell.kg && <KettlebellKg personId={personId} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant={adding ? "secondary" : "primary"} icon={adding ? "x" : "plus"} onClick={() => setAdding(!adding)}>
          {adding ? "Fermer" : "Noter une séance"}
        </Button>
        {kettlebell.uses && kettlebell.kg ? <span className="text-small text-ink-2">{`Kettlebell${NB}: ${fmt(kettlebell.kg, kettlebell.kg % 1 ? 1 : 0)}${NB}kg`}</span> : null}
      </div>
      {adding && <AddSession personId={personId} today={today} program={program} onDone={() => setAdding(false)} />}
      <Chips scroll>
        <Chip pressed={sport === "tout"} count={items.length} onClick={() => setSport("tout")}>
          Tout
        </Chip>
        {counts.map(([s, n]) => (
          <Chip key={s} pressed={sport === s} count={n} onClick={() => setSport(s)}>
            {SPORT_LABEL[s]}
          </Chip>
        ))}
      </Chips>
      {months.map((m) => (
        <section key={m.month} aria-label={m.month} className="grid gap-2">
          <h2 className="label text-ink-2 first-letter:uppercase">{m.month}</h2>
          <ul className="grid border-t border-line">
            {m.items.map((i) => (
              <Row key={i.id} i={i} personId={personId} />
            ))}
          </ul>
        </section>
      ))}
      {list.length > shown && (
        <div>
          <Button onClick={() => setShown(shown + 60)}>Plus de séances</Button>
        </div>
      )}
      {!list.length && <p className="text-ink-2">Aucune séance.</p>}
    </div>
  );
}

function Row({ i, personId }: { i: HistoryItem; personId: string }) {
  const facts = [
    i.minutes ? hmin(i.minutes) : null,
    i.distanceM ? distText(i.distanceM, i.sport) : null,
    i.pace ? paceText(i.pace) : null,
    i.guided?.volumeKg ? `${fmt(i.guided.volumeKg)}${NB}kg soulevés` : null,
    i.hrAvg ? `${Math.round(i.hrAvg)}${NB}bpm` : null,
    i.kcal ? `${fmt(i.kcal)}${NB}kcal` : null,
  ].filter(Boolean);
  const head = (
    <span className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1">
      <span className="min-w-0 truncate">
        <b className="font-bold">{i.label}</b>
        {i.source === "manuel" && <span className="text-ink-2"> · notée</span>}
        {i.recordedAs === "walking" && <span className="text-ink-2"> · enregistrée en marche</span>}
      </span>
      <span className="text-small whitespace-nowrap text-ink-2">{fmtDay(i.date, "weekday")}</span>
      {(facts.length > 0 || i.effort) && (
        <span className="num col-span-2 text-small text-ink-2">
          {facts.join(" · ")}
          {i.effort ? `${facts.length ? " · " : ""}effort ${effortWord(i.effort)}` : ""}
        </span>
      )}
    </span>
  );
  if (!i.guided && !i.note && !i.removable) return <li className="border-b border-line py-3">{head}</li>;
  return (
    <li className="border-b border-line">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-start gap-3 py-3 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">{head}</span>
          <span aria-hidden className="mt-1 text-ink-3 transition-transform group-open:rotate-90">›</span>
        </summary>
        <div className="grid gap-4 pb-4">
          {i.guided && <Guided g={i.guided} />}
          {i.note && <p className="text-small">«{NB}{i.note}{NB}»</p>}
          {i.removable && <Remove personId={personId} id={i.id} />}
        </div>
      </details>
    </li>
  );
}

function Guided({ g }: { g: NonNullable<HistoryItem["guided"]> }) {
  const estimated = g.exercises.some((e) => e.kgEstimated);
  return (
    <div className="grid gap-2">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-small">
          <thead>
            <tr className="label text-ink-2">
              <th className="py-2 pr-3 font-[inherit]">Exercice</th>
              <th className="py-2 pr-3 font-[inherit]">Séries</th>
              <th className="py-2 pr-3 font-[inherit]">Charge</th>
              <th className="py-2 pr-3 font-[inherit]">Volume</th>
              <th className="py-2 font-[inherit]">Travail</th>
            </tr>
          </thead>
          <tbody>
            {g.exercises.map((e) => (
              <tr key={e.id} className="border-t border-line align-baseline">
                <td className="py-2 pr-3">
                  <b>{e.name}</b>
                  {e.variant && <span className="block text-ink-2">{e.variant}</span>}
                </td>
                <td className="num whitespace-nowrap py-2 pr-3">
                  {e.sets.join(" · ")}
                  {e.unit === "s" ? `${NB}s` : ""}
                  {e.uni ? <span className="text-ink-2">{`${NB}/${NB}côté`}</span> : null}
                </td>
                <td className="num whitespace-nowrap py-2 pr-3">{e.kg ? `${fmt(e.kg, e.kg % 1 ? 1 : 0)}${NB}kg${e.kgEstimated ? "*" : ""}` : <span className="text-ink-2">corps</span>}</td>
                <td className="num whitespace-nowrap py-2 pr-3">{e.volumeKg ? `${fmt(e.volumeKg)}${NB}kg` : e.reps ? `${e.reps}${NB}reps` : "—"}</td>
                <td className="num whitespace-nowrap py-2">{e.sec ? `${Math.floor(e.sec / 60)}:${String(e.sec % 60).padStart(2, "0")}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-small text-ink-2">
        {g.volumeKg ? `Volume soulevé : ${fmt(g.volumeKg)}${NB}kg (répétitions × charge, les deux côtés comptés).` : "Poids du corps : le volume se compte en répétitions."}
        {g.workSec ? ` Temps de travail : ${hmin(g.workSec / 60)}.` : ""}
        {estimated ? " * charge de la kettlebell du programme (pas notée avec la séance)." : ""}
      </p>
    </div>
  );
}

function Remove({ personId, id }: { personId: string; id: string }) {
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const { show, node } = useToast();
  return (
    <div>
      <Button
        size="sm"
        variant={sure ? "danger" : "quiet"}
        icon="trash"
        disabled={pending}
        onClick={() => {
          if (!sure) return setSure(true);
          start(async () => {
            const r = await removeAction(personId, id);
            show(r.message, r.ok);
            setSure(false);
            router.refresh();
          });
        }}
      >
        {sure ? "Confirmer la suppression" : "Supprimer"}
      </Button>
      {node}
    </div>
  );
}

function KettlebellKg({ personId }: { personId: string }) {
  const [kg, setKg] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const { show, node } = useToast();
  return (
    <section aria-labelledby="kb-kg" className="grid gap-3 border-t-2 border-accent pt-4">
      <h2 id="kb-kg" className="text-h3">Le poids de ta kettlebell</h2>
      <p className="text-ink-2">Noté avec chaque série qui en demande une : le carnet calcule alors le volume soulevé (répétitions × charge) et sa progression. Les séances d’avant prennent ce poids.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Poids (kg)">{(id) => <Input id={id} num inputMode="decimal" className="max-w-32" value={kg} onChange={(e) => setKg(e.target.value)} placeholder="12" />}</Field>
        <Button
          variant="primary"
          state={pending ? "loading" : "idle"}
          onClick={() =>
            start(async () => {
              const v = Number(kg.replace(",", "."));
              const r = await kettlebellAction(personId, Number.isFinite(v) && v > 0 ? v : null);
              show(r.message, r.ok);
              router.refresh();
            })
          }
        >
          Enregistrer
        </Button>
      </div>
      {node}
    </section>
  );
}

// ---------- Noter une séance ----------

function AddSession({ personId, today, program, onDone }: { personId: string; today: string; program: ProgramForm | null; onDone: () => void }) {
  const [mode, setMode] = useState<"programme" | "autre">(program ? "programme" : "autre");
  return (
    <section aria-label="Noter une séance" className="grid gap-6 border-t border-line-strong pt-4">
      {program && (
        <Segmented
          label="Quelle séance"
          value={mode}
          onChange={setMode}
          options={[
            { value: "programme", label: `Séance ${program.name}` },
            { value: "autre", label: "Autre activité" },
          ]}
        />
      )}
      {mode === "programme" && program ? <ProgramSession personId={personId} today={today} program={program} onDone={onDone} /> : <OtherSession personId={personId} today={today} onDone={onDone} />}
    </section>
  );
}

function EffortPick({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="label mb-2 text-ink-2">Effort ressenti (facultatif)</legend>
      <Chips>
        {EFFORTS.map((e) => (
          <Chip key={e.value} pressed={value === e.value} onClick={() => onChange(value === e.value ? null : e.value)}>
            {e.label}
          </Chip>
        ))}
      </Chips>
    </fieldset>
  );
}

function useSave(onDone: () => void) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const { show, node } = useToast();
  const run = (f: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      const r = await f();
      show(r.message, r.ok);
      if (r.ok) {
        router.refresh();
        onDone();
      }
    });
  return { pending, run, node };
}

function OtherSession({ personId, today, onDone }: { personId: string; today: string; onDone: () => void }) {
  const [activity, setActivity] = useState("running");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [minutes, setMinutes] = useState("");
  const [distance, setDistance] = useState("");
  const [effort, setEffort] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const { pending, run, node } = useSave(onDone);
  const swim = activity === "swimming";
  const withDistance = ["running", "swimming", "walking", "hiking", "cycling"].includes(activity);
  const save = () => {
    const d = Number(distance.replace(",", "."));
    run(() =>
      addManualAction(personId, {
        activity,
        date,
        ...(time ? { time } : {}),
        minutes: Number(minutes.replace(",", ".")),
        distanceM: withDistance && d > 0 ? (swim ? d : d * 1000) : null,
        effort,
        note,
      }),
    );
  };
  return (
    <div className="grid gap-5">
      <fieldset className="grid gap-2">
        <legend className="label mb-2 text-ink-2">Activité</legend>
        <Chips>
          {MANUAL_ACTIVITIES.map((a) => (
            <Chip key={a.activity} pressed={activity === a.activity} onClick={() => setActivity(a.activity)}>
              {a.label}
            </Chip>
          ))}
        </Chips>
      </fieldset>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label="Jour">{(id) => <Input id={id} type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        <Field label="Heure (facultatif)">{(id) => <Input id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
        <Field label="Durée (min)">{(id) => <Input id={id} num inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="45" />}</Field>
        {withDistance && <Field label={swim ? "Distance (m)" : "Distance (km)"}>{(id) => <Input id={id} num inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value)} placeholder={swim ? "1000" : "5,2"} />}</Field>}
      </div>
      <EffortPick value={effort} onChange={setEffort} />
      <Field label="Une note (facultatif)">{(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <div>
        <Button variant="primary" icon="check" state={pending ? "loading" : "idle"} onClick={save} disabled={!minutes}>
          Enregistrer
        </Button>
      </div>
      {node}
    </div>
  );
}

function ProgramSession({ personId, today, program, onDone }: { personId: string; today: string; program: ProgramForm; onDone: () => void }) {
  const [type, setType] = useState(program.next);
  const s = program.sessions.find((x) => x.type === type) ?? program.sessions[0];
  const [date, setDate] = useState(today);
  const [minutes, setMinutes] = useState("40");
  const [effort, setEffort] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [sets, setSets] = useState<Record<string, string[]>>({});
  const { pending, run, node } = useSave(onDone);
  const valueOf = (ex: ProgramForm["sessions"][number]["exercises"][number], k: number) => sets[`${type}:${ex.id}`]?.[k] ?? String(ex.last?.[k] ?? ex.last?.at(-1) ?? "");
  const setValue = (exId: string, n: number, k: number, v: string) => {
    const key = `${type}:${exId}`;
    const cur = sets[key] ?? Array.from({ length: n }, (_, j) => valueOf(s.exercises.find((e) => e.id === exId)!, j));
    setSets({ ...sets, [key]: cur.map((x, j) => (j === k ? v : x)) });
  };
  const save = () =>
    run(() =>
      addProgramAction(personId, {
        type,
        date,
        minutes: Number(minutes) || 0,
        effort,
        note,
        entries: s.exercises.map((e) => ({ ex: e.id, sets: Array.from({ length: e.sets }, (_, k) => Number(valueOf(e, k))).filter((n) => Number.isFinite(n) && n > 0) })),
      }),
    );
  return (
    <div className="grid gap-5">
      <Segmented label="Séance" value={type} onChange={setType} options={program.sessions.map((x) => ({ value: x.type, label: x.name }))} />
      <div className="grid grid-cols-2 gap-4 sm:max-w-md">
        <Field label="Jour">{(id) => <Input id={id} type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        <Field label="Durée (min)">{(id) => <Input id={id} num inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />}</Field>
      </div>
      <p className="text-small text-ink-2">Les séries de la dernière fois sont proposées : corrige ce qui a changé, vide une case pour une série pas faite.</p>
      <ul className="grid border-t border-line">
        {s.exercises.map((e) => (
          <li key={e.id} className="grid gap-2 border-b border-line py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <span>
              <b>{e.name}</b>
              <span className="text-small text-ink-2">{e.unit === "s" ? " · secondes" : e.uni ? " · par côté" : ""}</span>
            </span>
            <span className="flex gap-2">
              {Array.from({ length: e.sets }, (_, k) => (
                <Input key={k} aria-label={`${e.name}, série ${k + 1}`} num inputMode="numeric" className="w-16 text-center" value={valueOf(e, k)} onChange={(ev) => setValue(e.id, e.sets, k, ev.target.value)} />
              ))}
            </span>
          </li>
        ))}
      </ul>
      <EffortPick value={effort} onChange={setEffort} />
      <Field label="Une note (facultatif)">{(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <div>
        <Button variant="primary" icon="check" state={pending ? "loading" : "idle"} onClick={save}>
          Enregistrer dans le carnet
        </Button>
      </div>
      {node}
    </div>
  );
}

