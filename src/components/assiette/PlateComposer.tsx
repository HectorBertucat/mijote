"use client";

// Compose ton assiette : un composant par rôle parmi ce qui est au frigo (le plus ancien d'abord), les
// grammes de chacun calculés en direct pour la personne choisie (composePlate, le même calcul que le
// serveur), puis « J'ai mangé ça » : les grammes sortent du stock, une ligne au journal, « Annuler » 6 s.
import { useEffect, useMemo, useState, useTransition } from "react";
import { Button, Icon, Pill, Toast, ToastZone } from "@/components/ui";
import { FoodIllu } from "@/components/illus/Illu";
import { composePlate, ROLE_LABEL, ROLE_PLURAL, ROLES, type PlateTarget, type Role, type StockLike } from "@/lib/components/core";
import { eatPlateAction, undoPlateAction } from "@/app/assiette/actions";

export interface StockCard extends StockLike {
  daysLeft: number;
  food: string | null;
  estimated: boolean;
}

const daysWord = (n: number) => (n < 0 ? "date passée" : n === 0 ? "à finir aujourd’hui" : n === 1 ? "encore 1 jour" : `encore ${n} jours`);

export function PlateComposer({ stocks, people, initialWho }: { stocks: StockCard[]; people: { id: string; name: string; target: PlateTarget }[]; initialWho: string | null }) {
  const [who, setWho] = useState(initialWho ?? people[0]?.id ?? null);
  const first = (role: Role) => stocks.find((s) => s.role === role)?.id ?? null;
  const [pick, setPick] = useState<Record<Role, string | null>>(() => Object.fromEntries(ROLES.map((r) => [r, first(r)])) as Record<Role, string | null>);
  const [toast, setToast] = useState<{ text: string; ok: boolean; undo?: string; n: number } | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.undo ? 6000 : 3200);
    return () => clearTimeout(id);
  }, [toast]);
  const say = (text: string, ok = true, undo?: string) => setToast((t) => ({ text, ok, undo, n: (t?.n ?? 0) + 1 }));

  const person = people.find((p) => p.id === who) ?? null;
  const plate = useMemo(() => {
    if (!person) return null;
    const picks: Partial<Record<Role, StockLike>> = {};
    for (const role of ROLES) {
      const s = stocks.find((x) => x.id === pick[role]);
      if (s) picks[role] = s;
    }
    return composePlate(picks, person.target);
  }, [person, pick, stocks]);

  const eat = () => {
    if (!person || !plate) return;
    start(async () => {
      const r = await eatPlateAction(person.id, plate.parts.map((p) => ({ stockId: p.stockId, g: p.g })));
      say(r.message, r.ok, r.plateId);
    });
  };
  const undo = (plateId: string) =>
    start(async () => {
      const r = await undoPlateAction(plateId);
      say(r.message, r.ok);
    });

  return (
    <div className="grid gap-12 lg:grid-cols-12 lg:gap-6">
      <div className="grid content-start gap-10 lg:col-span-7">
        {ROLES.map((role) => {
          const list = stocks.filter((s) => s.role === role);
          return (
            <fieldset key={role} className="grid gap-3">
              <legend className="mb-3 text-h3 font-bold">{ROLE_PLURAL[role]}</legend>
              {list.length === 0 ? (
                <p className="text-small text-ink-2">Rien au frigo.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {[...list, null].map((s) => {
                    const on = (s?.id ?? null) === pick[role];
                    return (
                      <label key={s?.id ?? "none"} className={`flex min-h-tap cursor-pointer items-center gap-3 rounded-[8px] border p-3 ${on ? "border-accent bg-surface ring-1 ring-accent" : "border-line bg-surface hover:border-line-strong"}`}>
                        <input type="radio" name={role} className="sr-only" checked={on} onChange={() => setPick((p) => ({ ...p, [role]: s?.id ?? null }))} />
                        {s ? <FoodIllu food={s.food} item={s.label} size={36} className="shrink-0" /> : <Icon name="x" className="shrink-0 text-ink-3" />}
                        <span className="grid min-w-0 gap-0.5">
                          <span className="font-bold">{s ? s.label : `Sans ${ROLE_LABEL[role].toLowerCase()}`}</span>
                          {s && (
                            <span className="num text-small text-ink-2">
                              {s.leftG >= 1000 ? `${(s.leftG / 1000).toFixed(1).replace(".", ",")} kg` : `${s.leftG} g`}
                              {s.estimated ? " (estimé)" : ""} · {daysWord(s.daysLeft)}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>
          );
        })}
      </div>

      <aside className="grid content-start gap-6 lg:sticky lg:top-24 lg:col-span-5" aria-labelledby="assiette-titre">
        <div className="grid gap-4 rounded-[14px] border border-line-strong bg-surface p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="assiette-titre" className="text-h2">
              L’assiette
            </h2>
            {people.length > 1 && (
              <div role="radiogroup" aria-label="Pour qui" className="inline-flex gap-0.5 rounded-[8px] border border-line bg-surface-2 p-[3px]">
                {people.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-checked={p.id === who} onClick={() => setWho(p.id)} className={`inline-flex min-h-9 items-center rounded-[6px] px-3 text-[14px] font-bold ${p.id === who ? "bg-surface text-ink ring-1 ring-line-strong" : "text-ink-2 hover:text-ink"}`}>
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          {plate && plate.parts.length > 0 ? (
            <>
              <ul className="grid gap-3">
                {plate.parts.map((part) => {
                  const s = stocks.find((x) => x.id === part.stockId)!;
                  return (
                    <li key={part.stockId} className="flex items-center gap-3">
                      <FoodIllu food={s.food} item={s.label} size={32} className="shrink-0" />
                      <span className="min-w-0 flex-1">{part.label}</span>
                      <b className="num text-h3">{part.g} g</b>
                    </li>
                  );
                })}
              </ul>
              <p className="num flex flex-wrap items-center gap-3 border-t border-line pt-3 text-small text-ink-2">
                {plate.kcal != null ? (
                  <>
                    <span>
                      <b className="text-ink">{plate.kcal}</b> kcal · <b className="text-ink">{plate.protein}</b> g de protéines
                    </span>
                    {plate.fit === "ok" && <Pill tone="ok">Dans ton repère</Pill>}
                    {plate.fit === "court" && <Pill tone="warn">Un peu court : ajoute un féculent ou une protéine</Pill>}
                    {plate.fit === "riche" && <Pill tone="warn">Un peu riche : moins de sauce</Pill>}
                  </>
                ) : (
                  "Calories inconnues pour un des composants."
                )}
              </p>
              <Button variant="primary" block state={pending ? "loading" : "idle"} loadingLabel="Je note…" onClick={eat} icon="check">
                J’ai mangé ça
              </Button>
              <p className="text-small text-ink-2">Pèse ta protéine, le reste à l’œil. Réchauffe à 70 % au micro-ondes, couvert, avec une cuillère d’eau.</p>
            </>
          ) : (
            <p className="text-small text-ink-2">Choisis au moins un composant.</p>
          )}
        </div>
      </aside>

      {toast && (
        <ToastZone>
          <Toast
            key={toast.n}
            className="max-w-md"
            action={
              toast.undo ? (
                <Button variant="inverse" size="sm" onClick={() => undo(toast.undo!)}>
                  Annuler
                </Button>
              ) : undefined
            }
          >
            <span className="inline-flex items-center gap-2">
              {!toast.ok && <Icon name="alert" className="text-ko" />}
              {toast.text}
            </span>
          </Toast>
        </ToastZone>
      )}
    </div>
  );
}
