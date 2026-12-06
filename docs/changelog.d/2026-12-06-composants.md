## 2026-12-06 : composants à combiner, tournées courtes

- Composants : des fiches-protéines, féculents, légumes et sauces (champ `component` : rôle, rendement cuit, portion, familles de goût) cuites à part en petites quantités ; dix-huit dans la bibliothèque de base (`src/seed/composants/`). docs/composants.md.
- Compose ton assiette (`/assiette`) : un composant par rôle parmi ce qui est au frigo, les grammes calculés pour le repère de chacun (la protéine vise les protéines, le féculent les kcal), « J'ai mangé ça » au journal, annulable.
- Tournées (`/composants`) : le rythme (par défaut dimanche et mercredi), la prochaine tournée (composants variés, un seul braisé et le week-end, temps aux mains sous une heure), ses quantités pour les repas jusqu'à la suivante, « Cuisiner cette tournée » vers le Composer ; ce qui est au frigo (peser, « Fini »).
- Fin de session : un composant cuit devient un stock au frigo (`component_stocks`, `component_takes`, migration 0018), il ne passe pas par la pesée des plats.
- Accès depuis Nos plats et les Packs de la Semaine.
