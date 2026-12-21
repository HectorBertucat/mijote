## 2026-12-21 : Sport : l'historique de toutes les séances
- Santé › Séances : toutes les séances en une liste (carnet guidé, Apple Santé, notées à la main), filtrées par sport, par mois, avec les minutes par semaine sur 12 semaines (renforcement, course, natation, le reste). Les petites marches (moins de 20 min) sont cachées par défaut.
- Le détail d'une séance guidée : séries, variante, charge, volume soulevé (répétitions × charge), temps de travail par exercice. Le poids de la kettlebell se règle une fois (`Program.kettlebellKg`) et se note avec chaque série qui en demande une ; les séances d'avant le prennent, marqué estimé.
- La séance guidée note le temps de travail de chaque série (`Live.spent`) ; l'effort ressenti (facile, correct, dur, très dur) se note à la fin (`workouts.effort`, migration 0020).
- Noter une séance que la montre n'a pas enregistrée (elle compte partout comme celle de la montre), ou une séance du programme faite sans la séance guidée ; supprimer une séance du carnet ou notée à la main.
- API de l'app (fonction `historique`) : `GET sport/historique`, `POST sport/historique`, `…/supprimer`, `…/kettlebell` ; `effort` à la fin d'une séance.
