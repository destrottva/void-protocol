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
    HolographicProtocols.js  Mini-jeu « Protocoles Holographiques »
    TestArena.js             Mini-jeu « Arène de test » (réservé à l'admin)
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
    input.js                 Clavier, souris et regard (PointerLock)
  engine/
    three.js                 Point d'import unique de Three.js
    shapes.js                Les 4 formes holographiques (scène 3D et HUD)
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
    HolographicProtocols.js  Scène de « Protocoles Holographiques »
    TestArena.js             Scène de l'arène de test (réservé à l'admin)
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
- Variable d'environnement `ADMIN_KEY` (secret, à saisir dans le tableau de bord Render ;
  déclarée dans `render.yaml` avec `sync: false`) : clé du mode admin. Sans elle, le mode
  admin est désactivé. Elle n'est jamais écrite dans le dépôt.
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
- Vue à la première personne (mini-jeux qui déclarent `firstPerson`, aujourd'hui
  « Protocoles Holographiques ») : la caméra est placée aux yeux du joueur local (1,62 de haut,
  champ de vision de 78°). **La position vient du serveur, sans prédiction, avec le même retard de
  100 ms** que les autres avatars ; seul le regard est local et immédiat. Les autres mini-jeux
  gardent la caméra fixe en plongée.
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
- Un salon sans joueur humain est détruit, même s'il reste des bots.

### Bots

- L'hôte ajoute ou retire des bots **dans le lobby** (boutons « Ajouter un bot » et
  « Retirer »). Un bot occupe une place (capacité de 3 à 8 joueurs), s'appelle `BOT-n` et
  prend la première couleur libre.
- Un bot est toujours connecté, n'est jamais hôte, reçoit des points et figure dans les
  scores et le podium. Il reste dans le salon après « Rejouer ».
- Les bots ne comptent pas dans le compteur « Prêt » (seuls les humains connectés comptent).
- Un bot n'envoie que des intentions de déplacement, comme un humain : le serveur les
  décide (méthode optionnelle `botInput` de la manche, 6 décisions par seconde). Un mini-jeu
  sans `botInput` a des bots immobiles.

### Mode admin

- Le client envoie la clé saisie à l'écran d'accueil (« Mode admin ») avec `admin:login` ;
  le serveur la compare à `ADMIN_KEY` en temps constant (5 essais, puis 1 toutes les 5 s).
  Le client la mémorise sur l'ordinateur et la renvoie après une reconnexion.
- Le droit admin est tenu par le serveur, par connexion. Il donne accès à :
  - le sélecteur « Mini-jeu forcé (admin) » du lobby (réglage `debugGame`, l'hôte admin
    uniquement) : le tournoi joue alors ce seul mini-jeu de debug au lieu de la rotation
    officielle ;
  - le panneau de debug de la manche (touche Échap), voir « Debug de la map ».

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
- Rotation : ordre d'enregistrement dans `server/minigames/GameManager.js` (liste officielle
  `MINI_GAMES`, aujourd'hui « Protocoles Holographiques » seul), parcouru en boucle. Un mini-jeu
  de debug choisi par l'admin remplace la rotation.
- Déroulement de chaque manche : écran des règles (10 s au plus) → compte à rebours
  `3, 2, 1, GO` → manche → tableau des scores (5 s). Après la dernière manche : podium final.
