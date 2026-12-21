// « Le bon moment » : aujourd'hui et demain, ce qui convient d'après ce qui a été fait (src/lib/training/readiness.ts) :
// courir ou pas (type, durée), le renforcement, la natation, et le repos qu'il reste avant la prochaine course.
import type { Advice, DayAdvice, Readiness } from "@/lib/training/readiness";

const DOT: Record<Advice["status"], string> = { go: "bg-ok", easy: "bg-warn", rest: "bg-ink-3" };
const WORD: Record<Advice["status"], string> = { go: "oui", easy: "léger", rest: "non" };

function Line({ label, a }: { label: string; a: Advice }) {
  return (
    <li className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-t border-line py-2.5">
      <span className="flex items-center gap-2 text-small font-bold">
        <span aria-hidden className={`inline-block size-2.5 rounded-full ${DOT[a.status]}`} />
        {label}
        <span className="sr-only">{` : ${WORD[a.status]}`}</span>
      </span>
      <span className="min-w-0">
        <span className="block">{a.title}</span>
        <span className="block text-small text-ink-2">{a.why}</span>
      </span>
    </li>
  );
}

function Day({ title, d }: { title: string; d: DayAdvice }) {
  return (
    <section aria-label={title} className="grid content-start gap-3">
      <div className="grid gap-1">
        <h3 className="label text-ink-2">{title}</h3>
        <p className="text-h3">{d.headline}</p>
        {d.assumes && <p className="text-small text-ink-3">{`Si tu fais aujourd’hui : ${d.assumes.toLowerCase()}.`}</p>}
      </div>
      <ul className="grid">
        <Line label="Course" a={d.run} />
        {d.strength && <Line label="Renfo" a={d.strength} />}
        <Line label="Natation" a={d.swim} />
      </ul>
    </section>
  );
}

export function ReadinessCard({ r }: { r: Readiness }) {
  const next = r.nextRun;
  return (
    <div className="grid gap-6">
      <div className="grid gap-8 md:grid-cols-2 md:gap-6">
        <Day title="Aujourd’hui" d={r.today} />
        <Day title="Demain" d={r.tomorrow} />
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-small text-ink-2">
        {next && next.restDays > 0 && <span>{`Prochaine course conseillée : ${new Date(`${next.date}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric" })}, dans ${next.restDays} jour${next.restDays > 1 ? "s" : ""}.`}</span>}
        <span>{r.facts[0]}</span>
      </div>
    </div>
  );
}
