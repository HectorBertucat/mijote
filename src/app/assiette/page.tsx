// Compose ton assiette : ce qui est au frigo en composants (protéines, féculents, légumes, sauces), un
// de chaque, et les grammes qui tiennent le repère de chacun (src/lib/components). docs/composants.md.
import Link from "next/link";
import { buttonClass, Icon } from "@/components/ui";
import { PlateComposer } from "@/components/assiette/PlateComposer";
import { db } from "@/lib/db/client";
import { activeProfileId } from "@/lib/health/active";
import { listStocks, plateTargets } from "@/lib/components/store";

export const dynamic = "force-dynamic";

export default async function Assiette() {
  const me = await activeProfileId();
  const now = new Date();
  const stocks = listStocks(db, now);
  const people = plateTargets(db, now);
  return (
    <div className="grid gap-12">
      <header className="grid gap-4">
        <h1 className="text-h1">Compose ton assiette</h1>
        <p className="max-w-[60ch] text-lead text-ink-2">Un peu de ce que tu veux parmi ce qui est au frigo : je donne les grammes qui tiennent ton repère.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/composants" className={buttonClass({ variant: "secondary", size: "sm" })}>
            <Icon name="pot" size="s" /> Prochaine tournée
          </Link>
        </div>
      </header>
      {stocks.length === 0 ? (
        <div className="grid max-w-[60ch] gap-4">
          <p className="text-body text-ink-2">Rien au frigo en composants. Une tournée courte (une heure, deux ou trois fois par semaine) remplit le frigo de protéines, féculents, légumes et sauces à combiner.</p>
          <Link href="/composants" className={buttonClass({ variant: "primary" })}>
            Préparer une tournée
          </Link>
        </div>
      ) : (
        <PlateComposer stocks={stocks.map((s) => ({ id: s.id, role: s.role, label: s.label, leftG: s.leftG, kcalG: s.kcalG, proteinG: s.proteinG, portionG: s.portionG, daysLeft: s.daysLeft, food: s.food, estimated: s.estimated }))} people={people} initialWho={me} />
      )}
    </div>
  );
}
