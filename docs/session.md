# Le planificateur de session

`src/lib/session/planner.ts` fait le plan d'une session (une à quatre recettes) avec l'équipement réel de la cuisine : la prep en bols, puis un fil d'étapes avec l'heure, le foyer et son niveau, ou le four et sa température. Tout est déterministe et testé ; l'IA n'y intervient pas. Ce document dit les règles ; les modules purs autour du planificateur les portent.

| Module | Ce qu'il calcule |
|---|---|
| `capacity.ts` | le volume que prend chaque étape dans son récipient, celui qu'offre un récipient, les cuissons de base, la surface du four |
| `attention.ts` | pour chaque moment d'une étape : mains, surveille ou libre, et les rappels |
| `containers.ts` | où attend chaque groupe d'ingrédients : au moment, dans quel bol ou boîte de la cuisine, sur une assiette |
| `text.ts` | le titre court et complet d'une étape, le détail à part ; le foyer du texte remis d'accord avec le foyer choisi |
| `audit.ts` | ce que le plan promet, vérifié de l'extérieur (tests, `pnpm plan:audit`) |

## Capacités réelles

Avant d'affecter un récipient, le planificateur calcule ce qu'il recevra au plus fort, quantités **mises à l'échelle** :
- un mijoté ou une sauce : les bols versés dans ce récipient depuis le début, l'eau écrite dans le texte (« + 540 ml d'eau », « eau à hauteur (environ 500 ml) »), le liquide d'un bol décrit en prep (« 2 cubes de bouillon dans 1,3 L d'eau ») ; à la dernière étape du récipient principal, ce qui a été saisi à la poêle avant et la viande hors bol ; tout compte pour 1 L par kilo, les feuilles 1,5 ;
- riz à l'absorption (1,5 fois son volume d'eau) : 3,8 L par kilo de riz cru au plus fort ;
- pâtes à grande eau : 8 L d'eau par kilo (2 L au moins) et 1,5 L par kilo ;
- légumes et œufs à l'eau : 2,5 L d'eau par kilo (1,5 L au moins) et 1,5 L par kilo.

