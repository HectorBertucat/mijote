// Schéma de référence : docs/schema.md. Ids en texte, dates ISO 8601 UTC,
// quantités en grammes (1 ml = 1 g sauf indication), prix en euros.
import { sql } from "drizzle-orm";
import type { IngredientYield } from "@/lib/nutrition/compute";
import type { Program } from "@/lib/training/program";
import type { ReserveGroup } from "@/lib/reserve/core";
import type { ServeDecl } from "@/lib/reserve/groups";
import type { ComponentDecl } from "@/lib/components/core";
import { sqliteTable, text, integer, real, blob, primaryKey, index, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
const json = <T>(name: string) => text(name, { mode: "json" }).$type<T>();

// ─── 1. Personnes, préférences, équipement ───

export const people = sqliteTable("people", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  portionUnits: integer("portion_units").notNull(),
  notes: text("notes"),
  rank: integer("rank").notNull().default(0), // ordre dans le foyer (mise en route)
  // Santé (migration 0012) : de quoi estimer la dépense de départ et fixer les cibles.
  sex: text("sex", { enum: ["m", "f"] }),
  birthDate: text("birth_date"), // AAAA-MM-JJ
  heightCm: real("height_cm"),
  activity: text("activity", { enum: ["sedentary", "light", "moderate", "active", "very_active"] }),
  goal: text("goal", { enum: ["lose", "maintain", "gain", "recomp"] }),
  ratePct: real("rate_pct"), // % du poids par semaine, négatif pour perdre
  proteinGPerKg: real("protein_g_per_kg"),
  proteinG: real("protein_g"), // cible fixe en grammes, prime sur g/kg
  // Objectifs (migration 0016) : posés depuis le profil ou proposés par le coach puis vérifiés en code.
  targetWeightKg: real("target_weight_kg"),
  targetDate: text("target_date"), // AAAA-MM-JJ, souhaitée ; l'échéance réaliste se calcule du rythme
  sportPlan: json<{ kind: string; perWeek: number; minutes: number }[]>("sport_plan"),
  constraints: text("constraints"), // ce que la personne peut faire : matériel, temps, douleurs, goûts
  // Portions (migration 0020) : ce que la personne mange par jour hors des repas du batch
  // (petit-déjeuner, en-cas), pour tirer la part d'un repas de sa cible du jour ; et la date
  // à laquelle elle a fini sa mise en route (écran /sante/demarrer).
  outsideKcal: real("outside_kcal"),
  outsideProteinG: real("outside_protein_g"),
  setupDoneAt: text("setup_done_at"),
  // Repère fixe d'un repas (kcal et protéines), choisi par la personne. Il ne sert qu'en mode fixe
  // (meal_ref_auto faux) ; en mode automatique, il reste le point de départ du premier pas.
  fixedMealRef: json<{ kcalMin: number; kcalMax: number; proteinMin: number; proteinMax: number }>("fixed_meal_ref"),
  // Repère automatique (migration 0014) : le repère d'un repas suit la cible de la semaine, moins le hors
  // batch, borné et d'un pas limité (src/lib/eaters/core.ts, autoMealRef). Faux : le repère fixe.
  mealRefAuto: integer("meal_ref_auto", { mode: "boolean" }).notNull().default(true),
  // Rythme guidé des séances de sport (src/lib/training/live.ts, GuideOpts) : mode automatique, secondes de
  // mise en place et de changement d'exercice. Null : les réglages par défaut.
  trainingGuide: json<{ auto: boolean; lead: number; change: number }>("training_guide"),
});

export const preferences = sqliteTable("preferences", {
  id: text("id").primaryKey(),
  personId: text("person_id").references(() => people.id),
  kind: text("kind", { enum: ["like", "dislike", "avoid_task", "rule"] }).notNull(),
  text: text("text").notNull(),
  tags: json<string[]>("tags").notNull().default(sql`'[]'`),
});

export const equipment = sqliteTable("equipment", {
  id: text("id").primaryKey(),
  // « container » (migration 0009) : bols, boîtes de prep et de conservation (src/lib/kitchen/presets.ts).
  kind: text("kind", { enum: ["hob", "oven", "pan", "pot", "dish", "appliance", "utensil", "container"] }).notNull(),
  name: text("name").notNull(),
  dimsJson: json<Record<string, number | string>>("dims_json"),
  capacityL: real("capacity_l"),
  maxBatchG: integer("max_batch_g"),
  count: integer("count").notNull().default(1),
  notes: text("notes"),
  // false = pas dans cette cuisine : la ligne existe pour les recettes qui la citent (src/lib/kitchen).
  owned: integer("owned", { mode: "boolean" }).notNull().default(true),
});

export const equipmentFit = sqliteTable(
  "equipment_fit",
  {
    equipmentId: text("equipment_id").notNull().references(() => equipment.id),
    hobId: text("hob_id").notNull().references(() => equipment.id),
    // false = possible mais pas idéal (ex. Poêle sur le foyer moyen)
    preferred: integer("preferred", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.equipmentId, t.hobId] })]
);

// ─── 2. Recettes, notes, planning, sessions ───

export const recipes = sqliteTable("recipes", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  servingsUnits: integer("servings_units").notNull(),
  tags: json<string[]>("tags").notNull().default(sql`'[]'`),
  fridgeDays: integer("fridge_days"),
  freezerOk: integer("freezer_ok", { mode: "boolean" }).notNull().default(false),
  kcalUnit: real("kcal_unit"),
  proteinUnit: real("protein_unit"),
  // Macros par unité, calculées depuis les ingrédients (src/lib/nutrition), migration 0002
  carbsUnit: real("carbs_unit"),
  fatUnit: real("fat_unit"),
  fiberUnit: real("fiber_unit"),
  nutritionCoverage: real("nutrition_coverage"), // 0 à 1 : part des ingrédients pris en compte
  fixtureHash: text("fixture_hash"), // empreinte du fichier src/seed/recipes importé (migration 0005)
  status: text("status", { enum: ["liked", "to_try", "archived"] }).notNull().default("to_try"),
  source: text("source"),
  // Écart au schéma : conseils transverses (Poêle, conservation) en markdown court.
  tips: text("tips"),
  // Variante : la recette d'origine (toujours la racine, jamais une variante), migration 0011.
  parentId: text("parent_id").references((): AnySQLiteColumn => recipes.id, { onDelete: "set null" }),
  // Migration 0011 : groupes servis séparément déclarés par la fiche (sinon déduits, src/lib/reserve/groups.ts).
  serveJson: json<ServeDecl[]>("serve_json"),
  // Migration 0018 : une fiche-composant (protéine, féculent, légume, sauce) et son rendement (src/lib/components).
  componentJson: json<ComponentDecl>("component_json"),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
});

