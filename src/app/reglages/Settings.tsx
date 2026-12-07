// Réglages de l’instance : un document à sections séparées par des filets (le foyer, la cuisine, les courses, la prise en main).
// La mise en route (/bienvenue) pose les mêmes questions une par une (src/app/bienvenue/Onboarding.tsx).
import Link from "next/link";
import { buttonClass } from "@/components/ui";
import { HomeForm } from "@/components/reglages/HomeForm";
import { Household } from "@/components/reglages/Household";
import { KitchenForm } from "@/components/reglages/KitchenForm";
import { McpAccess } from "@/components/reglages/McpAccess";
import { DocSection } from "@/components/reglages/parts";
import { aiEnabled } from "@/lib/ai";
import { catalogEnabled } from "@/lib/chronocatalog";
import { demoEnabled } from "@/lib/demo/core";
import { listProposals } from "@/lib/mcp/proposals";
import { listCalls, listTokens } from "@/lib/mcp/tokens";
import { db } from "@/lib/db/client";
import { listPeople } from "@/lib/health/store";
import { loadKitchen } from "@/lib/kitchen/store";
import { getSetting, SETTING } from "@/lib/settings";
import { tourView } from "@/lib/tour/store";
import { firstStepsAction } from "./actions";

export function Settings({ profileId }: { profileId: string }) {
  const tour = tourView(db, profileId);
  const people = listPeople(db).map((p) => ({ id: p.id, name: p.name, portionUnits: p.portionUnits }));
  return (
    <div className="grid gap-12 sm:gap-18">
      <DocSection id="foyer" title="Le foyer" lead="Chacun a sa part de chaque recette : sa cible dans Santé, sinon la taille de part choisie ici.">
        <Household people={people} />
      </DocSection>
      <DocSection id="cuisine" title="La cuisine" lead="Le planificateur répartit les étapes sur ces foyers, ce four et ces récipients, et sur rien d’autre.">
        <KitchenForm initial={loadKitchen(db)} />
      </DocSection>
      <DocSection id="courses" title="Les courses" lead={`Le magasin s’affiche en tête des listes${aiEnabled() ? " et aide l’IA à proposer des produits qui existent" : ""}${"\u00a0"}; le nom de la maison, au survol du mot-symbole.`}>
        <HomeForm home={getSetting(db, SETTING.homeName) ?? ""} store={getSetting(db, SETTING.storeLabel) ?? ""} catalog={catalogEnabled()} ai={aiEnabled()} />
      </DocSection>
      {!demoEnabled() && (
        <DocSection id="mcp" title="Accès MCP" lead="Pour qu’un autre outil (un assistant, une mémoire personnelle) lise les données du foyer et propose des actions. Rien ne s’applique sans confirmation.">
          <McpAccess
            tokens={listTokens(db).map((t) => ({ id: t.id, name: t.name, prefix: t.prefix, scope: t.scope, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt, revokedAt: t.revokedAt }))}
            proposals={(() => {
              const names = new Map(listTokens(db).map((t) => [t.id, t.name]));
              return listProposals(db, { status: "proposed" }).map((p) => ({ id: p.id, title: p.card.title, lines: p.card.lines, notes: p.card.notes, why: p.why, token: p.tokenId ? names.get(p.tokenId) ?? null : null, expiresAt: p.expiresAt }));
            })()}
            calls={listCalls(db, 20)}
          />
        </DocSection>
      )}
      <DocSection id="prise-en-main" title="La prise en main" lead="La visite montre le cycle de la semaine en quelques étapes : choisir, acheter, cuisiner, ranger.">
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/?visite=1" className={buttonClass({ variant: "secondary" })}>
            Revoir la visite
          </Link>
          {tour.hidden && !tour.steps.complete && (
            <form action={firstStepsAction}>
              <input type="hidden" name="hidden" value="0" />
              <button type="submit" className={buttonClass({ variant: "quiet" })}>
                Remettre les premiers pas sur l’accueil
              </button>
            </form>
          )}
        </div>
      </DocSection>
    </div>
  );
}
