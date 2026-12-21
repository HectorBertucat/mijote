// Modèle « Sans matériel » : deux séances au poids du corps, pour les jours loin de son matériel (vacances,
// déplacement). Une chaise, une table solide et le sol suffisent ; les familles de mouvement sont celles du
// modèle kettlebell (squat, fente, charnière, tirage, poussée, épaules, bras, gainage) pour ne rien perdre en route.
// Se prend en « mode sans matériel » (programs.ts) : le programme principal reste en place et revient tout seul.
// Figures dans figures.ts, sous la même clé (préfixe bw).
import { EXERCISES, type Exercise, type Program, type SessionDef } from "./program";

const BAG = "Un sac à dos chargé (livres, bouteilles d'eau) tenu contre la poitrine";

export const BODYWEIGHT_EXERCISES: Record<string, Exercise> = {
  bwSquat: {
    name: "Squat tempo au poids du corps", short: "Squat", muscles: "Cuisses, fessiers, gainage", reps: [15, 25], uni: false, tempo: "3 s pour descendre · 1 s en bas",
    cues: ["Pieds largeur d'épaules, pointes un peu ouvertes", "Bras devant pour équilibrer", "Descends en 3 secondes, cuisses au moins parallèles au sol", "1 seconde arrêté en bas, puis remonte fort"],
    errors: ["Talons qui décollent : écarte un peu les pieds", "Genoux qui rentrent : pousse-les dans l'axe des pieds", "Descente trop rapide : le tempo fait tout l'effort sans charge"],
    ladder: ["Squat tempo 3-1-1", "Squat pause 3 s en bas", "Squat « 1,5 rep »", `${BAG}`],
    guide: {
      position: "Debout, pieds largeur d'épaules, pointes légèrement ouvertes, bras tendus devant toi.",
      movement: "Envoie les fesses en arrière et descends en 3 secondes, cuisses au moins parallèles au sol. Tiens 1 seconde, puis remonte d'un coup en poussant dans tout le pied.",
      feel: "Les cuisses et les fesses.",
      breathing: "Inspire en descendant, souffle en remontant.",
      easier: "Descends moins bas, ou sur une chaise que tu effleures.",
    },
  },
  bwSplit: {
    name: "Fente bulgare, pied arrière sur une chaise", short: "Fente bulgare", muscles: "Cuisses, fessiers, équilibre", reps: [10, 15], uni: true, tempo: "descente 2 s",
    cues: ["Dos à la chaise, le dessus du pied arrière posé sur l'assise", "Grand pas devant : en bas, le genou avant reste au-dessus de la cheville", "Descends droit, le genou arrière vers le sol", "Pousse dans le talon avant pour remonter"],
    errors: ["Le genou avant part loin devant : avance le pied", "Tu te penches beaucoup : buste droit, mains sur les hanches"],
    ladder: ["Fente bulgare au poids du corps", "Descente 3 s", "Pause 2 s en bas", `${BAG}`],
    guide: {
      position: "Debout, dos à une chaise stable, à un grand pas d'elle. Pose le dessus du pied arrière sur l'assise, mains sur les hanches.",
      movement: "Plie la jambe avant et descends droit, le genou arrière vers le sol, en 2 secondes. Pousse dans le talon avant pour remonter. Toutes les répétitions d'un côté, puis l'autre.",
      feel: "La cuisse et la fesse de la jambe avant.",
      breathing: "Inspire en descendant, souffle en remontant.",
      easier: "Pied arrière au sol (fente arrière classique).",
    },
  },
  bwRdl: {
    name: "Soulevé de terre une jambe, poids du corps", short: "Soulevé une jambe", muscles: "Ischios, fessiers, équilibre", reps: [10, 15], uni: true, tempo: "descente 3 s · 1 s en bas",
    cues: ["Genou d'appui légèrement fléchi", "Pousse la hanche vers l'arrière, la jambe libre part dans l'alignement du buste", "Dos plat, tiens 1 seconde en bas", "Remonte en serrant la fesse de la jambe d'appui"],
    errors: ["Dos rond : descends moins bas", "Hanche qui s'ouvre sur le côté : garde les deux hanches face au sol"],
    ladder: ["Bras le long du corps", "Descente 3 s, pause 1 s en bas", "Bras tendus devant (levier plus long)", "Sac à dos chargé dans la main opposée"],
    guide: {
      position: "Debout sur une jambe, genou d'appui un peu fléchi. Une main sur un mur au début si l'équilibre manque.",
      movement: "Bascule le buste en avant en poussant la hanche vers l'arrière ; la jambe libre monte derrière, dans l'alignement du dos. Tiens 1 seconde, puis remonte en serrant la fesse.",
      feel: "L'arrière de la cuisse et la fesse de la jambe d'appui.",
      breathing: "Inspire en descendant, souffle en remontant.",
      easier: "Le bout du pied libre reste posé au sol derrière (« béquille »).",
    },
  },
  bwTableRow: {
    name: "Rowing sous une table", short: "Rowing table", muscles: "Dos (grand dorsal), arrière d'épaule, biceps", reps: [8, 15], uni: false, tempo: "pause 1 s en haut",
    cues: ["Table lourde et stable : vérifie qu'elle ne bascule pas en tirant d'abord doucement", "Sur le dos sous la table, mains au bord, écartées de la largeur des épaules", "Corps gainé des genoux aux épaules, tire la poitrine vers le bord", "Serre les omoplates 1 seconde, redescends en 2 secondes"],
    errors: ["Les fesses tombent : serre fessiers et abdos", "Tirer avec les bras seulement : pense « coudes vers les hanches »"],
    ladder: ["Serviette passée autour d'une poignée de porte fermée, corps peu penché", "Sous la table, genoux pliés", "Pause 2 s en haut", "Sous la table, jambes tendues", "Pieds surélevés sur une chaise"],
    guide: {
      position: "Sur le dos sous une table lourde et stable, la poitrine sous le bord. Mains au bord, écartées de la largeur des épaules, genoux pliés, pieds à plat. Avant la première série, tire doucement pour vérifier que la table ne bouge pas.",
      movement: "Gaine le corps des genoux aux épaules et tire la poitrine vers le bord de la table, coudes vers les hanches. Serre les omoplates 1 seconde, redescends en 2 secondes jusqu'à bras tendus.",
      feel: "Le dos, entre et sous les omoplates.",
      breathing: "Souffle en tirant, inspire en redescendant.",
      easier: "À la porte : une serviette passée autour de la poignée d'une porte fermée (côté où elle se ferme en tirant), pieds près de la porte, penche-toi peu en arrière et tire.",
    },
  },
  bwPike: {
    name: "Pompes en V (épaules)", short: "Pompes en V", muscles: "Épaules, triceps, haut du dos", reps: [6, 12], uni: false, tempo: "descente 2 s",
    cues: ["Mains au sol largeur d'épaules, fesses hautes : le corps fait un V à l'envers", "Plie les coudes et descends le sommet de la tête vers le sol, devant les mains", "Coudes serrés vers l'arrière, pas en croix", "Pousse pour revenir en V"],
    errors: ["Le dos s'arrondit et les fesses descendent : rapproche les pieds des mains", "Le nez va derrière les mains : la tête vise un point devant elles"],
    ladder: ["V haut, pieds loin des mains", "Pieds plus près des mains", "Pause 1 s en bas", "Pieds sur une chaise"],
    guide: {
      position: "À quatre pattes, puis tends les jambes et monte les fesses : un V à l'envers, mains au sol largeur d'épaules.",
      movement: "Plie les coudes vers l'arrière et descends le sommet de la tête vers le sol, un peu devant les mains, en 2 secondes. Pousse pour revenir.",
      feel: "Le dessus des épaules et l'arrière des bras.",
      breathing: "Inspire en descendant, souffle en poussant.",
      easier: "Genoux au sol, fesses hautes.",
    },
  },
  bwDip: {
    name: "Dips sur une chaise", short: "Dips", muscles: "Triceps, pectoraux, avant d'épaule", reps: [8, 15], uni: false, tempo: "descente 2 s",
    cues: ["Chaise stable, dossier contre un mur", "Mains au bord de l'assise, doigts vers l'avant, fesses juste devant", "Descends en pliant les coudes vers l'arrière, jusqu'à 90°", "Pousse pour remonter, épaules loin des oreilles"],
    errors: ["Les épaules montent vers les oreilles : descends moins bas", "Une douleur à l'avant de l'épaule : arrête, fais des pompes serrées à la place"],
    ladder: ["Genoux pliés, pieds près", "Jambes plus loin", "Descente 3 s", "Pieds sur une autre chaise"],
    guide: {
      position: "Assis au bord d'une chaise calée contre un mur, mains de chaque côté des fesses, doigts vers l'avant. Avance les fesses juste devant l'assise, genoux pliés, pieds à plat.",
      movement: "Plie les coudes vers l'arrière et descends les fesses vers le sol en 2 secondes, jusqu'à ce que les bras fassent un angle droit. Pousse pour remonter.",
      feel: "L'arrière des bras.",
      breathing: "Inspire en descendant, souffle en poussant.",
      easier: "Pieds plus près, descends moins bas.",
    },
  },
  bwBridge: {
    name: "Pont fessier une jambe", short: "Pont une jambe", muscles: "Fessiers, arrière des cuisses", reps: [10, 15], uni: true, tempo: "2 s serrées en haut",
    cues: ["Sur le dos, un pied à plat, l'autre jambe tendue en l'air", "Pousse dans le talon, bassin en ligne avec les épaules et le genou", "Serre la fesse 2 secondes en haut", "Redescends en 2 secondes, effleure le sol"],
    errors: ["Le bassin penche d'un côté : monte moins haut", "Ça tire dans le bas du dos : rentre le ventre"],
    ladder: ["Pont une jambe", "Pause 3 s en haut", "Épaules sur le bord du canapé ou d'une chaise (hip thrust)", "Hip thrust une jambe, pause 2 s"],
    guide: {
      position: "Sur le dos, un genou plié pied à plat près des fesses, l'autre jambe tendue vers le plafond ou dans l'axe de la cuisse.",
      movement: "Pousse dans le talon et monte le bassin jusqu'à la ligne épaules-hanche-genou. Serre la fesse 2 secondes, redescends en 2 secondes. Toutes les répétitions d'un côté, puis l'autre.",
      feel: "La fesse de la jambe d'appui.",
      breathing: "Souffle en montant.",
      easier: "Les deux pieds au sol.",
    },
  },
};

