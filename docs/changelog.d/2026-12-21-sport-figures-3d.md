## 2026-12-21 : Sport, chaque cran a sa figure, et les figures en 3D

- Chaque cran de l'échelle a sa figure et son tempo (`src/lib/training/variants.ts`) : pauses, « 1,5 rep », pieds surélevés, un bras, à genoux, sac à dos… La figure, la courbe, les bips et la durée de la série suivent le cran choisi pendant la séance. Avant, seul le texte changeait.
- Changer de cran en pleine série la fait repartir après la mise en place.
- Figures en 3D pour l'app iPhone : profondeur par exercice (`depth.ts`), solveur (`pose3d.ts`), effort par étape (`effort.ts`), 32 exercices et tous leurs crans. API : `GET sport/figures?ex=goblet:1&d3=1`, annoncé par `crans` et `figures3d`.
- Corps 3D anatomique pour l'app : muscles et tendons d'Écorché (CC BY-SA 4.0, téléchargé, pas dans le dépôt), tête, mains et pieds lisses de MakeHuman (CC0) : `pnpm corps3d`, planche d'aperçu en lumière de studio `pnpm corps3d:apercu` (`scripts/corps3d/`).
- L'app reçoit le cran choisi en séance (elle recevait celui de la dernière fois), les crans de chaque exercice et le poids de la kettlebell.
- Soulevé de terre roumain à deux jambes : le genou pliait à l'envers et le bassin avançait ; la figure recule les hanches, sur le site comme dans l'app. Un test l'interdit pour toutes les figures.
