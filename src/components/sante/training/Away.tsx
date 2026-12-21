"use client";

// Le mode « sans matériel » (loin de sa kettlebell : vacances, déplacement) : deux séances au poids du corps à
// la place du programme habituel, jusqu'à une date ; le programme principal revient tout seul après.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input } from "@/components/ui";
import { useToast } from "@/components/cart/Toast";
import { awayAction } from "@/app/sante/entrainement/actions";
import { fmtDay } from "./LiveSession";

export type AwayInfo = { since: string; until: string | null } | null;

export function AwayCard({ personId, away, mainName, today }: { personId: string; away: AwayInfo; mainName: string | null; today: string }) {
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const { show, node } = useToast();
  const send = (v: string | null | "off") =>
    start(async () => {
      const r = await awayAction(personId, v);
      show(r.message, r.ok);
      if (r.ok) {
        setOpen(false);
        router.refresh();
      }
    });

  if (away)
    return (
      <section aria-labelledby="away" className="grid gap-4 border-t-2 border-accent pt-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="grid gap-1">
          <h2 id="away" className="text-h3">Mode sans matériel</h2>
          <p className="text-ink-2">
            Deux séances au poids du corps (une chaise, une table, le sol){away.until ? `, jusqu’au ${fmtDay(away.until)} inclus` : ""}.
            {mainName ? ` Ensuite, ${mainName} reprend où il en était.` : ""}
          </p>
        </div>
        <Button icon="refresh" onClick={() => send("off")} state={pending ? "loading" : "idle"}>
          {mainName ? `Revenir à ${mainName}` : "Arrêter"}
        </Button>
        {node}
      </section>
    );

  if (!open)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="quiet" icon="brief" onClick={() => setOpen(true)}>
          Pas de matériel ces jours-ci ?
        </Button>
        {node}
      </div>
    );

  return (
    <section aria-labelledby="away-new" className="grid gap-4 border-t border-line-strong pt-4">
      <h2 id="away-new" className="text-h3">Passer en mode sans matériel</h2>
      <p className="text-ink-2">
        Loin de ton matériel (vacances, déplacement) : deux séances au poids du corps qui travaillent les mêmes muscles, avec une chaise, une table solide et un peu de place au sol. {mainName ? `${mainName} reste en place et revient tout seul à la date choisie.` : ""}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Jusqu’au (inclus)" help="Vide : jusqu’à ce que tu l’arrêtes.">
          {(id, d) => <Input id={id} aria-describedby={d} type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} />}
        </Field>
        <Button variant="primary" icon="check" onClick={() => send(until || null)} state={pending ? "loading" : "idle"}>
          Activer
        </Button>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </div>
      {node}
    </section>
  );
}