export const BODYWEIGHT_ORDER = ["bwSquat", "bwSplit", "bwRdl", "bwBridge", "bwTableRow", "pushup", "bwPike", "bwDip", "deadbug", "plank"];

const SESSIONS: Record<string, SessionDef> = {
  A: {
    name: "Séance A",
    sub: "Squat · rowing · pompes · soulevé une jambe · dips",
    blocks: [
      { label: "Bloc 1", sets: 3, items: ["bwSquat", "bwTableRow"], rest: 60 },
      { label: "Bloc 2", sets: 3, items: ["pushup", "bwRdl"], rest: 60 },
      { label: "Bloc 3", sets: 2, items: ["bwDip", "deadbug"], rest: 45 },
    ],
  },
  B: {
    name: "Séance B",
    sub: "Fente bulgare · épaules · rowing · pont · gainage",
    blocks: [
      { label: "Bloc 1", sets: 3, items: ["bwSplit", "bwPike"], rest: 60 },
      { label: "Bloc 2", sets: 3, items: ["bwTableRow", "bwBridge"], rest: 60 },
      { label: "Bloc 3", sets: 2, items: ["pushup", "plank"], rest: 45 },
    ],
  },
};

export const BODYWEIGHT_TEMPLATE: Program = {
  id: "modele-sans-materiel",
  name: "Sans matériel",
  people: [],
  exercises: { ...BODYWEIGHT_EXERCISES, pushup: EXERCISES.pushup, deadbug: EXERCISES.deadbug, plank: EXERCISES.plank },
  order: BODYWEIGHT_ORDER,
  sessions: SESSIONS,
  bonus: null,
  warmup: ["1 min de marche sur place, genoux hauts", "10 squats lents", "10 ponts fessiers", "8 pompes faciles (mains sur la table)", "10 rotations de hanches et 10 moulinets de bras"],
  blockRest: 90,
  weekPlan: [
    ["A", "Repos", "B", "Repos", "A", "Repos", "Repos"],
    ["B", "Repos", "A", "Repos", "B", "Repos", "Repos"],
  ],
  checkpoint: null,
  short: "Poids du corps",
  away: true,
  perWeek: 3,
  alsoTrack: null,
  weekNote: "Deux séances au poids du corps qui alternent, comme d'habitude : 2 à 3 par semaine, jamais deux jours de suite. Il faut une chaise, une table solide et un peu de place au sol.",
  principles: [
    { title: "Sans charge, c'est le tempo qui pèse", text: "Descentes lentes, pauses dans la position dure, « 1,5 rep » : le muscle travaille aussi longtemps qu'avec la kettlebell." },
    { title: "Près de l'échec", text: "Chaque série s'arrête quand il reste 1 ou 2 répétitions possibles. Trop facile au-delà du haut de la fourchette : cran suivant." },
    { title: "Un sac à dos fait une charge", text: "Des livres ou des bouteilles d'eau dans un sac à dos : de quoi charger squats, fentes et soulevés quand le poids du corps ne suffit plus.", wide: true },
    { title: "Le programme principal revient tout seul", text: "Le mode sans matériel s'arrête à la date choisie (ou d'un geste) : le programme habituel reprend là où il en était, le carnet garde tout.", wide: true },
  ],
};
