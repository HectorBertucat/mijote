"use client";

// Le rythme des tournées : les jours (une tournée couvre jusqu'à la suivante) et combien de composants
// de chaque rôle. Enregistré d'un geste, la tournée proposée se recalcule.
import { useState, useTransition } from "react";
import { Button, Icon } from "@/components/ui";
import { ROLE_PLURAL, ROLES, type Role } from "@/lib/components/core";
import type { Rhythm } from "@/lib/components/store";
import { saveRhythmAction } from "@/app/assiette/actions";

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

export function RhythmForm({ initial }: { initial: Rhythm }) {
  const [r, setR] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const toggle = (d: number) => setR((x) => ({ ...x, days: x.days.includes(d) ? x.days.filter((y) => y !== d) : [...x.days, d] }));
  const bump = (role: Role, n: number) => setR((x) => ({ ...x, perRole: { ...x.perRole, [role]: Math.max(role === "proteine" ? 1 : 0, Math.min(3, x.perRole[role] + n)) } }));
  const save = () =>
    start(async () => {
      const res = await saveRhythmAction(r);
      setMsg({ ok: res.ok, text: res.message });
    });
  return (
    <div className="grid gap-6">
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-bold">Jours de tournée</legend>
        <div className="flex flex-wrap gap-2">
          {DAYS.map((label, d) => {
            const on = r.days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => toggle(d)} className={`min-h-tap min-w-12 rounded-[8px] border px-3 font-bold ${on ? "border-accent bg-accent text-on-accent" : "border-line bg-surface text-ink-2 hover:text-ink"}`}>
                {label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-bold">Par tournée</legend>
        <ul className="grid gap-2 sm:grid-cols-2">
          {ROLES.map((role) => (
            <li key={role} className="flex items-center justify-between gap-3 rounded-[8px] border border-line bg-surface px-3 py-2">
              <span>{ROLE_PLURAL[role]}</span>
              <span className="flex items-center gap-2">
                <Button size="sm" iconOnly icon="minus" aria-label={`Moins de ${ROLE_PLURAL[role].toLowerCase()}`} onClick={() => bump(role, -1)} />
                <b className="num w-4 text-center">{r.perRole[role]}</b>
                <Button size="sm" iconOnly icon="plus" aria-label={`Plus de ${ROLE_PLURAL[role].toLowerCase()}`} onClick={() => bump(role, 1)} />
              </span>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" state={pending ? "loading" : "idle"} loadingLabel="J’enregistre…" onClick={save}>
          Enregistrer le rythme
        </Button>
        {msg && (
          <span role="status" className="inline-flex items-center gap-2 text-small">
            <Icon name={msg.ok ? "check" : "alert"} size="s" className={msg.ok ? "text-accent" : "text-ko"} />
            {msg.text}
          </span>
        )}
      </div>
    </div>
  );
}