export const recipeIngredients = sqliteTable(
  "recipe_ingredients",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    lineRaw: text("line_raw").notNull(), // envoyée telle quelle à chronocatalog /resolve
    item: text("item").notNull(),
    grams: real("grams"),
    units: real("units"), // œufs, gousses… quand le poids n'a pas de sens
    group: text("group"), // bol (lettre) de la prep
    optional: integer("optional", { mode: "boolean" }).notNull().default(false),
    pantry: integer("pantry", { mode: "boolean" }).notNull().default(false), // placard, à vérifier chez soi
    side: integer("side", { mode: "boolean" }).notNull().default(false), // garniture cuite à part (riz, semoule), migration 0003
    foodId: text("food_id"), // table nutritionnelle (src/lib/nutrition/foods.ts)
    // Rendement : part du paquet utilisée, parure retirée, gras resté dans la poêle (migration 0006)
    yield: json<IngredientYield>("yield"),
  },
  (t) => [index("idx_recipe_ingredients_recipe").on(t.recipeId)]
);

export const recipeSteps = sqliteTable(
  "recipe_steps",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
    order: integer("order").notNull(),
    kind: text("kind", { enum: ["prep", "sear", "braise", "boil", "bake", "rest", "cool"] }).notNull(),
    text: text("text").notNull(),
    durationMin: real("duration_min"),
    activeMin: real("active_min"),
    equipmentKind: text("equipment_kind", { enum: ["hob", "oven", "pan", "pot", "dish", "appliance", "utensil"] }),
    equipmentId: text("equipment_id").references(() => equipment.id),
    equipmentAlt: json<string[]>("equipment_alt"), // récipients de rechange (le planificateur choisit)
    hobLevel: integer("hob_level"),
    ovenTemp: integer("oven_temp"),
    bowlRefs: json<string[]>("bowl_refs").notNull().default(sql`'[]'`),
    cue: text("cue"), // signe visuel ou sonore qui dit que c'est prêt
    phases: json<{ text: string; min: number; hobLevel?: number | null; batch?: number | null; wait?: boolean | null }[]>("phases"), // sous-étapes chronométrées
  },
  (t) => [index("idx_recipe_steps_recipe").on(t.recipeId)]
);

export const recipeNotes = sqliteTable(
  "recipe_notes",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
    personId: text("person_id").references(() => people.id),
    category: text("category", {
      enum: ["taste", "prep", "painful_ingredient", "storage", "reheat", "other"],
    }).notNull(),
    text: text("text").notNull(),
    rating: integer("rating"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("idx_recipe_notes_recipe").on(t.recipeId)]
);

export const weekPlans = sqliteTable("week_plans", {
  id: text("id").primaryKey(),
  // Premier jour de la période (un lundi pour une semaine classique, n'importe quel jour sinon).
  weekStart: text("week_start").notNull().unique(),
  notes: text("notes"),
  // Migration 0002 : nombre de jours de la période (7 = une semaine, 14 au plus, src/lib/week/period.ts).
  days: integer("days").notNull().default(7),
  // Migration 0012 : repas sans plat ignorés par l'accueil (leur nombre au moment d'ignorer ; NULL = avertir).
  // Un repas de plus sans plat fait revenir l'avertissement (src/lib/home/next.ts, coverIgnored).
  missingIgnored: integer("missing_ignored"),
});

export const mealSlots = sqliteTable(
  "meal_slots",
  {
    id: text("id").primaryKey(),
    weekPlanId: text("week_plan_id").notNull().references(() => weekPlans.id, { onDelete: "cascade" }),
    day: integer("day").notNull(), // 0 = premier jour de la période (week_plans.week_start)
    meal: text("meal", { enum: ["lunch", "dinner"] }).notNull(),
    personId: text("person_id").notNull().references(() => people.id),
    place: text("place", { enum: ["home", "office", "away"] }).notNull(),
    recipeId: text("recipe_id").references(() => recipes.id),
    // Migration 0020 : unités servies à ce repas, tirées de la cible de la personne et des
    // macros de la recette (src/lib/eaters). NULL = sa part de base (people.portion_units).
    units: real("units"),
  },
  (t) => [uniqueIndex("uq_meal_slot").on(t.weekPlanId, t.day, t.meal, t.personId)]
);

// Migration 0009 (semaine2) : recettes retenues pour la semaine, avec leur multiplicateur
// d'unités cuites (factor × servings_units) et les grammes ajoutés à un ingrédient pour
// finir un paquet entamé (extras : recipe_ingredient_id → grammes en plus, pour toute la cuisson).
export const weekRecipes = sqliteTable(
  "week_recipes",
  {
    id: text("id").primaryKey(),
    weekPlanId: text("week_plan_id").notNull().references(() => weekPlans.id, { onDelete: "cascade" }),
    recipeId: text("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
    factor: real("factor").notNull().default(1),
    extras: json<Record<string, number>>("extras").notNull().default(sql`'{}'`),
    position: integer("position").notNull().default(0),
  },
  (t) => [uniqueIndex("uq_week_recipe").on(t.weekPlanId, t.recipeId)]
);

export const cookSessions = sqliteTable("cook_sessions", {
  id: text("id").primaryKey(),
  weekPlanId: text("week_plan_id").references(() => weekPlans.id),
  startedAt: text("started_at"),
  endedAt: text("ended_at"),
  planJson: json<unknown>("plan_json"),
  status: text("status", { enum: ["planned", "prep", "fridge", "cooking", "done", "abandoned"] }).notNull().default("planned"),
  // Migration 0006 : mode de la session (seul, à deux, prep la veille). Le plan le porte aussi.
  mode: text("mode", { enum: ["solo", "duo", "veille"] }).notNull().default("solo"),
  // Migration 0003 : session créée depuis une liste de courses validée (ingrédients commandés).
  shoppingListId: text("shopping_list_id").references((): AnySQLiteColumn => shoppingLists.id),
  // Migration 0016 : session test (pour montrer l'appli) : hors bandeau si une vraie tourne, durées non apprises.
  test: integer("test", { mode: "boolean" }).notNull().default(false),
});

export const cookEvents = sqliteTable(
  "cook_events",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull().references(() => cookSessions.id, { onDelete: "cascade" }),
    at: text("at").notNull().default(now),
    kind: text("kind", {
      enum: ["step_start", "step_done", "bowl_ready", "timer_start", "timer_done", "timer_pause", "timer_resume", "note"],
    }).notNull(),
    ref: text("ref"),
    payloadJson: json<unknown>("payload_json"),
  },
  (t) => [index("idx_cook_events_session").on(t.sessionId, t.at)]
);

