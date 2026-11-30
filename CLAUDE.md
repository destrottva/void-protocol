# VOID PROTOCOL — Guide de référence

Ce fichier fait autorité sur le projet. Les règles ci-dessous sont obligatoires.

## 1. Vision du projet

**VOID PROTOCOL** est un Arcade Party Game multijoueur en ligne en 3D, dans une ambiance
spatiale futuriste / post-apocalyptique. Il est distribué sous forme d'application Windows
installable (`.exe`).

## 2. Architecture

Le code du jeu tient dans **exactement 2 dossiers**. Aucun autre dossier de code à la racine.

```
server/                      Serveur de jeu
  server.js                  Point d'entrée : Express, Socket.io, CORS, limite de débit
  config.js                  Constantes de règles (salons, tournoi, durées, points)
  validation.js              Validation de tous les messages reçus
  RoomManager.js             Salons, hôte, réglages, déconnexion et reconnexion
  package.json
  package-lock.json
  minigames/                 Un module par mini-jeu + gestionnaire central
    GameManager.js           Gestionnaire central et déroulement du tournoi
    scoring.js               Classements et points
    TestArena.js             Mini-jeu temporaire « Arène de test »
    shared/
      avatarPhysics.js       Physique des avatars, commune aux mini-jeux
client-app/                  Application de bureau
  main.js                    Processus principal Electron (fenêtre, presse-papiers)
  preload.js                 Pont sécurisé `window.desktop`
  index.html                 Écrans de l'interface
  styles.css                 Habillage de l'interface
  client.js                  Point d'entrée client (SERVER_URL en tête de fichier)
  package.json               Scripts et configuration `electron-builder`
  package-lock.json
  core/
    network.js               Connexion Socket.io
    storage.js               Accès à `localStorage`
    snapshots.js             Mise en tampon et horloge de lecture des états reçus
    audio.js                 Sons synthétisés (Web Audio API)
    input.js                 Clavier et souris
  engine/
    three.js                 Point d'import unique de Three.js
    stage.js                 Rendu, lumières, ombres, caméras
    background.js            Décor spatial
    avatar.js                Avatars et pseudos flottants
    effects.js               Effets visuels
    dispose.js               Libération des ressources 3D
  ui/
    ui.js                    Écrans, HUD, tableaux, podium
    colors.js                Les 8 couleurs néon
  minigames/                 Un module par mini-jeu + gestionnaire central
    GameManager.js           Gestionnaire central et affichage interpolé des avatars
    TestArena.js             Scène de l'arène de test
```

Les dossiers `node_modules/` et `client-app/dist/` (installateur généré) ne sont pas
versionnés. À la racine, le fichier `render.yaml` décrit l'hébergement du serveur (voir
« Déploiement »).

### `server/`

- Stack : Node.js, Express, Socket.io (ES Modules). Port : `process.env.PORT || 3000`.
- **Le serveur fait autorité** sur les positions, les collisions, les éliminations et les timers.
- Le serveur ne fait jamais confiance au client : celui-ci envoie des intentions (entrées du
  joueur), le serveur les vérifie, calcule le résultat et le diffuse.
- Le serveur calcule aussi les classements et les points.
- La simulation avance à pas fixe, 30 fois par seconde.
- Routes HTTP : `GET /` (nom, état et nombre de salons en JSON) et `GET /health`
  (`200`, texte `OK`, pour l'hébergeur et pour vérifier que le serveur est réveillé).
- CORS accepte toutes les origines (`origin: '*'`), pour Express comme pour Socket.io :
  l'application Electron compilée charge ses pages depuis un fichier local.

### `client-app/`

- Stack : Electron (packaging `.exe` avec `electron-builder`), Three.js en ES Modules,
  Web Audio API. Aucun bundler.
- Fenêtre 1920×1080 sans barre de menu, en plein écran par défaut (F11 pour basculer).
- Les sons sont **synthétisés** avec la Web Audio API.
- `SERVER_URL` est une constante isolée **en haut de `client.js`**. L'adresse du serveur
  n'est écrite nulle part ailleurs. Elle vise le serveur en ligne ; la ligne
  `http://localhost:3000` reste en commentaire juste au-dessus. Pour tester en local,
  échanger les deux lignes, puis les rétablir avant `npm run dist`.
- Indicateur de connexion (`ui/ui.js`), tant que le serveur ne répond pas :
  - moins de 3 s : mention discrète « Connexion au serveur… » ;
  - ensuite, bandeau avec le temps d'attente : « Réveil du serveur en cours, patientez
    environ 1 minute… » à la première connexion, « Connexion perdue, reconnexion en
    cours… » après une coupure ;
  - à partir de 90 s : « Serveur toujours injoignable ».
- Le client affiche l'état reçu du serveur et ne décide jamais d'une collision, d'une
  élimination, d'un timer ou d'un score.
- Affichage fluide (aucune prédiction côté client, joueur local compris) :
  - les états sont rejoués avec **100 ms** de retard sur une horloge calée sur les dates de
    la manche (`core/snapshots.js`), ce qui absorbe la gigue du réseau ; si un état tarde,
    le mouvement est prolongé 50 ms au plus ;
  - l'avatar pivote progressivement vers sa direction (interpolation d'angle) et la cadence
    de marche est lissée.
