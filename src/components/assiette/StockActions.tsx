"use client";

// Un composant au frigo : une nouvelle pesée de ce qui reste, ou « Fini » (mangé, jeté ou congelé).
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { closeStockAction, weighStockAction } from "@/app/assiette/actions";

export function StockActions({ id, label }: { id: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [g, setG] = useState("");
  const [pending, start] = useTransition();
  if (open)
    return (
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(g.replace(",", "."));
          if (Number.isFinite(n)) start(async () => void (await weighStockAction(id, n), setOpen(false)));
        }}
      >
        <input inputMode="numeric" aria-label={`Grammes de ${label} qui restent`} value={g} onChange={(e) => setG(e.target.value)} className="num h-9 w-20 rounded-[8px] border border-line bg-surface px-2" placeholder="g" />
        <Button size="sm" type="submit" state={pending ? "loading" : "idle"}>
          OK
        </Button>
      </form>
    );
  return (
    <span className="flex shrink-0 gap-1">
      <Button size="sm" variant="quiet" icon="scale" iconOnly aria-label={`Peser ${label}`} title="Peser ce qui reste" onClick={() => setOpen(true)} />
      <Button size="sm" variant="quiet" state={pending ? "loading" : "idle"} onClick={() => start(async () => void (await closeStockAction(id)))}>
        Fini
      </Button>
    </span>
  );
}
