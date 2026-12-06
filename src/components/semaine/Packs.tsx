import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui";
import { PendingButton } from "@/components/semaine/PendingButton";
import type { PackCard } from "@/lib/packs/store";
import { fmtMin, plural } from "./format";

/**
 * Les packs de recettes : des combinaisons prêtes pour une session (au moins deux plats), à leurs
 * quantités, avec les portions et la durée planifiée dans la cuisine réelle. « Prendre ce pack »
 * remplace les plats de la semaine.
 */
export function Packs({ cards, current, form }: { cards: PackCard[]; current: string[]; form: (slug: string, children: ReactNode) => ReactNode }) {
  if (!cards.length) return null;
  const now = new Set(current);
  return (
    <section aria-labelledby="packs-titre" className="mt-12 grid gap-6">
      <div className="grid gap-1">
        <h2 id="packs-titre" className="text-h2">
          Packs prêts
        </h2>
        <p className="max-w-[60ch] text-small text-ink-2">
          Des plats qui vont ensemble, à leurs quantités, vérifiés pour ta cuisine : une seule session, rien à choisir. Plutôt plusieurs petites sessions et choisir au repas ?{" "}
          <Link href="/composants" className="font-bold text-ink underline">
            Les tournées de composants
          </Link>
          .
        </p>
      </div>
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => {
          const taken = c.items.length === now.size && c.items.every((i) => now.has(i.slug));
          const tight = c.plan && (c.plan.errors.length > 0 || c.plan.warnings.length > 0);
          return (
            <li key={c.slug} className="grid content-start gap-3 rounded-[var(--radius-md)] border border-line bg-surface p-4">
              <div className="grid gap-1">
                <h3 className="text-h3 font-bold">{c.name}</h3>
                {c.description && <p className="text-small text-ink-2">{c.description}</p>}
              </div>
              <ul className="grid gap-1 text-small">
                {c.items.map((i) => (
                  <li key={i.slug} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">{i.name}</span>
                    <span className="num shrink-0 text-ink-2">≈ {Math.round(i.portions)} p.</span>
                  </li>
                ))}
              </ul>
              <p className="num text-small text-ink">
                <b>{plural(c.portions, "portion")}</b>
                {c.plan && <> · session ≈ {fmtMin(c.plan.totalMin)}</>}
              </p>
              {c.missing.length > 0 && <p className="text-small text-ink-2">Il manque à la bibliothèque : {c.missing.join(", ")}.</p>}
              {tight && (
                <p className="flex gap-2 text-small text-ink-2">
                  <Icon name="alert" size="s" className="mt-0.5 shrink-0" />
                  {[...c.plan!.errors, ...c.plan!.warnings][0]}
                </p>
              )}
              {c.tips && <p className="text-small text-ink-2">{c.tips}</p>}
              {taken ? (
                <p className="flex items-center gap-2 text-small font-bold text-ink">
                  <Icon name="check" size="s" className="text-accent" /> C’est ta semaine
                </p>
              ) : (
                c.missing.length === 0 &&
                form(
                  c.slug,
                  <PendingButton variant={now.size ? "secondary" : "primary"} loadingLabel="Je prends…">
                    {now.size ? "Remplacer par ce pack" : "Prendre ce pack"}
                  </PendingButton>,
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
