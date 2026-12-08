# Séance

## V3 — coach adaptatif

Le mode Force demande les poids des kettlebells individuelles, puis guide un test sous-maximal d'une série par famille. Le test est une estimation, pas une mesure maximale, et ne compte pas dans l'objectif de séances. Le coach choisit une variante et une charge disponibles par mouvement, s'appuie sur l'historique V2 comparable pour le point de départ et garde la même variante tant qu'elle permet de progresser. Le RIR est obligatoire. Deux séances comparables au haut de la fourchette déclenchent une hausse; deux séances insuffisantes déclenchent une réduction. Une douleur signalée suspend le mouvement. Le niveau par famille est indicatif. Les variantes unilatérales utilisent une kettlebell individuelle et le nombre de répétitions du côté le plus faible. Les charges combinées de deux kettlebells ne sont pas sélectionnées automatiquement. L'historique et les modes secondaires restent disponibles.

Tests de décision : `node --test tests/coach.cjs tests/strength.cjs`. Parcours simulé testé ; validation Safari/iPhone encore nécessaire.

## V2 — musculation fixe

Le mode Force utilise maintenant six mouvements fixes et trois séries par mouvement. Les variantes, charges et repères d'installation se règlent dans l'aperçu. Les kettlebells sont notées en charge totale, le poids du corps en lest ajouté (0 = sans lest). Pour les exercices unilatéraux, saisir les répétitions du côté faible. Les séries sont guidées et le RIR (répétitions en réserve) est facultatif.

Le graphique compare seulement trois séries réalisées avec le même exercice, la même charge et le même repère, sans douleur signalée. Deux références successives atteignant le haut de la fourchette avec au moins une répétition en réserve déclenchent une suggestion, sans augmentation automatique. Les données historiques restent dans la clé localStorage existante; les anciennes séries n'entrent pas dans les nouvelles comparaisons, car leur convention de charge et leur installation ne sont pas garanties. Exporter les données avant toute mise à jour. VO2max, mobilité, historique et export restent accessibles dans Réglages.

La V2 est proposée sur une branche séparée; les tests navigateur historiques doivent être adaptés au nouveau parcours Force avant publication.

Application web (fichier statique, sans backend) pour générer des séances de sport à la maison,
avec chrono intégré. Tout est stocké en local sur l'appareil (`localStorage`) — rien n'est envoyé
à un serveur.

## Développer en local

Aucune installation ni compilation nécessaire. Depuis la racine du dépôt :

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

## Pendant la séance

- Choix direct de la durée, aperçu des séries et réglage des charges avant de démarrer.
- Chrono d'effort, repos et temps total écoulé ; les pauses sont exclues du temps total.
- La séance en cours est sauvegardée sur l'appareil. Après fermeture ou rechargement,
  elle attend en pause sur l'accueil, avec les séries et le temps restant conservés.
- « Terminer » ouvre le bilan d'une séance partielle. Seuls les exercices validés
  sont enregistrés ; une séance entièrement passée ne compte pas dans les progrès.
- L'historique détaille les charges, répétitions et blocs réalisés. Les anciens
  enregistrements sont préservés et leur durée est indiquée comme prévue.

Les paliers, le matériel et les règles de génération existantes sont conservés.

## Vérifier les parcours

Les tests navigateur couvrent les trois modes, les pauses, la reprise, les séances
partielles, les charges, les anciens exports et l'utilisation hors ligne.
Avec Node.js, Playwright, Python 3 et Chromium disponibles :

```sh
node --test tests/smoke.cjs
```

Le test démarre et arrête son propre serveur local. `CHROMIUM_EXECUTABLE` permet
de choisir le navigateur si son exécutable n'est pas `/usr/bin/chromium`.

## Utiliser sur iPhone

1. Une fois le site publié via GitHub Pages (voir ci-dessous), ouvre l'URL dans Safari.
2. Bouton **Partager** → **Sur l'écran d'accueil**. L'icône et le nom de l'app sont configurés
   via `manifest.json` / `apple-touch-icon.png`.
3. Lancée depuis l'écran d'accueil, l'app s'ouvre en plein écran (mode standalone) et fonctionne
   hors-ligne grâce au service worker (`sw.js`).

## Activer GitHub Pages (une fois, manuellement)

Ce dépôt ne contient pas de workflow de déploiement : GitHub Pages peut servir `index.html`
directement depuis une branche, sans étape de build.

1. Sur GitHub → **Settings** → **Pages**.
2. **Source** : *Deploy from a branch*.
3. **Branch** : `main` (une fois cette PR fusionnée) → dossier `/ (root)`.
4. Enregistre. L'URL sera de la forme `https://<utilisateur>.github.io/<repo>/`.

## Mises à jour

Le service worker sert la page en réseau d'abord (network-first) : tant que le téléphone a du
réseau, la dernière version poussée sur GitHub Pages est utilisée automatiquement et mise en
cache pour les usages hors-ligne suivants.

## Fichiers

- `index.html` — l'application (UI, logique de génération de séance, chrono, historique).
- `manifest.json` — métadonnées PWA (nom, icônes, couleurs, mode standalone).
- `sw.js` — service worker (cache offline + mise à jour automatique).
- `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` — icônes de l'app.