// Migration 0008 : durées réelles mesurées dans le journal d'une session terminée
// (src/lib/session/durations.ts). Réécrites quand la session repasse « terminée ».
export const durationSamples = sqliteTable(
  "duration_samples",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull().references(() => cookSessions.id, { onDelete: "cascade" }),
    at: text("at").notNull(),
    kind: text("kind", { enum: ["gesture", "weigh", "step"] }).notNull(),
    key: text("key").notNull(), // cut:oignon, other:<slug>-2, weigh, step:<slug>#4
    ref: text("ref").notNull(), // tâche, bol ou étape du plan
    label: text("label").notNull(),
    grams: real("grams"),
    units: real("units"),
    estMin: real("est_min").notNull(), // référence (avant correction)
    plannedMin: real("planned_min").notNull(),
    realMin: real("real_min").notNull(),
    weight: real("weight").notNull().default(1), // < 1 : part d'un bol coché
    via: text("via"),
  },
  (t) => [index("idx_duration_samples_key").on(t.key), index("idx_duration_samples_session").on(t.sessionId)]
);

export const timers = sqliteTable("timers", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull().references(() => cookSessions.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  stepRef: text("step_ref"),
  endsAt: text("ends_at").notNull(),
  doneAt: text("done_at"),
});

// Migration 0011 : la réserve d'une marmite cuite (src/lib/reserve). Les groupes servis séparément
// (plat, riz, haricots verts), chacun avec sa dernière pesée (grammes, instant, kcal et protéines par
// gramme) ; ce qui reste dans le grand récipient = la pesée − ce qui en est sorti depuis (portions
// mangées, boîtes faites). counts : portions de chacun en tout (mangées comprises).
export const reserves = sqliteTable(
  "reserves",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").references(() => cookSessions.id, { onDelete: "set null" }),
    recipeId: text("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    cookedOn: text("cooked_on").notNull(), // YYYY-MM-DD
    fridgeDays: integer("fridge_days").notNull(),
    freezerOk: integer("freezer_ok", { mode: "boolean" }).notNull().default(false),
    cookedUnits: real("cooked_units"), // unités cuites (fiche × multiplicateur)
    kcalUnit: real("kcal_unit"), // kcal d'une unité de la marmite, pour la part visée de chacun
    proteinUnit: real("protein_unit"),
    groups: json<ReserveGroup[]>("groups").notNull().default(sql`'[]'`),
    counts: json<Record<string, number>>("counts").notNull().default(sql`'{}'`),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    closedAt: text("closed_at"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (t) => [index("idx_reserves_status").on(t.status), index("idx_reserves_session").on(t.sessionId, t.recipeId)]
);

// Migration 0003 : les boîtes du frigo et du congélateur, rangées en fin de session (src/lib/boxes).
// Grammes et macros figés au rangement ; une boîte mangée garde la ligne du journal qu'elle a écrite.
export const mealBoxes = sqliteTable(
  "meal_boxes",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").references(() => cookSessions.id, { onDelete: "set null" }),
    recipeId: text("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
    name: text("name").notNull(), // nom de la recette au rangement
    personId: text("person_id").references(() => people.id, { onDelete: "set null" }), // pour qui ; null = n'importe qui
    grams: real("grams"), // plat, null si la marmite n'a pas été pesée
    sideGrams: real("side_grams"), // garniture à part (riz, semoule)
    sideLabel: text("side_label"),
    kcal: real("kcal"),
    proteinG: real("protein_g"),
    cookedOn: text("cooked_on").notNull(), // YYYY-MM-DD
    plannedFor: text("planned_for"), // repas prévu par la Semaine (YYYY-MM-DD), null = marge
    plannedMeal: text("planned_meal", { enum: ["lunch", "dinner"] }),
    place: text("place", { enum: ["fridge", "freezer"] }).notNull(),
    fridgeDays: integer("fridge_days").notNull(), // jours au frigo de la recette, au rangement
    frozenOn: text("frozen_on"),
    thawedOn: text("thawed_on"),
    status: text("status", { enum: ["stock", "eaten", "thrown"] }).notNull().default("stock"),
    closedAt: text("closed_at"),
    eatenBy: text("eaten_by").references(() => people.id, { onDelete: "set null" }),
    foodLogId: text("food_log_id"),
    createdAt: text("created_at").notNull().default(now),
    // Migration 0011 : une boîte est une portion rangée de la réserve ; ses grammes par groupe.
    reserveId: text("reserve_id").references(() => reserves.id, { onDelete: "set null" }),
    portion: json<Record<string, number>>("portion_json"),
  },
  (t) => [index("idx_meal_boxes_status").on(t.status, t.place), index("idx_meal_boxes_session").on(t.sessionId, t.recipeId)]
);

// Migration 0011 : une portion mangée d'une réserve (dans le grand récipient ou une boîte), avec la
// ligne du journal qu'elle a écrite. Annuler la supprime : ses grammes reviennent dans la réserve.
export const reserveServings = sqliteTable(
  "reserve_servings",
  {
    id: text("id").primaryKey(),
    reserveId: text("reserve_id").notNull().references(() => reserves.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull().references(() => people.id),
    at: text("at").notNull(), // instant ISO
    date: text("date").notNull(), // jour de Paris du journal
    meal: text("meal", { enum: ["breakfast", "lunch", "dinner", "snack"] }).notNull(),
    source: text("source", { enum: ["recipient", "boite"] }).notNull(),
    boxId: text("box_id").references(() => mealBoxes.id, { onDelete: "set null" }),
    grams: json<Record<string, number>>("grams").notNull().default(sql`'{}'`),
    kcal: real("kcal").notNull(),
    proteinG: real("protein_g").notNull().default(0),
    foodLogId: text("food_log_id"),
  },
  (t) => [index("idx_reserve_servings_reserve").on(t.reserveId, t.at), index("idx_reserve_servings_person").on(t.personId, t.at), index("idx_reserve_servings_log").on(t.foodLogId)]
);

// Migration 0015 : les bases du foyer (src/lib/reserve/bases.ts) : un gros récipient de riz, de haricots
// verts… cuit à part, où chacun se sert. Un stock par base et par session (parts : les grammes de chaque
// plat, réserve par réserve), ou par cuisson « Refaire » (session_id nul). Ce qui reste = la dernière
// pesée − ce qui en est sorti depuis (les portions des plats qui la prennent, premier cuit, premier servi).
export const baseStocks = sqliteTable(
  "base_stocks",
  {
    id: text("id").primaryKey(),
    family: text("family").notNull(), // riz, haricots-verts… (BASE_FAMILIES)
    label: text("label").notNull(),
    sessionId: text("session_id").references(() => cookSessions.id, { onDelete: "set null" }),
    cookedOn: text("cooked_on").notNull(), // YYYY-MM-DD
    fridgeDays: integer("fridge_days").notNull(),
    cookedG: real("cooked_g").notNull(), // grammes cuits au départ
    g: real("g").notNull(), // dernière pesée
    at: text("at").notNull(), // instant ISO de la dernière pesée
    estimated: integer("estimated", { mode: "boolean" }).notNull().default(true),
    weighed: integer("weighed", { mode: "boolean" }).notNull().default(false), // pesé à part : les parts ne la refont plus
    parts: json<Record<string, { g: number; estimated: boolean }>>("parts_json").notNull().default(sql`'{}'`),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    closedAt: text("closed_at"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (t) => [index("idx_base_stocks_family").on(t.family, t.status), index("idx_base_stocks_session").on(t.sessionId)]
);

// Migration 0018 : les composants cuits à part (src/lib/components) : un stock par fiche-composant et
// par cuisson (session ou « Refaire »). Ce qui reste = la dernière pesée − ce qui en est sorti depuis.
export const componentStocks = sqliteTable(
  "component_stocks",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
    slug: text("slug").notNull(),
    role: text("role", { enum: ["proteine", "feculent", "legume", "sauce"] }).notNull(),
    label: text("label").notNull(),
    sessionId: text("session_id").references(() => cookSessions.id, { onDelete: "set null" }),
    cookedOn: text("cooked_on").notNull(), // YYYY-MM-DD
    fridgeDays: integer("fridge_days").notNull(),
    freezerOk: integer("freezer_ok", { mode: "boolean" }).notNull().default(false),
    cookedG: real("cooked_g").notNull(), // grammes cuits au départ
    g: real("g").notNull(), // dernière pesée
    at: text("at").notNull(), // instant ISO de la dernière pesée
    estimated: integer("estimated", { mode: "boolean" }).notNull().default(true),
    kcalG: real("kcal_g"), // kcal par gramme cuit
    proteinG: real("protein_g"),
    portionG: real("portion_g"),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    closedAt: text("closed_at"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (t) => [index("idx_component_stocks_status").on(t.status, t.role), index("idx_component_stocks_session").on(t.sessionId)]
);

/** Ce qu'une personne s'est servi d'un composant (une assiette = plusieurs lignes, même `plate_id`). */
export const componentTakes = sqliteTable(
  "component_takes",
  {
    id: text("id").primaryKey(),
    stockId: text("stock_id").notNull().references(() => componentStocks.id, { onDelete: "cascade" }),
    plateId: text("plate_id").notNull(),
    personId: text("person_id").notNull().references(() => people.id),
    at: text("at").notNull(),
    date: text("date").notNull(),
    meal: text("meal", { enum: ["breakfast", "lunch", "dinner", "snack"] }).notNull(),
    grams: real("grams").notNull(),
    kcal: real("kcal").notNull().default(0),
    proteinG: real("protein_g").notNull().default(0),
    foodLogId: text("food_log_id"),
  },
  (t) => [index("idx_component_takes_stock").on(t.stockId, t.at), index("idx_component_takes_plate").on(t.plateId), index("idx_component_takes_person").on(t.personId, t.at)]
);

// ─── 3. Courses, achats, coûts ───

export const shoppingLists = sqliteTable("shopping_lists", {
  id: text("id").primaryKey(),
  weekPlanId: text("week_plan_id").references(() => weekPlans.id),
  createdAt: text("created_at").notNull().default(now),
  status: text("status", { enum: ["draft", "checked", "ordered", "paid"] }).notNull().default("draft"),
  title: text("title"),
  recipeSlugs: json<string[]>("recipe_slugs").notNull().default(sql`'[]'`),
  // Migration 0003 (couts) : progression de la création (les /resolve tournent en tâche de fond)
  // et date de validation de la commande.
  buildDone: integer("build_done"),
  buildTotal: integer("build_total"),
  buildError: text("build_error"),
  orderedAt: text("ordered_at"),
  // Migration 0009 (semaine2) : multiplicateur d'unités par recette (slug → facteur) et grammes
  // ajoutés pour finir un paquet (recipe_ingredient_id → grammes), tels qu'à la création.
  recipeScales: json<Record<string, number>>("recipe_scales").notNull().default(sql`'{}'`),
  recipeExtras: json<Record<string, number>>("recipe_extras").notNull().default(sql`'{}'`),
  // Migration 0016 : liste archivée (rangée sous « Archivées » sur /courses, restaurable).
  archivedAt: text("archived_at"),
  // Migration 0021 (drive) : envoi au vrai panier Chronodrive (tâche du worker de chronocatalog,
  // POST /api/v1/account/jobs) et relecture de la commande passée (prix réellement payés).
  driveJobId: text("drive_job_id"),
  driveStatus: text("drive_status", { enum: ["pending", "done", "failed"] }),
  driveAt: text("drive_at"),
  driveError: text("drive_error"),
  driveSummary: json<Record<string, number>>("drive_summary"),
  orderJobId: text("order_job_id"),
  orderStatus: text("order_status", { enum: ["pending", "done", "failed"] }),
  orderError: text("order_error"),
  chronoOrderId: text("chrono_order_id"),
  orderImportedAt: text("order_imported_at"),
});

export const shoppingItems = sqliteTable(
  "shopping_items",
  {
    id: text("id").primaryKey(),
    listId: text("list_id").notNull().references(() => shoppingLists.id, { onDelete: "cascade" }),
    item: text("item").notNull(),
    needG: real("need_g"),
    recipeIds: json<string[]>("recipe_ids").notNull().default(sql`'[]'`),
    chronoProductId: text("chrono_product_id"),
    packs: integer("packs"),
    unitPrice: real("unit_price"),
    checkedAt: text("checked_at"),
    availabilityJson: json<unknown>("availability_json"),
    state: text("state", { enum: ["ok", "warn", "ko"] }),
    aisle: text("aisle"),
    // Ajouts (migration 0001) : de quoi afficher et copier la ligne sans rappeler chronocatalog.
    line: text("line"), // ligne envoyée à /resolve
    productJson: json<unknown>("product_json"),
    alternativesJson: json<unknown[]>("alternatives_json"),
    warnings: json<string[]>("warnings").notNull().default(sql`'[]'`),
    totalPrice: real("total_price"),
    pantry: integer("pantry", { mode: "boolean" }).notNull().default(false),
    position: integer("position").notNull().default(0),
    // Migration 0003 (couts) : coché « dans le panier », et suivi d'une vérification en direct.
    inCartAt: text("in_cart_at"),
    liveRequestId: text("live_request_id"),
    liveStatus: text("live_status"), // pending | done | failed | skipped | fresh
    liveAskedAt: text("live_asked_at"),
    // Migration 0010 (produits) : clé de l'ingrédient générique (ingredient_products.key) et scope
    // du réglage qui a servi (« all », ou le recipe_ingredient_id d'un réglage propre au plat).
    assocKey: text("assoc_key"),
    assocScope: text("assoc_scope"),
    // Migration 0021 (drive) : id Chronodrive (« P123 ») et ce que le panier en a dit
    // (added | already | partial | unavailable | failed | skipped), quantité réellement dans le panier.
    chronoId: text("chrono_id"),
    driveOutcome: text("drive_outcome"),
    driveQty: integer("drive_qty"),
  },
  (t) => [index("idx_shopping_items_list").on(t.listId)]
);

// Quelle ligne de recette chaque ligne de courses couvre (migration 0003). Garde le lien
// jusqu'à l'achat : la session de cuisine sait quel produit a été commandé pour quel ingrédient.
// recipe_ingredient_id passe à null si la recette est réimportée ; recipe_id et line_raw restent.
export const shoppingItemSources = sqliteTable(
  "shopping_item_sources",
  {
    id: text("id").primaryKey(),
    itemId: text("item_id").notNull().references(() => shoppingItems.id, { onDelete: "cascade" }),
    recipeIngredientId: text("recipe_ingredient_id").references(() => recipeIngredients.id, { onDelete: "set null" }),
    recipeId: text("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
    lineRaw: text("line_raw").notNull(),
    grams: real("grams"),
    units: real("units"),
  },
  (t) => [index("idx_item_sources_item").on(t.itemId), index("idx_item_sources_recipe").on(t.recipeId)]
);

export const purchases = sqliteTable("purchases", {
  id: text("id").primaryKey(),
  listId: text("list_id").references(() => shoppingLists.id),
  chronoProductId: text("chrono_product_id"),
  name: text("name").notNull(),
  boughtAt: text("bought_at").notNull(),
  packs: integer("packs").notNull().default(1),
  packG: real("pack_g"),
  pricePaid: real("price_paid").notNull(), // total payé pour la ligne (paquets × prix effectif)
  promo: integer("promo", { mode: "boolean" }).notNull().default(false),
  // Migration 0003 : la ligne de courses d'origine (et donc les recettes servies).
  shoppingItemId: text("shopping_item_id").references(() => shoppingItems.id, { onDelete: "set null" }),
  item: text("item"),
  // Migration 0021 : prix estimé à la validation, gardé quand la commande Chronodrive relue
  // donne le prix réellement payé (price_paid), et l'id de cette commande.
  priceEstimated: real("price_estimated"),
  chronoOrderId: text("chrono_order_id"),
});

export const pantryLots = sqliteTable("pantry_lots", {
  id: text("id").primaryKey(),
  purchaseId: text("purchase_id").references(() => purchases.id),
  item: text("item").notNull(),
  gramsLeft: real("grams_left").notNull(),
  valueLeft: real("value_left").notNull(),
  openedAt: text("opened_at"),
  status: text("status", { enum: ["ok", "used", "lost"] }).notNull().default("ok"),
  // Migration 0003 : taille et valeur d'origine (prix au gramme = value_initial / grams_initial),
  // et date de clôture (utilisé ou perdu). À la clôture, grams_left/value_left gardent ce qui restait.
  gramsInitial: real("grams_initial"),
  valueInitial: real("value_initial"),
  closedAt: text("closed_at"),
});

// Migration 0003 : session_id facultatif (« J'ai cuisiné » hors session), date de la cuisson
// (regroupe les lignes d'une même cuisson) et valeur figée au moment de la consommation.
export const cookUsages = sqliteTable(
  "cook_usages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").references(() => cookSessions.id),
    recipeId: text("recipe_id").notNull().references(() => recipes.id),
    lotId: text("lot_id").references(() => pantryLots.id),
    grams: real("grams").notNull(),
    cookedAt: text("cooked_at").notNull().default(now),
    value: real("value"),
    item: text("item"),
  },
  (t) => [index("idx_cook_usages_recipe").on(t.recipeId)]
);

export const aiCalls = sqliteTable(
  "ai_calls",
  {
    id: text("id").primaryKey(),
    at: text("at").notNull().default(now),
    screen: text("screen").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    costUsd: real("cost_usd").notNull().default(0),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    error: text("error"),
    durationMs: integer("duration_ms"), // durée de l'appel, pour caler les chargements (migration 0011)
  },
  (t) => [index("idx_ai_calls_at").on(t.at), index("idx_ai_calls_screen").on(t.screen, t.at)]
);

// ─── 4. Produits du drive associés aux ingrédients (migration 0010) ───

// Association « aliment ↔ produit Chronodrive », au niveau de l'ingrédient générique :
// key = « type:<slug> » (type canonique chronocatalog de la ligne), à défaut « food:<id> »
// (table nutrition), à défaut « item:<nom> » (src/lib/products/keys.ts). scope = « all » : vaut
// pour toutes les recettes, présentes et futures (atelier compris) ; scope = un
// recipe_ingredient_id : réglage propre à cette ligne de recette, qui prime. Un refus
// (« ne correspond pas ») est toujours commun. product_json : la carte produit le jour du choix
// (repli quand /resolve ne la renvoie plus).
export const ingredientProducts = sqliteTable(
  "ingredient_products",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    scope: text("scope").notNull().default("all"),
    label: text("label").notNull(),
    foodId: text("food_id"),
    productId: text("product_id").notNull(),
    status: text("status", { enum: ["accepted", "refused"] }).notNull(),
    preferred: integer("preferred", { mode: "boolean" }).notNull().default(false),
    productJson: json<unknown>("product_json"),
    decidedAt: text("decided_at").notNull().default(now),
  },
  (t) => [uniqueIndex("uq_ingredient_product").on(t.key, t.scope, t.productId), index("idx_ingredient_products_key").on(t.key)]
);

// Proposition « Ajuster » en cours : une seule par recette (pas un historique). Effacée par
// « Effacer » ou « Garder cette version » (migration 0011).
export const adjustProposals = sqliteTable("adjust_proposals", {
  recipeId: text("recipe_id")
    .primaryKey()
    .references(() => recipes.id, { onDelete: "cascade" }),
  proposal: json<unknown>("proposal").notNull(), // Proposal de src/lib/atelier (brouillon + vérification)
  exchanges: json<unknown[]>("exchanges").notNull().default(sql`'[]'`), // demandes et réponses, dans l'ordre
  recipeUpdatedAt: text("recipe_updated_at").notNull(), // fiche à ce moment-là : si elle change, la proposition est périmée
  updatedAt: text("updated_at").notNull().default(now),
});

// Créer une recette d'après des recettes publiées (src/lib/creation, migration 0015) : l'envie, la
// recherche (sources résumées, gardée en cache pour la même envie), les propositions vérifiées par le
// code et les retouches demandées. Une ligne par création ; la page reprend la plus récente.
export const recipeCreations = sqliteTable(
  "recipe_creations",
  {
    id: text("id").primaryKey(),
    envie: text("envie").notNull(),
    envieKey: text("envie_key").notNull(), // envie normalisée : la même envie réutilise la recherche
    research: json<unknown>("research"), // Research de src/lib/creation/core.ts (null : pas encore cherché)
    proposals: json<unknown[]>("proposals").notNull().default(sql`'[]'`), // CreationProposal[], vérifiées
    costUsd: real("cost_usd").notNull().default(0), // ce qu'a coûté la création, recherche comprise
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (t) => [index("idx_recipe_creations_key").on(t.envieKey), index("idx_recipe_creations_updated").on(t.updatedAt)]
);

// ─── 5. Santé (migration 0012) ───
// Dates du jour en YYYY-MM-DD (heure de Paris). Le calcul (tendance, dépense, cibles) est
// dans src/lib/health/, ces tables ne gardent que les mesures et les décisions.

// Une ligne par pesée ; plusieurs le même jour possibles, la première du jour compte.
export const weighIns = sqliteTable(
  "weigh_ins",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id),
    date: text("date").notNull(),
    measuredAt: text("measured_at").notNull(),
    kg: real("kg").notNull(),
    source: text("source", { enum: ["manual", "health", "import"] }).notNull().default("manual"),
    externalId: text("external_id"), // dédoublonnage des envois d'Apple Santé
  },
  (t) => [index("idx_weigh_ins_person_date").on(t.personId, t.date), uniqueIndex("uq_weigh_in_external").on(t.personId, t.externalId)]
);

export const waistMeasures = sqliteTable(
  "waist_measures",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id),
    date: text("date").notNull(),
    cm: real("cm").notNull(),
  },
  (t) => [uniqueIndex("uq_waist_person_date").on(t.personId, t.date)]
);

// Ce que chacun a mangé. kcal et macros figés au moment du log (la fiche peut changer après).
export const foodLog = sqliteTable(
  "food_log",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id),
    date: text("date").notNull(),
    meal: text("meal", { enum: ["breakfast", "lunch", "dinner", "snack"] }).notNull(),
    kind: text("kind", { enum: ["recipe", "template", "free"] }).notNull(),
    recipeId: text("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
    templateId: text("template_id"),
    units: real("units"), // parts de la recette (H = 5, J = 4 en temps normal)
    label: text("label").notNull(),
    kcal: real("kcal").notNull(),
    proteinG: real("protein_g").notNull().default(0),
    fatG: real("fat_g"),
    carbsG: real("carbs_g"),
    source: text("source", { enum: ["plan", "manual", "ai"] }).notNull().default("manual"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("idx_food_log_person_date").on(t.personId, t.date)]
);

// Habitudes hors batch (shaker du matin, petit-déjeuner…), cochées en un tap dans le journal.
// person_id nul = pour tout le monde. items : les aliments (src/lib/eaters/habits.ts) ; quand il y
// en a, kcal et macros en sont recalculés ; vides = une ancienne habitude aux chiffres saisis.
export const foodTemplates = sqliteTable("food_templates", {
  id: text("id").primaryKey(),
  personId: text("person_id").references(() => people.id),
  label: text("label").notNull(),
  meal: text("meal", { enum: ["breakfast", "lunch", "dinner", "snack"] }).notNull(),
  kcal: real("kcal").notNull(),
  proteinG: real("protein_g").notNull().default(0),
  fatG: real("fat_g"),
  carbsG: real("carbs_g"),
  weekdays: json<number[]>("weekdays").notNull().default(sql`'[]'`), // 0 = lundi ; jours où il est pris (proposé d'office, compté dans le hors batch)
  items: json<{ food: string; grams: number }[]>("items").notNull().default(sql`'[]'`),
  position: integer("position").notNull().default(0),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
});

// « Journée complète » : seules ces journées comptent dans le calcul de la dépense.
export const dayLogs = sqliteTable(
  "day_logs",
  {
    personId: text("person_id").notNull().references(() => people.id),
    date: text("date").notNull(),
    complete: integer("complete", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.personId, t.date] })]
);