- Three.js reste en **0.181** : les versions récentes ont retiré `PCFSoftShadowMap`
  (ombres douces).
- `PLAYER_COLORS` (`server/config.js`) et la liste de `client-app/ui/colors.js` doivent
  rester identiques.

### Lancement

| Dossier | Commande | Effet |
|---------|----------|-------|
| `server/` | `npm start` | Lance le serveur |
| `client-app/` | `npm start` | Lance le jeu en plein écran |
| `client-app/` | `npm run joueur1` / `npm run joueur2` | Fenêtres de test, profils séparés |
| `client-app/` | `npm run dist` | Génère l'installateur Windows dans `dist/` |

`npm run dist` produit `dist/VOID-PROTOCOL-Setup-<version>.exe` (installateur) et
`dist/win-unpacked/VOID PROTOCOL.exe` (lançable sans installation, avec les fichiers qui
l'accompagnent). L'exécutable n'est pas signé et utilise l'icône Electron par défaut. Il ne
contient pas le serveur : celui-ci doit tourner à l'adresse `SERVER_URL`.

Options du client : `--windowed` (fenêtre 1280×720) et `--profile=<nom>` (données locales
séparées). Après `npm install`, le binaire d'Electron s'installe avec
`npx install-electron` s'il n'est pas encore présent.

### Déploiement

- Le serveur est prévu pour Render (offre gratuite), décrit par `render.yaml` : service web
  `void-protocol-server`, région Francfort, dossier `server/`, `npm ci --omit=dev` puis
  `npm start`, contrôle de santé sur `/health`, version de Node.js fixée par `NODE_VERSION`.
- Render fournit le port dans `PORT`.
- Un envoi sur la branche déployée qui modifie `server/` ou `render.yaml` redéploie le
  serveur.
- Les salons vivent en mémoire : un redéploiement, un redémarrage ou une mise en veille les
  efface.
- Limites de l'offre gratuite : mise en veille après 15 minutes sans trafic entrant, réveil
  d'environ une minute, redémarrage possible à tout moment, 750 heures par mois et par
  espace de travail.

## 3. Système de jeu et points

### Salons

- Salons privés identifiés par un code de **4 lettres** majuscules.
- **3 à 8 joueurs** au maximum, nombre choisi par l'hôte (8 par défaut). Il ne peut pas
  descendre sous le nombre de joueurs présents.
- La partie peut être lancée dès **1 joueur**, pour tester seul.
- Pseudo de 16 caractères au plus. Une couleur déjà prise est remplacée par la première
  couleur libre.
- On ne rejoint pas un salon dont le tournoi est en cours.
- Un salon vide est détruit.

### Hôte et déconnexions

- Si l'hôte quitte ou perd la connexion, le rôle passe au joueur connecté présent depuis le
  plus longtemps. L'ancien hôte ne le récupère pas à son retour.
- Dans le lobby, une déconnexion libère la place immédiatement.
- Pendant un tournoi, la place et les points sont réservés **60 s**. Le joueur revenu à temps
  reprend à la manche suivante.
- Une déconnexion pendant une manche vaut élimination.
- Un départ volontaire libère la place immédiatement.
- Une reconnexion avec la même session ferme l'ancienne connexion.

### Tournoi

- L'hôte choisit **1 à 10 mini-jeux** (10 par défaut). Chaque mini-jeu se joue en
  **2 manches**.
- Rotation : ordre d'enregistrement dans `server/minigames/GameManager.js`, parcouru en
  boucle.
- Déroulement de chaque manche : écran des règles (10 s au plus) → compte à rebours
  `3, 2, 1, GO` → manche → tableau des scores (5 s). Après la dernière manche : podium final.
- **Bouton « Prêt »** (écran des règles) : chaque joueur se déclare prêt et tous voient le
  compteur (`2 / 4 joueurs prêts`).
  - Seuls les joueurs connectés comptent. Dès qu'ils sont tous prêts (même seul), l'attente
    restante passe à **2 s**.
  - La confirmation ne s'annule pas. Elle est remise à zéro à chaque écran des règles et
    conservée si le joueur se reconnecte pendant ce même écran.
  - Le départ ou la déconnexion du dernier joueur non prêt raccourcit aussi l'attente.
  - Le délai n'est jamais rallongé : ni s'il reste déjà moins de 2 s, ni au retour d'un
    joueur qui n'est pas prêt.
- Participent à une manche les joueurs connectés au début du compte à rebours.
- La manche s'arrête à la fin du temps du mini-jeu, ou quand il reste au plus un survivant
  (seul : quand le joueur est éliminé).
- Les points s'additionnent d'une manche à l'autre.
- Après le podium, l'hôte peut rejouer : retour au lobby, points remis à zéro, joueurs
  déconnectés retirés.

### Déplacements et collisions

Règles communes aux mini-jeux, appliquées par `server/minigames/shared/avatarPhysics.js`.

- Vitesse maximale de 8 unités par seconde, avec accélération et freinage progressifs
  (environ 0,3 s pour atteindre la pleine vitesse). Contrôle réduit en l'air.
- Les avatars sont des **cylindres solides** (rayon 0,55, hauteur 1,8).
- Au contact, seul le joueur qui avance est bloqué ; il glisse tangentiellement autour de
  l'autre. **Aucune force n'est transmise** : un joueur ne pousse ni ne fait glisser un
  autre en le percutant.
- Seule une action de mini-jeu (la poussée) déplace un autre joueur. L'élan d'un joueur
  poussé s'arrête au contact d'un tiers, sans lui être transmis.
- Un joueur retombé sur la tête d'un autre glisse seul sur le côté.
- Un joueur en train de tomber dans le vide ne gêne plus personne.

### Classements et points

- Barème fixe, attribué selon la position à la fin de chaque manche :

| Position | 1er | 2e | 3e | 4e | 5e | 6e | 7e | 8e |
|----------|-----|----|----|----|----|----|----|----|
| Points   | 10  | 8  | 6  | 4  | 3  | 2  | 1  | 0  |

- Avec moins de 8 joueurs, seules les premières positions du barème sont attribuées.
- Classement d'une manche : les survivants devant les éliminés, puis l'élimination la plus
  tardive.
- **Égalité dans une manche** : le joueur qui a causé le plus d'éliminations pendant la
  manche passe devant. Si l'égalité persiste, les joueurs sont **ex æquo** (places 1, 1, 3)
  et reçoivent les points de leur place.
- **Classement du tournoi** : total des points, puis total des éliminations causées, puis
  ex æquo.
- Un joueur absent d'une manche n'a ni place ni point.

### Règles non définies

Aucune pour le moment. Tout nouveau point non tranché doit être validé avant d'être codé,
puis documenté ici.

## 4. Règles de développement obligatoires

1. **Modularité** — Chaque mini-jeu est isolé dans son propre module côté serveur
   (`server/minigames/`) et côté client (`client-app/minigames/`), et enregistré dans un
   gestionnaire central. Un mini-jeu n'importe jamais un autre mini-jeu.
2. **Code complet** — Ne jamais laisser de `// TODO`, de fonction vide en attente ou de code
   tronqué (`...`, « reste du code inchangé »).
3. **Synchronisation** — Lors de toute modification, valider les événements Socket.io **des
   deux côtés** (`server/` et `client-app/`) : même nom, même sens, même structure de
   données, émetteur et récepteur présents. Le serveur valide en plus le contenu de chaque
   message reçu.
4. **Documentation vivante** — Mettre à jour ce fichier dès qu'un mini-jeu ou un événement
   réseau est ajouté, modifié ou supprimé.

## 5. Registre des mini-jeux

| Identifiant | Nom | Module serveur | Module client | Condition de victoire |
|-------------|-----|----------------|---------------|-----------------------|
| `test-arena` | Arène de test (temporaire) | `server/minigames/TestArena.js` | `client-app/minigames/TestArena.js` | Rester le dernier sur la plateforme |

### Contrat d'un mini-jeu

- Serveur : `{ id, name, rules, durationMs, allowSimulateEnd, create(playerIds) }`.
  `create` renvoie une manche exposant `getSetup()`, `setInput(playerId, input, live)`,
  `removePlayer(playerId)`, `step(dt)` →
  `{ events, eliminations: [{ playerId, by }] }` et `getState()`.
  Enregistrement : liste `MINI_GAMES` de `server/minigames/GameManager.js`.
- Client : `{ id, controlsHint, createScene(setup) }`. `createScene` renvoie
  `{ group, update(delta, time), isOverGround(x, z) }`.
  Enregistrement : table `MINI_GAMES` de `client-app/minigames/GameManager.js`.

### Arène de test

- Plateforme carrée de 20 unités de côté ; manche de 90 s ; élimination en tombant sous la
  hauteur -8.
- Poussée (`E` ou clic gauche) : portée 2,6, cône de 70° de part et d'autre du regard,
  recharge 1,2 s.
- L'élimination est créditée au dernier pousseur pendant 4 s ; le crédit s'efface aussi
  après 1 s de rétablissement au sol.
- L'hôte dispose du bouton « Simuler fin de manche ».

## 6. Registre des événements Socket.io

### Client → serveur

Avec accusé de réception, de la forme `{ ok: true, ... }` ou `{ ok: false, error }`.
Pour `room:create`, `room:join` et `room:rejoin`, la réussite renvoie
`{ ok, session: { code, playerId, token }, room, phase }`, où `room` suit `room:state` et
`phase` suit `tournament:phase`.

| Événement | Sens | Données | Rôle |
|-----------|------|---------|------|
| `room:create` | C → S | `{ name, color }` | Créer un salon |
| `room:join` | C → S | `{ code, name, color }` | Rejoindre un salon |
| `room:rejoin` | C → S | `{ code, playerId, token }` | Reprendre sa place |
| `room:leave` | C → S | aucune | Quitter le salon |
| `room:settings` | C → S | `{ maxPlayers?, gameCount? }` | Réglages (hôte, lobby) |
| `tournament:start` | C → S | aucune | Lancer le tournoi (hôte) |
| `tournament:ready` | C → S | aucune | Se déclarer prêt (écran des règles uniquement) |
| `tournament:replay` | C → S | aucune | Revenir au lobby depuis le podium (hôte) |
| `game:simulateEnd` | C → S | aucune | Terminer la manche en cours (hôte) |
| `game:input` | C → S | `{ x, z, jump, action }` | Entrées du joueur, sans accusé, envoyées à chaque changement. `x`, `z` entre -1 et 1 (`z` positif vers la caméra), `jump` et `action` booléens |

Limite de débit par connexion : 20 requêtes en rafale puis 10 par seconde ; 90 `game:input`
par seconde.

### Serveur → client

| Événement | Sens | Données | Rôle |
|-----------|------|---------|------|
| `room:state` | S → C | `{ code, hostId, inTournament, maxPlayers, gameCount, players: [{ id, name, color, connected, score, eliminations }] }` | État du salon, à chaque changement |
| `session:replaced` | S → C | `{}` | La place a été reprise par une autre connexion |
| `tournament:phase` | S → C | voir ci-dessous | Changement de phase |
| `tournament:readyState` | S → C | `{ readyIds, playerCount, remainingMs }` : joueurs connectés prêts, nombre de joueurs connectés, attente restante | Pendant les règles, à chaque confirmation, départ, déconnexion ou reconnexion |
| `tournament:countdown` | S → C | `{ value }` : 3, 2, 1, puis 0 pour GO | Compte à rebours |
| `game:state` | S → C | `{ tick, timeMs, timeLeftMs, players: [{ id, x, y, z, ry, alive, grounded, cooldown }] }` | État de la manche, jusqu'à 30 fois par seconde |
| `game:event` | S → C | `{ type: 'jump', playerId }`, `{ type: 'push', playerId, hits }` ou `{ type: 'eliminated', playerId, by }` (`by` peut valoir `null`) | Événement ponctuel (effets, sons) |

`cooldown` vaut de 0 (poussée prête) à 1 ; `hits` liste les identifiants touchés.

Données de `tournament:phase` :

| `phase` | Champs |
|---------|--------|
| `lobby` | aucun autre |
| `rules`, `countdown`, `playing`, `scores`, `podium` | `durationMs`, `remainingMs`, `round: { gameNumber, gameCount, roundNumber, roundsPerGame }`, `game: { id, name, rules }` |
| `rules` en plus | `ready: { readyIds, playerCount }` (`durationMs` reste à 10 000 même si l'attente est raccourcie) |
| `countdown`, `playing` en plus | `setup` (propre au mini-jeu), `state` (comme `game:state`), `canSimulateEnd` |
| `scores` en plus | `results: [{ id, name, color, rank, points, eliminations, survived }]` (`rank` vaut `null` pour un absent), `standings` |
| `podium` en plus | `standings` |

`standings` : `[{ id, name, color, score, eliminations, rank }]`.

## 7. Commandes Claude Code

| Commande | Usage |
|----------|-------|
| `/nouveau-minijeu <idée>` | Planifier, faire valider, puis coder un mini-jeu |
| `/debug <description du bug>` | Tracer un bug de bout en bout et le corriger |
