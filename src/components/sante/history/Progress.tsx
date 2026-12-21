// « Est-ce que je progresse ? » : un bloc par sport (renforcement, course, natation), calculé par
// src/lib/training/progress.ts. Ce qui va, ce qui va moins bien, quelques chiffres et la courbe du chiffre principal.
import { Sparkline } from "@/components/ui/charts";
import { Icon } from "@/components/ui";
import type { SportProgress } from "@/lib/training/progress";

const TONE: Record<string, string> = { ok: "text-ok-ink", warn: "text-warn-ink", idle: "text-ink-2" };

export function ProgressCards({ list }: { list: SportProgress[] }) {
  if (!list.length) return null;
  return (
    <div className="grid gap-10 lg:grid-cols-3 lg:gap-6">
      {list.map((p) => {
        // L'allure se dessine à l'envers : plus haut = plus vite.
        const pace = p.sport !== "force";
        return (
          <section key={p.sport} aria-labelledby={`prog-${p.sport}`} className="grid content-start gap-4 border-t-2 border-ink pt-4">
            <div className="grid gap-1">
              <h3 id={`prog-${p.sport}`} className="text-h3">{p.title}</h3>
              <p className="text-ink-2">{p.headline}</p>
            </div>
            <dl className="grid grid-cols-3 gap-3">
              {p.metrics.slice(0, 3).map((m) => (
                <div key={m.label} className="grid content-start gap-1">
                  <dt className="label text-ink-2">{m.label}</dt>
                  <dd className="num-tight text-[24px] leading-none">{m.value}</dd>
                  {m.delta && <dd className={`num text-small ${TONE[m.tone]}`}>{m.delta}</dd>}
                </div>
              ))}
            </dl>
            {p.series.length >= 3 && (
              <figure className="grid gap-1">
                <Sparkline values={p.series.slice(-20).map((s) => (pace ? -s.value : s.value))} label={`${p.seriesLabel}, ${p.series.length} séances`} height={40} />
                <figcaption className="text-small text-ink-3">{pace ? p.seriesLabel.replace(/\(s, plus bas = plus vite\)/, "(plus haut = plus vite)") : p.seriesLabel}</figcaption>
              </figure>
            )}
            {(p.good.length > 0 || p.watch.length > 0) && (
              <ul className="grid gap-2 text-small">
                {p.good.map((g) => (
                  <li key={g} className="grid grid-cols-[20px_minmax(0,1fr)] gap-2">
                    <Icon name="check" className="mt-0.5 size-4 text-ok-ink" />
                    <span>{g}</span>
                  </li>
                ))}
                {p.watch.map((w) => (
                  <li key={w} className="grid grid-cols-[20px_minmax(0,1fr)] gap-2">
                    <Icon name="alert" className="mt-0.5 size-4 text-warn-ink" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