// Bilan du lundi : la cible de la semaine et d'où elle vient.
export const weeklyTargets = sqliteTable(
  "weekly_targets",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id),
    weekStart: text("week_start").notNull(),
    tdeeKcal: real("tdee_kcal").notNull(),
    kcalTarget: real("kcal_target").notNull(),
    proteinG: real("protein_g").notNull(),
    fatMinG: real("fat_min_g").notNull(),
    confidence: text("confidence", { enum: ["estimate", "holding", "adaptive"] }).notNull(),
    details: json<Record<string, unknown>>("details").notNull().default(sql`'{}'`),
    // Repère d'un repas de la semaine en mode automatique (migration 0014) : le pas de la semaine suivante s'y mesure.
    mealRef: json<{ kcalMin: number; kcalMax: number; proteinMin: number; proteinMax: number }>("meal_ref"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [uniqueIndex("uq_weekly_target").on(t.personId, t.weekStart)]
);

// Ce qu'envoie Apple Santé (pas, énergie, séances, sommeil, cœur, composition…). Affiché, pas utilisé pour la
// cible. Les pesées vont dans weigh_ins. Totaux du jour : externalId `<kind>:<date>` ; échantillons de l'app :
// `hk:<uuid>` (src/lib/health/ingest-v2.ts).
export const HEALTH_KINDS = ["steps", "active_kcal", "workout", "basal_energy", "exercise_min", "walk_run_m", "diet_energy", "diet_protein", "water", "body_fat", "lean_mass", "resting_hr", "hrv_sdnn", "vo2max", "menstrual", "sleep"] as const;
export type HealthKind = (typeof HEALTH_KINDS)[number];

