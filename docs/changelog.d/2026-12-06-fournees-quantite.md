## 2026-12-06 : les fournées suivent la quantité de la session

- Session : une étape qui saisit en fournées est récrite pour la quantité réelle (`src/lib/session/batches.ts`). À ×3, le butter chicken passe de 3 à 9 fournées de ≈ 400 g, et son étape de 18 à environ 48 min ; la charge d'une fournée est celle de la fiche, sinon celle du récipient (poêle, ou fond de la cocotte). Le plan le dit dans ses décisions. `PLAN_VERSION` 7.
- Avant, la durée d'une étape restait celle de la fiche quelle que soit la quantité : les grosses sessions étaient annoncées bien plus courtes qu'elles ne l'étaient.
- Tests : la base modèle de la démo se vérifie un jeudi fixe (le dimanche, ses plats sont presque tous mangés) ; `tourView` prend l'heure en paramètre.
- Commande : `pnpm plan:volume` planifie chaque recette à une quantité donnée (14 portions par défaut, `--db` pour une base) et vérifie fournées et durées.
