# Blackjack Trainer

Une table de blackjack en 3D, dans le navigateur, qui corrige chaque coup selon la stratégie de base.

![Table de blackjack](docs/capture.png)

## Pourquoi

La stratégie de base du blackjack s'apprend par la répétition, pas en lisant un tableau. Ici, chaque décision est comparée au coup optimal, les erreurs sont comptées et peuvent être rejouées.

## Fonctionnalités

- Stratégie de base pour 4 jeux, croupier restant sur tous les 17, avec doublement, séparation et assurance.
- Conseil optionnel qui surligne le meilleur coup, et correction au moment d'une erreur.
- Probabilités affichées à chaque décision, tableau complet de la stratégie, exercices sur ses propres erreurs.
- Tutoriel de comptage de cartes (Hi-Lo) en 8 étapes, avec panneau de comptage et statistiques de précision.
- Table à trois joueurs : un bot compteur et un bot à mise progressive, mode spectateur.
- Simulation de milliers de sessions pour comparer systèmes de mise et comptage.
- Banque en euros avec jetons réels, sans recharge : à 0 €, la partie est finie. Progression gardée dans le navigateur.

## Stack

JavaScript sans framework, HTML et CSS. Scène 3D avec three.js (inclus dans `vendor/`), sons générés par Web Audio, sauvegarde en `localStorage`. Aucune dépendance à installer.

## Lancer en local

Servez le dossier avec n'importe quel serveur statique, puis ouvrez la page.

```
python3 -m http.server 8793
```

Ouvrez ensuite http://127.0.0.1:8793/index.html. Sur macOS, `Lancer.command` fait les deux étapes.