export const healthSamples = sqliteTable(
  "health_samples",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id),
    kind: text("kind", { enum: HEALTH_KINDS }).notNull(),
    start: text("start").notNull(),
    end: text("end"),
    value: real("value").notNull(),
    unit: text("unit").notNull(),
    meta: json<Record<string, unknown>>("meta"),
    externalId: text("external_id").notNull(),
  },
  (t) => [uniqueIndex("uq_health_sample").on(t.personId, t.kind, t.externalId), index("idx_health_samples_person").on(t.personId, t.kind, t.start)]
);

// ─── 6. Entraînement (migration 0013) ───
// Carnet des séances guidées (séances A/B d'un programme). Le programme lui-même est dans
// src/lib/training/program.ts ; ici seulement ce qui a été fait.
export const workouts = sqliteTable(
  "workouts",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id),
    date: text("date").notNull(),
    ts: integer("ts").notNull(), // ms epoch de la fin de séance (ordre du carnet)
    type: text("type").notNull(), // "A", "B"
    minutes: integer("minutes"),
    note: text("note"),
    entries: json<{ ex: string; sets: number[]; level: number }[]>("entries").notNull(),
  },
  (t) => [index("idx_workouts_person").on(t.personId, t.ts)]
);

// Dessins d'aliments créés par l'IA pour les ingrédients sans dessin propre (src/lib/illus/ai.ts),
// filtrés par sanitizeIllu avant d'être gardés. Clé = nom de l'ingrédient normalisé (artKey).
export const foodArt = sqliteTable("food_art", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  category: text("category").notNull(),
  svg: text("svg").notNull(),
  createdAt: text("created_at").notNull().default(now),
});

