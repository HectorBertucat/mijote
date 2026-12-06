# Les composants

Une autre façon de faire le batch, à côté des plats complets et des packs : on cuisine à part des **protéines, des féculents, des légumes et des sauces**, en petites quantités, en **deux ou trois tournées courtes** dans la semaine ; au repas, chacun **compose son assiette** avec ce qui est au frigo, et l'appli donne les grammes qui tiennent son repère. On mange ce dont on a envie, on ne passe jamais trois heures d'un coup.

Code : `src/lib/components/` (`core.ts` pur, `store.ts`), pages `/assiette` et `/composants`, tests `tests/composants.test.ts`.

## Une fiche-composant

Une recette ordinaire (étapes, ingrédients, planificateur, courses) avec un champ `component` :

```json
"component": { "role": "proteine", "cookedYield": 0.72, "pairs": ["curry", "caramel", "moutarde"] }
```

- `role` : `proteine`, `feculent`, `legume` ou `sauce` ;
- `cookedYield` : poids cuit ÷ poids cru des ingrédients pesés (poulet rôti 0,72, braisé 0,62-0,65, riz 2,5, pâtes 2,2, pommes de terre rôties 0,8, légumes rôtis 0,65-0,75) : les macros par gramme cuit en découlent ;
- `portionG` (facultatif) : la portion fixe d'un légume ou d'une sauce (150 g de légumes, 40 à 100 g de sauce selon qu'elle est concentrée ou qu'elle fait le plat) ;
- `pairs` : familles de goût, pour proposer des sauces qui vont avec les protéines.

La bibliothèque de base en a dix-huit (`src/seed/composants/`) : cuisses de poulet rôties, filets en gros morceaux, porc et bœuf braisés en cubes (sans saisie), boulettes et saucisses au four ; riz, pâtes, pommes de terre rôties ; carottes rôties, haricots verts, légumes du soleil rôtis ; sauces tikka, tomate, caramel au nuoc-mâm, crème-moutarde, chasseur, yaourt-herbes. Rien à désosser ni effilocher, le four et la cocotte font l'essentiel.

## L'assiette

`composePlate` (pur) prend un composant par rôle et le repère de la personne (Santé › Profil) :
- le légume et la sauce ont leur portion fixe (150 g, 60 g par défaut), bornée par ce qui reste ;
- la protéine vise le bas du repère de protéines plus un quart de l'écart (52-68 g → 56 g), moins ce qu'apportent les autres ; au moins 80 g ;
- le féculent remplit les kcal jusqu'à la cible (au plus 320 g cuits) ;
- trop riche (sauce à la crème, saucisses) : moins de féculent, puis moins de protéine, jamais sous le bas du repère ;
- arrondi à 5 g ; verdict « dans ton repère », « un peu court », « un peu riche ».

« J'ai mangé ça » : les grammes sortent de chaque stock, une ligne au journal de la personne (« Assiette : … »), annulable.

## Les stocks

Un composant cuit dans une session (comme n'importe quelle recette : Composer, courses, session) devient un **stock au frigo** à la fin de la session (`component_stocks`, migration 0018), estimé d'après le cru × rendement ; il ne passe pas par la pesée des plats. Ce qui reste = la dernière pesée − ce qui en est sorti (`component_takes`). On peut repeser ou dire « Fini ». Un stock vide, ou passé de plus de deux jours, se ferme seul.

Conservation (jour 1 = jour de cuisson) : 4 jours pour les protéines, le riz (refroidi en moins d'une heure, étalé), les pâtes, les légumes racines et la plupart des sauces ; 3 jours pour les pommes de terre, les courgettes et la crème-moutarde ; 14 jours pour la sauce caramel. Les braisés et les boulettes se congèlent : congeler la moitié dès la cuisson, c'est une tournée sans cuisiner.

## Les tournées

Le rythme (`/composants`, gardé dans `app_settings`, clé `components.rhythm`) : les jours des tournées (par défaut dimanche et mercredi), combien de composants de chaque rôle par tournée (2 protéines, 1 féculent, 2 légumes, 2 sauces), 2 repas par jour et par personne.

La prochaine tournée (`nextRound`) :
- couvre les repas jusqu'à la tournée suivante (dimanche → mercredi : 3 jours ; mercredi → dimanche : 4) ;
- choisit (`pickRound`) des composants autres que ceux des tournées précédentes (le plus récent coûte le plus), les recettes aimées d'abord, des sauces de la même famille de goût que les protéines ; **deux protéines de viandes différentes** (volaille, porc, bœuf…) et deux sauces de familles différentes ; à égalité, l'ordre change avec le jour de la tournée ; « Autre » sur un composant l'écarte (`/composants?sans=…`) ; **au plus un braisé long** (plus de 70 min), seulement le week-end (il tourne seul au four) ; le temps aux mains reste sous une heure quand c'est possible ;
- calcule (`planRound`) les quantités : les repas de chacun se partagent à parts égales entre les composants d'un rôle ; pour chacun, les grammes d'une assiette où il est choisi, plus 10 % de marge ; multiplicateur au 0,05 près ;
- signale un composant qui ne tient pas jusqu'à la tournée suivante (à congeler en partie).

« Cuisiner cette tournée » ouvre le Composer avec ces recettes et ces multiplicateurs : liste de courses et session comme d'habitude, le planificateur fait tourner le four et les foyers en parallèle.

Sources : component cooking (University of Kentucky), Budget Bytes (mix and match), Carla Lalli Music (Bon Appétit) ; conservation USDA/FSIS, ANSES, FSA (riz) ; rendements USDA ; braisage sans saisie et réchauffage (America's Test Kitchen).