Le récipient offre sa contenance (notée en réglages, sinon estimée d'après le fond et la hauteur) **remplie aux trois quarts quand ça bout, à 85 % pour un mijoté**. Exemple : 450 g de riz demandent 1,7 L, soit une casserole d'au moins 2,3 L ; la casserole de 2 L ne les reçoit jamais.

Si ça ne tient pas, dans l'ordre :
1. un récipient de rechange de la fiche qui tient, sinon le plus petit récipient de la cuisine qui va sur la plaque (et au four s'il le faut) et qui tient ; le plan dit pourquoi (« il faut environ 3,4 L, plus que n'en prend la grande casserole ») ;
2. pour une cuisson à l'eau, des fournées dans la même eau (la moitié, sortie à l'écumoire, puis l'autre) ;
3. sinon un avertissement clair (« environ 5 L dans le faitout, qui n'en prend que 4,5 L… ») : jamais un récipient trop petit en silence.

La poêle garde sa charge par fournée (500 g pour 28 cm). Au four, ce qui rôtit en une couche demande environ 1 cm² pour 1,5 g : le plan dit sur quelles plaques et quels plats l'étaler (les plaques du four comptent), ou prévient que la surface manque.

## Fournées à la quantité réelle

Une fiche écrit ses fournées pour sa quantité (« poulet en trois fournées de 400 g ») ; à ×3, elle saisit 3,6 kg. Avant de planifier, `batches.ts` (pur, `tests/session-fournees.test.ts`) récrit chaque étape qui saisit en fournées :
- la charge d'une fournée est celle de la fiche (ce qu'elle met par fournée, marinade comprise : à sa quantité, son compte fait foi) ; sans fournées écrites, celle du récipient (`maxBatchG` de la poêle, sinon environ 1,3 g par cm² de fond, bord ôté) ;
- le nombre : grammes saisis ÷ charge, arrondi au-dessus ; les grammes saisis sont ceux des bols que citent les sous-étapes des fournées (la crème versée après ne compte pas), sinon la viande hors bol ;
- les sous-étapes : la première et la dernière fournée gardent leur texte (la dernière porte souvent le déglaçage), celles du milieu se répètent, « un tiers du poulet » devient « ≈ 400 g du poulet (fournée 2 sur 9) » ; une saisie sans sous-étapes numérotées gagne « Fournées suivantes : … » ; la durée et le temps actif suivent ;
- le plan le dit dans ses décisions (« 9 fournées de ≈ 400 g au lieu des 3 de la fiche, 30 min de plus »).

Avant, la durée d'une étape restait celle de la fiche quelle que soit la quantité : une saisie de 3,6 kg annoncée en 18 min en prenait près d'une heure. `PLAN_VERSION` passe à 7.

## Bases communes

Une **cuisson de base** est une cuisson à l'eau dont les bols ne contiennent qu'un aliment de base (riz, pâtes, semoule, quinoa, boulgour, haricots verts, brocoli, petits pois), déduit de l'aliment (`food`) de la fiche. Elle ne retient pas sa recette (le riz se garde à part), seul le rangement l'attend.

Quand plusieurs recettes cuisent la même base de la même façon, le planificateur en fait **une seule cuisson** dans le récipient qui la tient, puis une sous-étape « Partage le riz : 1 kg cuit pour …, 1,1 kg cuit pour … » (poids cuit estimé : riz × 2,5, pâtes × 2,2…). Trop pour un récipient : le moins de cuissons possible (une recette entière par cuisson), dans les récipients les moins pris par ailleurs. Le plan le dit dans ses décisions.

Après la session, une base servie à part (le riz, les haricots verts, pas l'orzo cuit dans la sauce) n'est plus une part de chaque plat : elle va dans les **gros récipients du foyer** (Réglages › Cuisine › Gros récipients des bases), où chacun se sert à chaque repas (`src/lib/reserve/bases.ts`, docs/api-app.md § Bases). La fin de session dit combien de gros récipients remplir (« Le riz : ≈ 2,2 kg cuits, de quoi remplir 2 gros récipients (2 L) ») ; quand l'un se vide, Nos plats propose de le refaire, hors session.

## Bols de prep

Les lettres du plan (bol A, bol B…) restent celles des fiches. Chaque groupe trouve où attendre :
- **au moment** : rien à couper ni à mélanger, des choses qui se versent ou se pèsent (une boîte de pulpe, la crème, le riz rincé dans la passoire) ; à plusieurs, seulement dans un mijoté, une eau ou un four, pas dans une saisie. Pas de pesée en prep : l'étape les liste (« Pèse et verse : pulpe de tomate 800 g, concentré 30 g, miel 15 g ») ;
- **un bol ou une boîte** de l'inventaire de la cuisine (Réglages › Cuisine › Bols et boîtes) : le plus petit qui convient (rempli à 90 %), une boîte fermée pour la nuit au frigo, réutilisé dès qu'il se vide (rincé en 1 min) ; deux groupes qui entrent ensemble dans le récipient partagent un bol (jamais avec de la viande crue) ; trop gros pour un seul, deux bols ;
- faute de bol libre : une pesée attend le moment, des légumes coupés une **assiette**, un autre groupe se remplit quand un bol se vide (`fillAfter`, le plan le dit), sinon le plan dit combien de bols il manque.

## Attention

Chaque étape et chaque sous-étape portent un niveau d'attention :
- **mains** : la personne y est tout entière (saisir, égrener, peser, mettre en boîtes, ajouter un bol) ;
- **surveille** : on peut faire autre chose mais il faut revenir ; un rappel le dit (« Remue la sauce, gratte le fond » toutes les 5 min, « Remue » toutes les 2 min pour des oignons « de temps en temps », toutes les 3 min pour des pâtes ou un one-pot) ; une poêle vide qui préchauffe se pose (30 s aux mains) puis se surveille ;
- **libre** : attente pure (le four, l'eau qui chauffe couverte, le riz qui repose sans ouvrir).

Le temps « mains » d'une sous-étape longue sans attente est borné par le temps actif de la fiche. Le planificateur ne met **jamais deux moments « mains » en même temps** pour une personne, et à deux, une étape reste entière à une personne. Un geste court entre deux attentes (« Inverse les plats », 30 s) peut avancer ou reculer de 2 min, les attentes autour s'ajustent ; le dernier geste après une attente (sortir le plat, égrener) peut attendre 2 min, l'étape finit d'autant plus tard ; égoutter, jamais. `validatePlan` le vérifie (`hands_busy`, `person_busy`).

Une étape principale qui suit un à-côté (« Pendant que la sauce mijote : saisis le poulet ») l'attend : « Poulet dans la sauce » ne part qu'une fois le poulet saisi.

## Produits intermédiaires et prérequis

`products.ts` (pur, `tests/session-produits.test.ts`) dit ce que fait chaque étape et ce qu'elle reprend, sans rien de plus dans les fiches :
- **ce qu'elle fait** : une préparation que son texte nomme (« La sauce mijote », la béchamel, la bolognaise ; « la sauce au bœuf » si elle cuit une viande), sinon ce qu'elle saisit, rôtit ou cuit, la viande d'abord (« le poulet saisi », « les patates douces et le poulet rôtis », « le riz ») ; un mijoté qui continue, une poêle qui chauffe ou un assemblage au four ne font rien de nommable ; plusieurs étapes de suite dans le même récipient qui font la même chose (chauffer la poêle, saisir, déglacer) : le produit est celui de la dernière ;
- **ce qu'elle reprend** : le produit de la dernière étape d'avant que sa consigne nomme (« Poulet dans la sauce », « la viande » pour la dernière viande cuite), hors des incises de moment (« pendant que la sauce mijote », « dès que le riz est égoutté ») et hors de ses propres bols, sauf un bol déjà cuit plus tôt (« ajoute les champignons » du bol A) ; à la sous-étape qui le nomme.

Le planificateur en fait des dépendances : une étape attend la fin de ce qu'elle reprend ; reprise à une sous-étape, elle peut partir avant, du temps des sous-étapes d'avant. Il en tire les **prérequis** de chaque étape (`needs`) : ses dépendances de fin (produit repris, même récipient, même bol, toute la recette pour le rangement), le préchauffage pour l'étape qui enfourne d'emblée (pas pour un braisage qui commence sur le foyer), le geste glissé qui remplit un de ses bols. Les titres qui ne disent que le récipient disent d'abord l'action, d'après le produit (`actionTitle` : « Prépare la sauce : cocotte sur le grand foyer à 5 », « Saisis le poulet, pendant que la sauce mijote ») ; l'incise « pendant que… » tombe quand le plan ne la tient pas.

## Ce que le plan donne à l'interface

Champs ajoutés le 01/11/2026 (tous facultatifs : un plan enregistré avant reste lisible) :

| Où | Champ | Ce que c'est |
|---|---|---|
| `PlanStep` | `title`, `detail` | titre court et complet (jamais coupé dans une parenthèse), le reste du texte |
| | `attention` | `mains`, `surveille` ou `libre` pour l'étape dans l'ensemble |
| | `hands` | intervalles « mains » en minutes, même base que `startMin` |
| | `reminders` | `{ fromMin, untilMin, everyMin, text }`, minutes depuis le début de l'étape |
| | `ingredients` | `{ item, name, food, grams, units, qty, bowl, holder, recipeSlug, optional, phase }` : quantités mises à l'échelle, bol d'origine, sous-étape où il entre |
| | `base`, `shared` | cuisson de base (« riz ») et, partagée, la part de chaque recette `{ recipeSlug, bowl, rawG, cookedG, share }` |
| | `load` | `{ liters, usableL, mode }` : volume au plus fort et ce qu'offre le récipient |
| | `dishes` | au four : plaques et plats où étaler, surface demandée et offerte (cm²) |
| | `batches` | fournées (poêle, ou base à l'eau en plusieurs fois) |
| `StepPhase` | `attention`, `reminder` | par sous-étape |
| `PlanBowl` | `holder`, `container`, `containerLabel`, `with`, `fillAfter`, `liters` | où attend le groupe (`moment`, `bol`, `boite`, `assiette`), quel contenant, partagé avec qui, rempli quand quel bol se vide |
| `PlanBowlItem` | `grams`, `units` | quantités en nombres |
| | `makes`, `uses`, `needs` | ce que fait l'étape ; ce qu'elle reprend `{ stepId, name, word, where, phase, inPlace }` ; les étapes à finir avant (ajoutés le 01/11/2026, `PLAN_VERSION` 6) |
| `SessionPlan` | `containers` | `{ used, peak, owned, moment, plates, missing, storage }` : bols sortis, au plus fort, de la cuisine, au moment, sur assiette, manquants, boîtes de conservation |

Les gestes de pesée (« Pèse et verse : … ») donnent maintenant les quantités. `PLAN_VERSION` passe à 5, puis à 6 avec les produits et les prérequis : les sessions ouvertes refont leur plan au réimport.

## Ce que l'écran en fait

`src/lib/session/guide.ts` (pur, `tests/session-moteur-ecran.test.ts`) lit ces champs ; un plan d'avant qui ne les porte pas reste lisible (texte découpé, attention devinée, bols de l'étape) :
- `stepHead` (`text.ts`) : `title` et `detail`, sinon la première phrase du texte ;
- `takeOf` : les bols à prendre avec leur contenant, ce qui se pèse au moment (un même aliment de plusieurs recettes en une ligne, la part de chacune), le placard ; `takeAt` : ce qui entre à la sous-étape en cours ;
- `prepBowls` (`flow.ts`) n'attend jamais un groupe `moment` ;
- `attentionOf`, `remindersOf`, `attentionHint` : l'attention et les rappels de la sous-étape, ou de l'attente qui finit l'étape (la même règle que le planificateur, `waitAttention`) ;
- `shareOf`, `sharedBases` : la part cuite de chaque recette d'une cuisson commune ; en fin de session, la base commune se pèse une fois et `splitShared` (`src/lib/boxes/core.ts`) donne à chaque recette sa part, à 5 g près ;
- `batchesLabel`, `containerNote`, `missingText` : fournées, bols qui manquent, ordre de remplissage, groupes du moment.
- `needsLeft`, `isReady`, `nextTodo` (`state.ts`) : les prérequis pas finis d'une étape, et s'il suffit de les clore (lancés, il ne reste qu'à attendre) ; la prochaine étape est la première prête du plan. `upNext` : la vraie suite d'une étape, celle que l'écran montrera une fois finie ;
- `mainAction`, `startEvents`, `closeEvents` : commencer clôt les prérequis qui tournent encore (« Le four est chaud ? Arrêter le préchauffage et enfourner ») avec `early` et `by` dans le journal ; le retour (`undoFor`) les rouvre et relance leur minuteur ; `measureSession` n'apprend rien d'une étape close d'avance ; « Commencer quand même » si ce qu'elle reprend n'existe pas ;
- `finishNowEvents` : terminer un minuteur maintenant (sa sous-étape, ou l'étape en attente) ; arrêter n'écrit que `timer_done` ;
- `sheet.ts` : `productLines` (ce qu'une étape reprend, d'où, prêt ou non), `richParts` (le mot d'un produit en pastille), `recipeSheet` (la fenêtre d'une recette : ses ingrédients de la session, sa part d'une cuisson commune, ses étapes adaptées et leur état).

## Audit

`pnpm plan:audit` planifie toutes les paires dans trois cuisines fictives (standard, petite, grande) et tous les triplets dans la cuisine standard (`--tout` : dans chaque cuisine), seul et à deux, et vérifie avec `auditPlan` : aucune étape avant ses prérequis ni avant ce qu'elle reprend, aucun récipient trop petit en silence, pas plus de bols que l'inventaire (ou le plan le dit), bases regroupées, quantités sur chaque étape qui prend des bols, jamais deux tâches « mains » à la fois, aucune erreur. `--paires` affiche l'ancien tableau (durée face à la borne basse). Les tests de paires (`tests/planner-pairs.ts`) passent chaque paire à `auditPlan`.