// Programmes d'entraînement de chacun (src/lib/training/programs.ts) : un modèle copié, un programme
// composé par le générateur, ou créé par l'IA (exercices inventés et leurs figures compris). Le plus
// récent non archivé est le programme en cours de la personne.
export const trainingPrograms = sqliteTable(
  "training_programs",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    program: json<Program>("program").notNull(),
    source: text("source", { enum: ["modele", "generateur", "ia"] }).notNull(),
    request: json<unknown>("request"), // la demande d'origine (générateur, IA)
    createdAt: text("created_at").notNull().default(now),
    archivedAt: text("archived_at"),
  },
  (t) => [index("idx_training_programs_person").on(t.personId, t.createdAt)]
);

// Migration 0018 : la séance en cours, partagée entre les écrans (MacBook + téléphones). `state` = l'objet
// Live de src/lib/training/live.ts ; `version` monte à chaque écriture (le premier écran arrivé gagne).
export const trainingLive = sqliteTable(
  "training_live",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id),
    state: json<unknown>("state").notNull(),
    version: integer("version").notNull().default(1),
    updatedAt: integer("updated_at").notNull(), // ms epoch
    endedAt: integer("ended_at"), // ms epoch : enregistrée ou abandonnée
    workoutId: text("workout_id"),
  },
  (t) => [index("idx_training_live_person").on(t.personId, t.updatedAt)]
);

