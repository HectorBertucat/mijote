// Quel muscle de Mijote est chaque structure anatomique du modèle (noms anglais du modèle, sans le côté), et de
// quels os du squelette simple elle peut dépendre. Les chefs d'un même muscle restent des volumes séparés.
import type { Muscle } from "../../src/lib/training/muscles";

const RULES: [RegExp, Muscle][] = [
  [/pectoralis major/, "pectoraux"],
  [/deltoid|infraspinatus|teres minor|supraspinatus/, "epaules"],
  [/biceps brachii|brachialis|coracobrachialis/, "biceps"],
  [/triceps brachii|anconeus/, "triceps"],
  [/rectus abdominis|linea alba/, "abdos"],
  [/oblique/, "obliques"],
  [/rectus femoris|vastus/, "quadriceps"],
  [/adductor (longus|brevis|magnus|minimus)|gracilis|pectineus/, "adducteurs"],
  [/trapezius|rhomboid|levator scapulae/, "trapezes"],
  [/latissimus|teres major/, "dorsaux"],
  [/thoracolumbar|iliocostalis|longissimus (thoracis|cervicis)|spinalis thoracis|multifidus|quadratus lumborum/, "lombaires"],
  [/gluteus maximus/, "fessiers"],
  [/gluteus (medius|minimus)|tensor fasciae/, "moyenFessier"],
  [/biceps femoris|semitendinosus|semimembranosus/, "ischios"],
  [/gastrocnemius|soleus|plantaris|calcaneal/, "mollets"],
  [/brachioradialis|carpi|pronator (teres|quadratus)|palmaris longus|flexor digitorum (superficialis|profundus)|extensor (digitorum$|digitorum \(|indicis|digiti minimi|pollicis)|abductor pollicis longus|flexor pollicis longus|supinator/, "avantBras"],
];

export function muscleOf(name: string): Muscle | null {
  const n = name.toLowerCase().replace(/\b(right|left) /, "");
  if (/muscle of|intercostal/.test(n)) return null;
  return RULES.find(([re]) => re.test(n))?.[1] ?? null;
}

/** Ce que le mannequin remplace : tête, mains et pieds lisses, plus lisibles et plus sobres que l'anatomie. */
export function dropped(name: string, layer: string): boolean {
  const n = name.toLowerCase();
  if (layer === "skeleton") return !/clavicle|scapula|sternum|manubrium|xiphoid|rib|costal|hip bone|sacrum|coccyx|femur|patella|tibia|fibula|humerus|radius|ulna|vertebra|atlas|axis/.test(n);
  // Des couches cachées, à un cheveu sous une autre : elles perceraient la surface.
  if (/transversus abdominis|internal oblique|intercostal|rotatores|multifidus|semispinalis thoracis|serratus posterior|quadratus lumborum|psoas|vastus intermedius|spinalis thoracis/.test(n)) return true;
  if (/of (right|left) (hand|foot)|wrist|opponens|hallucis (brevis)|adductor (hallucis|pollicis)|abductor hallucis|pollicis brevis|digiti minimi brevis|flexor digitorum brevis|lumbrical|interosse/.test(n)) return true;
  return /masseter|temporalis|pterygoid|frontalis|orbicularis|zygomaticus|labii|anguli|risorius|mentalis|procerus|nasalis|corrugator|thyrohyoid/.test(n);
}
