## 2026-12-06 : packs de recettes

- Semaine : un bloc « Packs prêts » propose des combinaisons de recettes qui vont ensemble (au moins deux plats), à leurs quantités, avec leurs portions dans le foyer et la durée de session planifiée dans la cuisine réelle. « Prendre ce pack » remplace les plats de la semaine et répartit les repas, sans recalculer les quantités (`src/lib/packs/`).
- Un pack est un fichier `packs/<slug>.json` d'un dossier de recettes (`src/seed/recipes/packs`, ou `MIJOTE_RECIPES_DIR/packs`, qui gagne sur un même slug) ; l'import des recettes ignore ce dossier.
- Commande : `pnpm plan:packs` vérifie chaque pack (recettes présentes, portions visées, session sans erreur ni récipient qui déborde, durée maximale).