// ─── 7. Apple Santé (migration 0014, puis 0006_sante_app) ───
// Une clé par personne : l'app Mijote Santé (ou l'ancien Raccourci) l'envoie (X-Mijote-Key), l'appli en
// déduit le profil. lastSyncAt : dernier envoi complet. lastMonthAt/lastHistoryAt : fenêtre du Raccourci v1.
// historyCompleteAt : l'app a envoyé tout l'historique (sinon le GET lui demande `history: "all"`).
export const healthLinks = sqliteTable("health_links", {
  personId: text("person_id").primaryKey().references(() => people.id),
  key: text("key").notNull().unique(),
  createdAt: text("created_at").notNull().default(now),
  lastSyncAt: text("last_sync_at"),
  lastMonthAt: text("last_month_at"),
  lastHistoryAt: text("last_history_at"),
  historyCompleteAt: text("history_complete_at"),
});

// Réglages saisis dans l'appli (ex. le jeton de service Cloudflare d'Apple Santé, recopié dans le code d'installation).
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull().default(now),
});

// ─── 8. Coach Santé (migration 0016) ───
// Conversation par personne sur les objectifs. Le coach (Sonnet, sortie structurée) répond et peut
// proposer des objectifs ; le code les vérifie (src/lib/health/goals.ts) avant qu'on les applique.
export const coachMessages = sqliteTable(
  "coach_messages",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id),
    role: text("role", { enum: ["user", "coach"] }).notNull(),
    text: text("text").notNull(),
    proposal: json<Record<string, unknown>>("proposal"), // objectifs proposés, déjà vérifiés
    notes: json<string[]>("notes"), // ce que la vérification a corrigé ou signale
    suggestions: json<string[]>("suggestions"), // réponses rapides proposées
    status: text("status", { enum: ["proposed", "applied", "dismissed"] }),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("idx_coach_person").on(t.personId, t.createdAt)]
);

// Assistant (partout dans l'appli) : une conversation courte par personne. Les actions proposées
// sont gardées avec leur vérification par le code et leur sort (appliquée, annulée, écartée).
export const assistantMessages = sqliteTable(
  "assistant_messages",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    text: text("text").notNull(),
    actions: json<Record<string, unknown>[]>("actions"), // AssistantAction[] (src/lib/assistant/core.ts)
    page: text("page"), // la page d'où la question est posée
    model: text("model"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("idx_assistant_person").on(t.personId, t.createdAt)]
);

// ─── 9. Course (migration 0007_course, docs/course.md) ───
// Réglages du module Course, par personne (activable comme l'Entraînement). Les FC saisies priment sur
// celles que le code calcule (src/lib/running/zones.ts). `pauses` : suspensions (douleur, maladie, à la
// demande) ; `overrides` : semaines réglées à la main ou par une action confirmée (volume, décharge).
// `watch` : le dernier accusé de l'app (autorisation de WorkoutScheduler).
export const runProfiles = sqliteTable("run_profiles", {
  personId: text("person_id").primaryKey().references(() => people.id, { onDelete: "cascade" }),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  startedOn: text("started_on"), // AAAA-MM-JJ : mise en route du plan
  days: json<{ weekday: number; time?: string | null }[]>("days").notNull(),
  perWeek: integer("per_week").notNull().default(3),
  goal: text("goal", { enum: ["reprendre", "plus_longtemps", "sortie_longue", "semi"] }).notNull().default("plus_longtemps"),
  goalNote: text("goal_note"), // l'objectif en mots de la personne
  longRunDay: integer("long_run_day"), // 0 = lundi … 6 = dimanche
  time: text("time"), // HH:MM, heure préférée
  hrMax: integer("hr_max"),
  hrRest: integer("hr_rest"),
  hrThreshold: integer("hr_threshold"),
  thresholdSource: text("threshold_source", { enum: ["saisie", "test"] }),
  fixed: json<{ weekday: number; kind: "natation" | "kettlebell" | "renfo" }[]>("fixed"), // null : tiré de l'historique
  pauses: json<{ from: string; to: string | null; reason: "douleur" | "malade" | "personne" }[]>("pauses").notNull(),
  overrides: json<{ weekStart: string; volume?: number | null; deload?: boolean }[]>("overrides").notNull(),
  watch: json<{ supported: boolean; authorized: boolean; at: string }>("watch"),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
});

