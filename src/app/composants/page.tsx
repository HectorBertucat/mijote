// Les tournées de composants : le rythme (jours, combien de chaque rôle), la prochaine tournée et ses
// quantités (assez pour les repas de chacun jusqu'à la suivante, marge comprise), « Cuisiner cette
// tournée » (le Composer, puis courses et session comme d'habitude), et ce qui est au frigo.
// src/lib/components, docs/composants.md.
import Link from "next/link";
import { buttonClass, Icon, Pill } from "@/components/ui";
import { FoodIllu } from "@/components/illus/Illu";
import { RhythmForm } from "@/components/assiette/RhythmForm";
import { StockActions } from "@/components/assiette/StockActions";
import { db } from "@/lib/db/client";
import { listStocks, loadRhythm, nextRound, plateTargets } from "@/lib/components/store";
import { ROLE_LABEL, ROLE_PLURAL, ROLES } from "@/lib/components/core";
import { composerHref } from "@/lib/week/selection";
import { buildPlan } from "@/lib/session/store";
import { fmtMin } from "@/components/semaine/format";

export const dynamic = "force-dynamic";

const kg = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(1).replace(".", ",")} kg` : `${Math.round(g / 10) * 10} g`);
const dayLabel = (iso: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));

export default async function Composants({ searchParams }: { searchParams: Promise<{ sans?: string }> }) {
  const now = new Date();
  const rhythm = loadRhythm(db);
  // « Autre » : les composants écartés à la main, dans l'adresse.
  const sans = ((await searchParams).sans ?? "").split(",").filter((x) => /^[a-z0-9-]+$/.test(x));
  const next = nextRound(db, { exclude: sans }, now);
  const stocks = listStocks(db, now);
  const people = new Map(plateTargets(db, now).map((p) => [p.id, p.name]));
  const items = next?.round.items ?? [];
  const slugs = items.map((i) => i.slug);
  const scales = Object.fromEntries(items.map((i) => [i.slug, i.scale]));
  const plan = items.length ? buildPlan(db, { slugs, scales, extras: {}, mode: "solo" }) : null;
  const food = new Map((next?.lib ?? []).map((c) => [c.slug, c.food ?? null]));

  return (
    <div className="grid gap-12 lg:grid-cols-12 lg:gap-6">
      <header className="grid gap-4 lg:col-span-12">
        <h1 className="text-h1">Tournées de composants</h1>
        <p className="max-w-[64ch] text-lead text-ink-2">Plutôt qu’une grosse session : deux ou trois tournées courtes dans la semaine. Chacune cuit quelques protéines, un féculent, des légumes et des sauces ; au repas, chacun compose son assiette.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/assiette" className={buttonClass({ variant: "secondary", size: "sm" })}>
            Compose ton assiette
          </Link>
        </div>
      </header>

      <section aria-labelledby="tournee-titre" className="grid content-start gap-6 lg:col-span-7">
        {!next ? (
          <p className="text-body text-ink-2">Aucune fiche-composant dans la bibliothèque : une fiche devient un composant avec son champ « component » (docs/composants.md).</p>
        ) : (
          <>
            <div className="grid gap-1">
              <h2 id="tournee-titre" className="text-h2">
                Prochaine tournée : {dayLabel(next.date)}
              </h2>
              <p className="num text-small text-ink-2">
                Pour {next.days} jour{next.days > 1 ? "s" : ""}, jusqu’à la tournée suivante
                {plan ? ` · environ ${fmtMin(plan.totalMin)} en cuisine, dont ${fmtMin(plan.activeMin)} aux mains` : ""}
              </p>
            </div>
            {ROLES.map((role) => {
              const list = items.filter((i) => i.role === role);
              if (!list.length) return null;
              return (
                <div key={role} className="grid gap-2">
                  <h3 className="text-small font-bold uppercase tracking-[0.06em] text-ink-2">{ROLE_PLURAL[role]}</h3>
                  <ul className="grid gap-2">
                    {list.map((i) => (
                      <li key={i.slug} className="flex items-center gap-3 border-b border-line py-2">
                        <FoodIllu food={food.get(i.slug)} item={i.name} size={36} className="shrink-0" />
                        <Link href={`/recettes/${i.slug}`} className="min-w-0 flex-1 font-bold hover:underline">
                          {i.name}
                        </Link>
                        <span className="num shrink-0 text-ink-2">≈ {kg(i.cookedG)} cuits</span>
                        <Link href={`/composants?sans=${[...sans, i.slug].join(",")}`} className={buttonClass({ variant: "quiet", size: "sm" })} aria-label={`Autre que ${i.name}`} title="Proposer autre chose">
                          <Icon name="swap" size="s" /> Autre
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {sans.length > 0 && (
              <p className="text-small text-ink-2">
                {sans.length} composant{sans.length > 1 ? "s" : ""} écarté{sans.length > 1 ? "s" : ""}.{" "}
                <Link href="/composants" className="font-bold text-ink underline">
                  Revenir à la proposition
                </Link>
              </p>
            )}
            {next.round.tooLong.length > 0 && (
              <p className="flex gap-2 text-small text-ink-2">
                <Icon name="snow" size="s" className="mt-0.5 shrink-0" />
                {next.round.tooLong.map((t) => t.name).join(", ")} : se garde {next.round.tooLong[0].fridgeDays} jours au frigo, moins que la tournée. Congèle une part le jour même.
              </p>
            )}
            <div className="grid gap-2">
              <h3 className="text-small font-bold uppercase tracking-[0.06em] text-ink-2">Une assiette type</h3>
              <ul className="grid gap-1 text-small">
                {next.round.plates.map(({ personId, plate }) => (
                  <li key={personId} className="num">
                    <b>{people.get(personId)}</b> : {plate.parts.map((p) => `${ROLE_LABEL[p.role].toLowerCase()} ${p.g} g`).join(", ")}
                    {plate.kcal != null && ` · ${plate.kcal} kcal, ${plate.protein} g de protéines`}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <Link href={composerHref({ slugs, scales, extras: {} })} className={buttonClass({ variant: "primary" })}>
                Cuisiner cette tournée <Icon name="chev" size="s" />
              </Link>
            </div>
          </>
        )}
      </section>

      <aside className="grid content-start gap-12 lg:col-span-5">
        <section aria-labelledby="frigo-titre" className="grid gap-4">
          <h2 id="frigo-titre" className="text-h2">
            Au frigo
          </h2>
          {stocks.length === 0 ? (
            <p className="text-small text-ink-2">Rien pour l’instant.</p>
          ) : (
            <ul className="grid gap-2">
              {stocks.map((s) => (
                <li key={s.id} className="flex items-center gap-3 border-b border-line py-2">
                  <FoodIllu food={s.food} item={s.label} size={32} className="shrink-0" />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="font-bold">{s.label}</span>
                    <span className="num text-small text-ink-2">
                      {kg(s.leftG)}
                      {s.estimated ? " (estimé)" : ""} · {s.daysLeft < 0 ? "date passée" : s.daysLeft === 0 ? "à finir aujourd’hui" : `encore ${s.daysLeft} j`}
                    </span>
                  </span>
                  {s.daysLeft <= 0 && <Pill tone="warn">{s.freezerOk ? "À manger ou congeler" : "À manger"}</Pill>}
                  <StockActions id={s.id} label={s.label} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="rythme-titre" className="grid gap-4">
          <h2 id="rythme-titre" className="text-h2">
            Le rythme
          </h2>
          <RhythmForm initial={rhythm} />
        </section>
      </aside>
    </div>
  );
}