- **Bouton « Prêt »** (écran des règles) : chaque joueur se déclare prêt et tous voient le
  compteur (`2 / 4 joueurs prêts`).
  - Seuls les joueurs humains connectés comptent (jamais les bots). Dès qu'ils sont tous prêts (même seul), l'attente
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
| `holographic-protocols` | Protocoles Holographiques | `server/minigames/HolographicProtocols.js` | `client-app/minigames/HolographicProtocols.js` | Rester le dernier en vie |
| `test-arena` | Arène de test (réservé à l'admin, hors rotation) | `server/minigames/TestArena.js` | `client-app/minigames/TestArena.js` | Rester le dernier sur la plateforme |

### Contrat d'un mini-jeu

- Serveur : `{ id, name, rules, durationMs, allowSimulateEnd, create(playerIds) }`.
  `create` renvoie une manche exposant `getSetup()`, `setInput(playerId, input, live)`,
  `removePlayer(playerId)`, `step(dt)` →
  `{ events, eliminations: [{ playerId, by }] }` et `getState()`.
  Méthodes optionnelles de la manche : `getGameState()` (état propre au mini-jeu, envoyé
  dans `game:state.game`), `botInput(playerId, dt)` → `{ x, z, jump, action }` et
  `debug(action)` (actions admin, renvoie `false` si refusée). Les joueurs de `getState()`
  peuvent porter des champs en plus (`stun`).
  Enregistrement : liste `MINI_GAMES` (rotation officielle) ou `DEV_MINI_GAMES` (réservé à
  l'admin, id à déclarer dans `DEV_GAME_IDS` de `server/config.js`) de
  `server/minigames/GameManager.js`.
- Client : `{ id, controlsHint, createScene(setup) }`. `createScene` renvoie
  `{ group, update(delta, time), isOverGround(x, z) }`.
  `createScene(setup, { camera })` reçoit aussi la caméra du moteur (pour des éléments qui lui
  font face). `update(delta, time, game)` reçoit `game`, l'état propre au mini-jeu de l'image affichée
  (même retard que les avatars), ou `null`. Options : `firstPerson: true` (vue à la première
  personne : le client envoie `yaw`, verrouille la souris, masque l'avatar local), `pushStyle:
  'electric'` (éclairs à la poussée), `hud(game, self)` → `{ shape, color, label, text, seconds,
  zone }` ou `null` (objectif du HUD ; `self` : position `{ x, z }` du joueur local, `zone` vaut
  `'safe'` ou `'danger'`) et `setDebug(enabled)`.
  Enregistrement : table `MINI_GAMES` de `client-app/minigames/GameManager.js` (tous les
  mini-jeux affichables, y compris ceux de debug).

### Protocoles Holographiques

- Grille de 9×9 dalles (pas 2,4 ; dalle de 2,2 ; zone d'appui de 1,32 autour du centre).
  Un joueur par dalle au départ, en anneau, tourné vers le centre. Manche de **120 s**.
- Formes : cercle, triangle, carré, étoile (cyan, orange, vert néon, magenta ; les mêmes
  couleurs existent pour les joueurs, la forme lève l'ambiguïté).
- Cycle d'une vague : première vague **3 s** après « GO », puis en boucle :
  1. `announce` (3 s) : chaque dalle active reçoit une forme au hasard ; la forme cible est
     tirée. Elle porte au moins 25 % des dalles (au moins une) et au plus assez pour qu'il
     reste des dalles tombées à faire disparaître. Hologramme géant au centre, décompte 3-2-1.
  2. `fall` (2 s) : à t = 0, les dalles sans la forme cible tombent. Tout joueur au-dessus
     d'une dalle tombée est condamné, même en plein saut ; les condamnés d'une même vague
     sont éliminés **au même tick, 0,8 s après la chute** (ex æquo possible).
  3. `rise` (0,6 s) : les dalles remontent. `max(1, 25 %)` des dalles actives disparaissent
     définitivement, **tirées parmi les dalles tombées** (aucune élimination par la
     désintégration), en gardant **au moins 1 dalle**. Une nouvelle vague démarre aussitôt.
- Une dalle tombée n'est plus un appui ; marcher dans le vide ou être projeté hors d'une dalle
  élimine sous la hauteur -8 (au tick de la chute).
- Poussée (`E` ou clic gauche) : onde de choc électrique, portée 2,6, cône de 70° de part et
  d'autre du regard, recharge **2,5 s**. Un joueur touché est projeté d'environ 3,5 unités,
  couché et **étourdi 1 s** : ses entrées sont ignorées (les touches maintenues reprennent
  ensuite), il reste un cylindre solide. Un joueur étourdi ne peut pas être étourdi à
  nouveau. L'élimination est créditée au dernier pousseur pendant 4 s ; le crédit s'efface
  aussi après 1 s de rétablissement au sol.
- Fin de manche : un seul survivant (ou aucun si les derniers tombent ensemble : ils sont
  ex æquo, départagés par les éliminations), ou fin des 120 s : les survivants sont
  départagés par le **nombre d'éliminations causées**, puis ex æquo. Seul, la manche s'arrête
  à l'élimination du joueur.
- Pas de bouton « Simuler fin de manche ».
- **Vue à la première personne** (caméra FPS), dès le compte à rebours :
  - La souris est verrouillée (`PointerLock`) et oriente le regard (sensibilité fixe, bornée
    par événement : au verrouillage, la souris peut livrer un déplacement parasite). Les
    déplacements `ZQSD` / flèches sont relatifs au regard, `Espace` saute. Le client envoie le
    regard (`yaw`) avec ses entrées ; **le serveur oriente l'avatar vers `yaw`**, donc la
    poussée part exactement dans la direction du regard (à l'horizontale ; la hauteur du regard
    n'a pas d'effet). Les bots, sans `yaw`, gardent des entrées dans le repère du monde.
  - L'avatar local n'a plus de corps, de pseudo ni de repère visibles (seul l'anneau au sol
    reste) ; les adversaires sont affichés en entier. Étourdi, la caméra s'abaisse,
    comme celle d'un joueur couché.
  - Échap (ou la perte de la fenêtre) libère la souris : un admin voit alors le panneau de
    debug, les autres une invite « Cliquez pour contrôler la caméra ». Un clic sur la scène
    reprend la souris. Si le navigateur refuse le verrouillage au départ, l'invite s'affiche.
  - Éliminé, le joueur passe en **caméra spectateur** orbitale au-dessus de l'arène (souris
    rendue ; `E` ou clic change de vue). À la fin de la manche, le verrou de la souris est
    rendu et la caméra repasse à la vue par défaut (champ de vision de 45°) pour le tableau
    des scores et le mini-jeu suivant.
  - Retour visuel : réticule au centre, éclair bleu plein écran à la poussée, éclair blanc
    quand le joueur est étourdi.
- **Lisibilité à hauteur d'homme** : plus d'hologramme au-dessus de chaque dalle. Chaque dalle
  porte sa forme gravée à plat, une bordure néon épaisse et un mur de lumière (visible de
  l'extérieur seulement) à la couleur de sa forme ; les murs des dalles sûres (celles de la forme
  cible) sont bien plus hauts, repérables de loin. Les dalles condamnées clignotent en rouge et
  tremblent pendant la dernière seconde. L'hologramme géant du centre fait toujours face à la
  caméra.
- **HUD** : en haut de l'écran, grande forme cible (icône, nom, couleur) avec le décompte
  3-2-1, puis « Chute des dalles ! » ; un indicateur discret « ZONE SÛRE » / « DANGER » indique
  si le joueur est au-dessus d'une dalle qui restera (simple affichage de l'état reçu : une dalle
  de la forme cible soutient la position selon les mêmes zones d'appui que le serveur).
- Bots : après 0,3 à 0,9 s, rejoignent la dalle-cible libre la plus proche (10 % d'erreur),
  contournent les trous, poussent un adversaire à portée toutes les 1,2 à 3 s.

### Debug de la map (admin)

Touche Échap pendant une manche, pour un admin uniquement (en vue à la première personne,
Échap libère d'abord la souris, ce qui ouvre le panneau ; un second Échap le ferme) :
- affichage local (le client ne décide de rien) : indices des dalles (0 à 80) et leur forme,
  zones d'appui, cylindres de collision des avatars ;
- actions serveur (`game:debug`, refusées hors admin et hors manche en cours) : `pause` /
  `resume` (fige ou relance le cycle des vagues), `nextWave`, `dropNow` (pendant
  l'annonce), `resetArena` (remet les 81 dalles). `TestArena` n'en gère aucune.

### Arène de test (réservé à l'admin)

Plus dans la rotation officielle : elle se joue seulement quand l'admin la choisit dans le
lobby. Ses bots restent immobiles.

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
| `room:settings` | C → S | `{ maxPlayers?, gameCount?, debugGame? }` | Réglages (hôte, lobby). `debugGame` : `null` ou `'test-arena'`, admin uniquement |
| `room:addBot` | C → S | aucune | Ajouter un bot (hôte, lobby, salon non complet) |
| `room:removeBot` | C → S | `{ playerId }` | Retirer un bot (hôte, lobby) |
| `admin:login` | C → S | `{ key }` | Activer le mode admin pour cette connexion. Réponse `{ ok: true, admin: true }` |
| `game:debug` | C → S | `{ action }` | Action de debug de la manche (admin) : `pause`, `resume`, `nextWave`, `dropNow`, `resetArena` |
| `tournament:start` | C → S | aucune | Lancer le tournoi (hôte) |
| `tournament:ready` | C → S | aucune | Se déclarer prêt (écran des règles uniquement) |
| `tournament:replay` | C → S | aucune | Revenir au lobby depuis le podium (hôte) |
| `game:simulateEnd` | C → S | aucune | Terminer la manche en cours (hôte) |
| `game:input` | C → S | `{ x, z, jump, action, yaw? }` | Entrées du joueur, sans accusé, envoyées à chaque changement. `x`, `z` entre -1 et 1, `jump` et `action` booléens. Sans `yaw`, `x`, `z` sont dans le repère du monde (`z` positif vers la caméra fixe). Avec `yaw` (radians, direction du regard dans le repère de `ry` : l'avant est `(sin yaw, cos yaw)`), `x` > 0 va à droite du regard et `z` > 0 en arrière ; le serveur oriente alors l'avatar vers `yaw`. `yaw` n'est renvoyé qu'au plus toutes les 33 ms |

Limite de débit par connexion : 20 requêtes en rafale puis 10 par seconde ; 90 `game:input`
par seconde ; `admin:login` : 5 essais en rafale puis 1 toutes les 5 s.

### Serveur → client

| Événement | Sens | Données | Rôle |
|-----------|------|---------|------|
| `room:state` | S → C | `{ code, hostId, inTournament, maxPlayers, gameCount, debugGame, players: [{ id, name, color, connected, bot, score, eliminations }] }` | État du salon, à chaque changement (`debugGame` : `null` ou id du mini-jeu forcé ; un bot est toujours `connected`) |
| `session:replaced` | S → C | `{}` | La place a été reprise par une autre connexion |
| `tournament:phase` | S → C | voir ci-dessous | Changement de phase |
| `tournament:readyState` | S → C | `{ readyIds, playerCount, remainingMs }` : joueurs connectés prêts, nombre de joueurs connectés, attente restante | Pendant les règles, à chaque confirmation, départ, déconnexion ou reconnexion |
| `tournament:countdown` | S → C | `{ value }` : 3, 2, 1, puis 0 pour GO | Compte à rebours |
| `game:state` | S → C | `{ tick, timeMs, timeLeftMs, players: [{ id, x, y, z, ry, alive, grounded, cooldown, stun? }], game? }` | État de la manche, jusqu'à 30 fois par seconde |
| `game:event` | S → C | `{ type: 'jump', playerId }`, `{ type: 'push', playerId, hits }`, `{ type: 'eliminated', playerId, by }` (`by` peut valoir `null`), puis pour « Protocoles Holographiques » : `{ type: 'stun', playerId, by }`, `{ type: 'waveTick', value }` (3, 2, 1), `{ type: 'tilesFall', tiles }`, `{ type: 'tilesRise' }`, `{ type: 'tilesVanish', tiles }` | Événement ponctuel (effets, sons). `tiles` : indices de dalles (0 à 80) |

`cooldown` vaut de 0 (poussée prête) à 1 ; `hits` liste les identifiants touchés. `stun` (0 à 1,
fraction d'étourdissement restante) n'existe que pour les mini-jeux qui étourdissent ; `playerId`
de l'événement `stun` est le joueur étourdi, `by` celui qui l'a touché.

`game` (optionnel, propre au mini-jeu) pour « Protocoles Holographiques » :
`{ wave, stage, stageMs, target, paused, tiles }` où `stage` vaut `idle` (avant la première
vague), `announce`, `fall` ou `rise`, `stageMs` le temps restant de l'étape, `target` l'indice de
la forme cible (-1 avant la première vague), et `tiles` une chaîne de 81 caractères, un par dalle :
`0` à `3` (indice de la forme dans `setup.shapes`), `.` (pas encore de forme), `v` (dalle tombée qui
se désintègre) ou `-` (dalle disparue). `setup` : `{ grid, pitch, tileHalf, supportHalf, shapes,
announceMs, fallMs, riseMs, firstWaveMs }`.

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