// Détail d'une séance de l'app (v2.1, `workouts[].details`), à côté de sa ligne de health_samples : la série
// de FC est rangée en binaire (3 octets par point : écart en secondes sur 2 octets, bpm sur 1 ; 2 000 points
// = 6 Ko contre ~24 Ko en JSON), hors de health_samples pour que les agrégations de Santé restent légères.
// `peak` et `doubtful` ne dépendent pas des zones (series.ts) ; `analysis` est l'analyse gardée, refaite si
// RUNNING_VERSION ou les zones changent (src/lib/running/analysis.ts).
export const workoutDetails = sqliteTable(
  "workout_details",
  {
    sampleId: text("sample_id").primaryKey().references(() => healthSamples.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    date: text("date").notNull(), // jour civil (Paris) du début
    hr: blob("hr", { mode: "buffer" }),
    hrPoints: integer("hr_points").notNull().default(0),
    data: json<Record<string, unknown>>("data").notNull(), // splits, cadence, foulée, dénivelés, puissance, pauses, événements, source
    effort: real("effort"),
    tempC: real("temp_c"),
    humidityPct: real("humidity_pct"),
    indoor: integer("indoor", { mode: "boolean" }),
    plannedId: text("planned_id"),
    peak: integer("peak"),
    doubtful: integer("doubtful", { mode: "boolean" }).notNull().default(false),
    analysis: json<Record<string, unknown>>("analysis"),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (t) => [index("idx_workout_details_person").on(t.personId, t.date)]
);

// Séances planifiées par le générateur (src/lib/running/plan.ts). L'id est stable (personne, semaine, rôle) :
// l'app en dérive l'UUID du plan programmé sur la montre ; `version` monte quand le contenu change.
// `edit` : ce que la personne (ou une action confirmée) a changé, rejoué à chaque calcul.
export const runSessions = sqliteTable(
  "run_sessions",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    weekStart: text("week_start").notNull(),
    role: text("role").notNull(),
    date: text("date").notNull(),
    time: text("time"),
    kind: text("kind").notNull(),
    minutes: integer("minutes").notNull(),
    session: json<Record<string, unknown>>("session").notNull(), // RunSession
    hash: text("hash").notNull(),
    version: integer("version").notNull().default(1),
    status: text("status", { enum: ["prevue", "programmee", "faite", "manquee", "annulee"] }).notNull().default("prevue"),
    edit: json<{ date?: string; minutes?: number; kind?: string }>("edit"),
    sampleId: text("sample_id"), // la séance faite (health_samples) qui l'a remplie
    watchVersion: integer("watch_version"), // version programmée sur la montre
    watchAt: text("watch_at"),
    watchError: text("watch_error"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (t) => [index("idx_run_sessions_person").on(t.personId, t.date)]
);

// Ressenti après une course (docs/course.md § 4.8) : effort 1–10, douleur 0–10 et où, malade, plaisir 1–5
// (affiché seulement : le plan ne le lit pas).
export const runFeedback = sqliteTable(
  "run_feedback",
  {
    id: text("id").primaryKey(),
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    effort: integer("effort"),
    pain: integer("pain"),
    painWhere: text("pain_where"),
    sick: integer("sick", { mode: "boolean" }).notNull().default(false),
    enjoy: integer("enjoy"),
    note: text("note"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [uniqueIndex("uq_run_feedback_day").on(t.personId, t.date)]
);

// ─── 10. API de l'app iPhone (migration 0012, docs/api-app.md) ───
// Les gestes déjà faits, par `actionId` : un renvoi (réponse perdue, même après un redémarrage) ne refait pas
// le geste. `reply` : la réponse du premier envoi (ses `plats`, `jour`, `live` sont recalculés au renvoi).
// Gardés 30 jours (src/lib/app-api/actions.ts).
export const appActions = sqliteTable(
  "app_actions",
  {
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    actionId: text("action_id").notNull(),
    route: text("route").notNull(), // « POST plats/manger »
    at: integer("at").notNull(), // ms epoch, heure du serveur
    reply: json<Record<string, unknown>>("reply").notNull(),
  },
  (t) => [primaryKey({ columns: [t.personId, t.actionId] }), index("idx_app_actions_at").on(t.at)]
);

// ─── 11. Goûts et variantes réelles (migration 0015_gouts_variantes, src/lib/feedback) ───
// Le retour de goût de chacun après avoir mangé : une note (j'adore, ok, bof), des étiquettes (sec, trop
// dense…) et un mot libre. Un retour par repas ; le plus récent de chacun compte pour une recette.
export const tasteFeedback = sqliteTable(
  "taste_feedback",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    rating: text("rating", { enum: ["love", "ok", "meh"] }).notNull(),
    tags: json<string[]>("tags").notNull().default(sql`'[]'`),
    note: text("note"),
    // La portion mangée qui l'a fait naître (« J'ai mangé »), s'il y en a une.
    servingId: text("serving_id").references(() => reserveServings.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("idx_taste_feedback_recipe").on(t.recipeId, t.personId, t.createdAt)]
);

// Un ingrédient remplacé en vrai (patate douce → pomme de terre), noté en cuisinant ou après : rattaché à
// la session en cours (la réserve rangée en tient compte) ou à une réserve déjà rangée (sa nutrition est
// recalculée). `position` : la ligne de la fiche ; `fromFood` : son aliment au moment du remplacement.
export const recipeSwaps = sqliteTable(
  "recipe_swaps",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id").notNull().references(() => recipes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    fromFood: text("from_food"),
    toFood: text("to_food").notNull(),
    sessionId: text("session_id").references(() => cookSessions.id, { onDelete: "set null" }),
    reserveId: text("reserve_id").references(() => reserves.id, { onDelete: "set null" }),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("idx_recipe_swaps_recipe").on(t.recipeId, t.createdAt)]
);

// ─── 12. Serveur MCP (migration 0019_mcp, src/lib/mcp, docs/mcp.md) ───
// Jetons porteurs créés dans Réglages › Accès MCP : seule l'empreinte SHA-256 est gardée (le jeton n'est
// montré qu'une fois). `scope` : « read » (outils de lecture) ou « write » (lecture et propositions).
// Révoqué = `revokedAt` posé, jamais supprimé (le journal d'audit le cite).
export const mcpTokens = sqliteTable("mcp_tokens", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  hash: text("hash").notNull().unique(),
  // Les premiers caractères du jeton, pour le reconnaître dans la liste.
  prefix: text("prefix").notNull(),
  scope: text("scope", { enum: ["read", "write"] }).notNull(),
  createdAt: text("created_at").notNull().default(now),
  lastUsedAt: text("last_used_at"),
  revokedAt: text("revoked_at"),
});

// Une action proposée par un client MCP : vérifiée par le code à la proposition (même vérification que
// l'assistant ou le coach), exécutée seulement après confirmation (par le client, après un geste de la
// personne, ou dans Mijote), et revérifiée à ce moment-là. Elle expire.
export const mcpProposals = sqliteTable(
  "mcp_proposals",
  {
    id: text("id").primaryKey(),
    tokenId: text("token_id").references(() => mcpTokens.id, { onDelete: "set null" }),
    // La personne pour qui l'action est proposée (celle qui « parle », comme dans l'assistant).
    personId: text("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    input: json<Record<string, unknown>>("input").notNull(),
    why: text("why").notNull().default(""),
    // La carte calculée par le code : titre, lignes, notes.
    card: json<{ title: string; lines: { label: string; value: string }[]; notes: string[] }>("card").notNull(),
    weekStart: text("week_start"),
    status: text("status", { enum: ["proposed", "applied", "dismissed", "refused", "expired"] }).notNull().default("proposed"),
    result: text("result"),
    href: text("href"),
    createdAt: text("created_at").notNull().default(now),
    expiresAt: text("expires_at").notNull(),
    decidedAt: text("decided_at"),
    decidedBy: text("decided_by", { enum: ["mcp", "app"] }),
  },
  (t) => [index("idx_mcp_proposals_status").on(t.status, t.expiresAt)]
);

// Journal d'audit : chaque appel d'outil, et chaque refus d'accès (jeton absent, inconnu ou révoqué).
export const mcpCalls = sqliteTable(
  "mcp_calls",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tokenId: text("token_id").references(() => mcpTokens.id, { onDelete: "set null" }),
    tool: text("tool").notNull(), // nom de l'outil, ou « auth » pour un refus d'accès
    at: text("at").notNull(),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    error: text("error"),
    ms: integer("ms"),
  },
  (t) => [index("idx_mcp_calls_at").on(t.at)]
);
