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
    HolographicProtocolsBot.js  Pilote des bots de « Protocoles Holographiques »
    HangarEscape.js          Mini-jeu « Traversée sous Haute Surveillance » et ses rotations
    HangarMap.js             Carte du hangar : obstacles, poste de tir, sas
    HangarEscapeBot.js       Pilotes des bots du hangar : Fuyard et Chasseur
    HangarPaths.js           Grille de déplacement des bots du hangar : visibilité et chemins
    shared/
      avatarPhysics.js       Physique des avatars sur plateforme (vue plongeante)
      boxPhysics.js          Physique parmi des obstacles, accroupissement, lancer de rayon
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
    input.js                 Clavier et souris, capture de la souris en vue subjective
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
    HangarEscape.js          Décor du hangar
    HangarView.js            Vue subjective du hangar : caméra, lasers, tirs, HUD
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
    de marche est lissée ;
  - en vue subjective, la caméra suit la position ainsi rejouée, mais l'orientation du
    regard répond sans délai à la souris.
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

- L'hôte ajoute ou retire des bots **dans le lobby** (boutons « + Ajouter un Bot » et
  « - Retirer un Bot », qui retire le dernier ajouté). Un bot occupe une place (capacité de
  3 à 8 joueurs) et prend la première couleur libre.
- Pseudo : `[BOT] ` suivi du premier nom libre de la liste `NEXUS`, `VEX`, `ORION`, `KORA`,
  `NOVA`, `ATLAS`, `LYRA`, `ZEPHYR`. Le préfixe `[BOT]` est interdit aux joueurs : le client le
  refuse et le serveur le retire.
- Quand un salon est complet et contient des bots, un joueur qui arrive prend la place du
  dernier bot au lieu d'être refusé.
- Un bot est toujours connecté, n'est jamais hôte, reçoit des points et figure dans les
  scores et le podium. Il reste dans le salon après « Rejouer ».
- Dans un mini-jeu, un bot compte comme un joueur (formule et tours de Chasseur compris).
- Un bot est prêt d'office sur l'écran des règles et figure dans le compteur « Prêt ».
- Un bot n'envoie que des entrées de joueur (celles de `game:input`) : la manche lui applique
  les mêmes collisions, recharges et blocages qu'à un humain.
- Le serveur calcule ces entrées à chaque pas, d'après l'état diffusé aux joueurs, avec un
  module « pilote » propre à chaque mini-jeu. Un mini-jeu sans pilote a des bots immobiles.

### Mode admin

- Le client envoie la clé saisie à l'écran d'accueil (« Mode admin ») avec `admin:login` ;
  le serveur la compare à `ADMIN_KEY` en temps constant (5 essais, puis 1 toutes les 5 s).
  Le client la mémorise sur l'ordinateur et la renvoie après une reconnexion.
- Le droit admin est tenu par le serveur, par connexion. Il donne accès au panneau de debug
  de la manche (touche Échap), voir « Debug de la map ».

### Hôte et déconnexions

- Si l'hôte quitte ou perd la connexion, le rôle passe au joueur connecté présent depuis le
  plus longtemps. L'ancien hôte ne le récupère pas à son retour.
- Dans le lobby, une déconnexion libère la place immédiatement.
- Pendant un tournoi, la place et les points sont réservés **60 s**. Le joueur revenu à temps
  reprend à la manche suivante.
- Une déconnexion pendant une manche vaut élimination, sauf règle propre au mini-jeu.
- Un départ volontaire libère la place immédiatement.
- Une reconnexion avec la même session ferme l'ancienne connexion.

### Tournoi

- Le panneau « Configuration de la partie » du lobby est modifié par l'hôte seul et visible
  de tous en temps réel. Il propose deux modes :
  - **Tournoi aléatoire** (par défaut) : **3, 5 ou 7 manches** (3 par défaut). Ici, une
    manche est un mini-jeu complet. Les mini-jeux sont tirés au hasard : chacun sort une fois
    avant qu'aucun ne revienne, et aucun n'est joué deux fois de suite. Avec deux mini-jeux,
    ils alternent et seul le premier est tiré. Une partie de 7 manches peut durer 30 à 40
    minutes.
  - **Sélection personnalisée** : une case par mini-jeu, toutes cochées au départ. Chaque
    mini-jeu coché est joué **une fois**, dans l'ordre du registre. Sans aucune case cochée,
    « Lancer la partie » est grisé (« Sélectionnez au moins un mini-jeu ») et le serveur
    refuse le lancement.
- La liste des mini-jeux est fixée au lancement (`buildPlaylist`,
  `server/minigames/GameManager.js`) ; un nouveau lancement refait le tirage. Les réglages
  sont conservés après « Rejouer ».
- Ordre du registre (`MINI_GAMES`) : « Protocoles Holographiques » puis « Traversée sous
  Haute Surveillance ».
- Un mini-jeu se joue en **2 manches**, sauf s'il fixe lui-même sa suite de manches (voir
  « Mini-jeux à rotations »).
- Déroulement de chaque manche : écran des règles (10 s au plus) → compte à rebours
  `3, 2, 1, GO` → manche → tableau des scores (5 s). Après la dernière manche : podium final.
- **Bouton « Prêt »** (écran des règles) : chaque joueur se déclare prêt et tous voient le
  compteur (`2 / 4 joueurs prêts`).
  - Les joueurs connectés comptent tous, bots compris, et les bots sont prêts d'office. Dès
    que tous les humains sont prêts (même seul), l'attente restante passe à **2 s**. Sans
    aucun humain connecté, elle n'est pas raccourcie.
  - La confirmation ne s'annule pas. Elle est remise à zéro à chaque écran des règles et
    conservée si le joueur se reconnecte pendant ce même écran.
  - Le départ ou la déconnexion du dernier joueur non prêt raccourcit aussi l'attente.
  - Le délai n'est jamais rallongé : ni s'il reste déjà moins de 2 s, ni au retour d'un
    joueur qui n'est pas prêt.
- Participent à une manche les joueurs connectés au début du compte à rebours.
- La manche s'arrête à la fin du temps du mini-jeu, ou quand il reste au plus un survivant
  (seul : quand le joueur est éliminé), sauf si le mini-jeu fixe sa propre condition de fin.
- Les points s'additionnent d'une manche à l'autre.
- Après le podium, l'hôte peut rejouer : retour au lobby, points remis à zéro, joueurs
  déconnectés retirés.

### Mini-jeux à rotations

Un mini-jeu qui fixe sa propre suite de manches (appelées ici « rotations ») suit ce
déroulement :

- Un seul écran des règles, avec le bouton « Prêt », avant la première rotation.
- Chaque rotation commence par une **préparation** qui remplace le compte à rebours. La
  simulation tourne déjà et le `3, 2, 1, GO` occupe les dernières secondes.
- Après **chaque** rotation, dernière comprise, un tableau provisoire (5 s) montre le cumul
  des performances, sans points officiels. La rotation suivante s'enchaîne sans écran des
  règles.
- Une fois la suite terminée, le tableau final (5 s) classe les joueurs à la performance et
  distribue les **points officiels une seule fois**.
- Les participants sont fixés à chaque rotation : les joueurs connectés au début de sa
  préparation.

### Déplacements et collisions

Règles communes aux mini-jeux :

- Accélération et freinage progressifs (environ 0,3 s pour atteindre la pleine vitesse).
  Contrôle réduit en l'air.
- Les avatars sont des **cylindres solides**.
- Au contact, seul le joueur qui avance est bloqué ; il glisse tangentiellement autour de
  l'autre. **Aucune force n'est transmise** : un joueur ne pousse ni ne fait glisser un
  autre en le percutant.
- Seule une action de mini-jeu (la poussée) déplace un autre joueur. L'élan d'un joueur
  poussé s'arrête au contact d'un tiers, sans lui être transmis.
- Un joueur retombé sur la tête d'un autre glisse seul sur le côté.

Deux modules les appliquent, dans `server/minigames/shared/` :

| Module | Usage | Avatar | Particularités |
|--------|-------|--------|----------------|
| `avatarPhysics.js` | Plateforme en vue plongeante | rayon 0,55, hauteur 1,8 ; 8 unités par seconde | Poussée ; un joueur en train de tomber dans le vide ne gêne plus personne |
| `boxPhysics.js` | Obstacles (boîtes alignées sur les axes) | rayon 0,5, hauteur 1,9, ou 1,1 accroupi ; vitesse fixée par le mini-jeu | Contre le décor, l'avatar occupe un carré de 1 de côté ; se relever exige de la place au-dessus de la tête ; lancer de rayon pour les tirs |

### Classements et points

- Barème fixe, attribué selon la position à la fin de chaque manche (mini-jeu à rotations :
  selon la position au classement de l'épreuve, une seule fois) :

| Position | 1er | 2e | 3e | 4e | 5e | 6e | 7e | 8e |
|----------|-----|----|----|----|----|----|----|----|
| Points   | 10  | 8  | 6  | 4  | 3  | 2  | 1  | 0  |

- Avec moins de 8 joueurs, seules les premières positions du barème sont attribuées.
- Classement d'une manche : les survivants devant les éliminés, puis l'élimination la plus
  tardive.
- **Égalité dans une manche** : le joueur qui a causé le plus d'éliminations pendant la
  manche passe devant. Si l'égalité persiste, les joueurs sont **ex æquo** (places 1, 1, 3)
  et reçoivent les points de leur place.
- Classement d'un mini-jeu à rotations : performance cumulée, puis éliminations causées sur
  l'ensemble des rotations, puis ex æquo. Ces éliminations comptent au classement du
  tournoi.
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
| `hangar-escape` | Traversée sous Haute Surveillance | `server/minigames/HangarEscape.js` (+ `HangarMap.js`) | `client-app/minigames/HangarEscape.js` (+ `HangarView.js`) | Meilleure performance cumulée sur toutes les rotations |

### Contrat d'un mini-jeu

**Serveur** : `{ id, name, rules, durationMs, allowSimulateEnd, create(playerIds) }`.
`create` renvoie une manche exposant `getSetup()`, `setInput(playerId, input, live)`,
`removePlayer(playerId)`, `step(dt, { live, timeMs })` →
`{ events, eliminations: [{ playerId, by }] }` et `getState()`.
Enregistrement : liste `MINI_GAMES` de `server/minigames/GameManager.js`.

Compléments facultatifs du module :

- `prepMs` : préparation à la place du compte à rebours (simulation avec `live: false`,
  `timeMs` négatif).
- `roundUnit` : nom d'une manche à l'écran (« Manche » par défaut).
- `createSeries(playerIds)`, à la place de `create` : suite de manches propre au mini-jeu.
  La série expose `roundCount`, `nextRound(connectedIds)` → `{ playerIds, round }` ou
  `null` quand elle est terminée, `recordRound(report)` et `getStats()` →
  `[{ id, performance, kills, saved, bonus, gain }]`.

Compléments facultatifs de la manche : `removePlayer` renvoie `false` quand le départ ne
vaut pas élimination ; `isOver()` remplace la condition de fin par défaut ; `getReport()`
fournit le bilan transmis à `recordRound` ; `getGameState()` donne l'état propre au
mini-jeu, envoyé dans `game:state.game` ; `debug(action)` exécute une action admin
(`false` si refusée). Les joueurs de `getState()` peuvent porter des champs en plus.

**Pilote des bots** (facultatif) : un module `<MiniJeu>Bot.js` par mini-jeu, exportant
`createPilot({ playerId, setup, shared, random? })` → `{ think(state, dt) }`, qui renvoie une
entrée de `game:input`. Le gestionnaire central crée un pilote par bot et par manche
(`shared` est un objet commun aux pilotes d'une même manche) et l'appelle à chaque pas avec
l'état diffusé aux joueurs. Un pilote ne lit que cet état et `setup`. Enregistrement : table
`BOT_PILOTS` de `server/minigames/GameManager.js`.

**Client** : `{ id, controlsHint, createScene(setup), createView? }`. `createScene` renvoie
`{ group, update(delta, time, game), isOverGround(x, z) }`, où `game` est l'état propre au
mini-jeu de l'image affichée (même retard que les avatars), ou `null`. Au besoin :
`viewpoints` (cadrages de la caméra), `setPrep(prep)`, `hud(game)` →
`{ shape, color, label, text, seconds }` ou `null` (objectif du HUD) et `setDebug(enabled)`.
Facultatifs sur le module : `pushStyle: 'electric'` (éclairs à la poussée) et
`hitbox: { radius, height, crouchedHeight? }` (cylindre affiché en mode debug).
Enregistrement : table `MINI_GAMES` de `client-app/minigames/GameManager.js`.

`createView({ setup, selfId, effects, readLook })` est réservé aux mini-jeux en vue
subjective. Il renvoie `{ group, role, controls, blindDuringPrep, controlsHint,
pushState(state), update(delta, shown, fighters), driveCamera(camera, delta),
handleEvent(event, fighter), isFollowable(player), describeHud(state, prep) }`. `controls`
vaut `{ mouseAction, keyAction, canZoom, zoomSensitivity }` : ce qui déclenche `action`
(clic gauche, touche `E`), le droit de zoomer et la sensibilité en zoom.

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
- Bots (`HolographicProtocolsBot.js`) :
  - après 0,4 à 0,8 s de réaction à l'annonce, ils rejoignent une dalle cible proche et peu
    occupée, en ne marchant que sur des dalles en place, puis s'y maintiennent jusqu'à la
    vague suivante ;
  - une fois sur dix, ils choisissent une dalle moins bonne ; ils ne visent pas toujours le
    centre ;
  - ils ne sautent pas : sans chemin à pied vers une dalle cible, ils restent sur place ;
  - ils ne poussent qu'un joueur juste devant eux et à portée, après 0,2 à 0,6 s, avec au
    moins 0,8 à 2 s entre deux poussées, sans se retourner pour chasser.

### Debug de la map (admin)

Touche Échap pendant une manche, pour un admin uniquement :
- affichage local (le client ne décide de rien) : indices des dalles (0 à 80) et leur forme,
  zones d'appui, cylindres de collision des avatars ;
- actions serveur (`game:debug`, refusées hors admin et hors manche en cours) : `pause` /
  `resume` (fige ou relance le cycle des vagues), `nextWave`, `dropNow` (pendant
  l'annonce), `resetArena` (remet les 81 dalles). Les autres mini-jeux n'en gèrent aucune.

### Traversée sous Haute Surveillance

Mini-jeu à rotations en vue subjective. Les **Fuyards** traversent le hangar pour atteindre
le sas ; les **Chasseurs** tirent depuis la baie vitrée.

**Rotations des Chasseurs**

- Le nombre N de joueurs connectés à la fin des règles fixe la formule : 1 Chasseur par
  rotation si N ≤ 5, 2 si N ≥ 6. L'ordre de passage est tiré au sort et chacun passe
  Chasseur au moins une fois. Si N = 7, le dernier duo est complété par tirage au sort, et
  tout ce que fait le joueur désigné deux fois compte.
- Seul (sans bot) : 2 rotations, sans adversaire simulé. D'abord en Fuyard sans Chasseur, puis en
  Chasseur, tir libre jusqu'à la fin du temps.

**Hangar** (`HangarMap.js`, envoyé au client : les obstacles affichés sont ceux des
collisions et des tirs)

- 28 de large, 60 de long, 14 de haut. Caisses, murets, piliers de réacteurs, contreforts
  et deux conduits où l'on n'entre qu'accroupi.
- Poste de tir derrière la baie vitrée, plancher à la hauteur 6,3 : les Chasseurs ne peuvent
  pas le quitter.
- Sas de sortie au pied du mur, sous la baie (6 de large). Un Fuyard est sauvé dès que son
  centre y entre, sous la hauteur 2,2.
- Départ des Fuyards à l'opposé, derrière une barrière pendant la préparation.

**Déroulement d'une rotation**

- Préparation de 5 s. Les Fuyards voient leur rôle et se déplacent, sautent et
  s'accroupissent dans la zone de départ. Les Chasseurs sont **aveuglés** (écran opaque :
  rôle, `Rotation k/N`, décompte) et le serveur ignore leurs déplacements, visée, zoom et
  tirs. La vue leur est rendue au `GO`.
- Action de 60 s au plus. La rotation s'arrête dès que tous les Fuyards sont sauvés ou
  éliminés. Un Fuyard encore en jeu à la fin du temps ne marque rien.
- Bouton « Simuler fin de manche » disponible pour l'hôte.

**Commandes**

- Cliquer capture la souris (ce clic ne déclenche aucune action), `Échap` la libère.
  `ZQSD` ou flèches pour bouger, `Espace` pour sauter.
- Fuyards : 6 unités par seconde, 3 accroupi. `E` **maintenu** pour s'accroupir (le clic
  gauche n'accroupit pas).
- Chasseurs : 4 unités par seconde. Clic gauche : tir. Clic droit : active ou coupe le zoom
  (champ de 70° à 20°, sensibilité réduite). Perdre la capture de la souris coupe le zoom.
- La souris reste capturée d'une rotation à l'autre pour les joueurs encore en jeu à la fin ;
  elle est libérée pour les joueurs éliminés ou sauvés, et au classement final.

**Tir et laser**

- Tir instantané, recharge de 1,5 s ; un clic pendant la recharge est ignoré. Il touche le
  Fuyard le plus proche situé devant le premier obstacle, et un seul. Hitbox : cylindre de
  rayon 0,5, haut de 1,9 debout et de 1,1 accroupi.
- Compensation du retard : le serveur juge le tir sur les positions à la date `viewTime`
  affichée chez le tireur, en remontant de 400 ms au plus.
- Laser rouge **uniquement en zoom** (tirer sans zoom reste permis). Il s'arrête sur le
  décor. Les autres joueurs et les spectateurs le voient ; son auteur ne voit pas le sien.

**Affichage**

- Son propre avatar est masqué. Les Chasseurs en jeu ne voient ni pseudo ni repère au sol.
  Entre Fuyards en jeu, le décor cache les pseudos.
- Un Fuyard éliminé ou sauvé passe en spectateur : vue d'ensemble, puis suivi des Fuyards
  encore en jeu (clic ou `E`). La caméra plongeante revient pour les autres mini-jeux.

**Déconnexions**

- Un Fuyard déconnecté en cours de rotation est éliminé ; aucun Chasseur n'en est crédité.
- Un Chasseur qui se déconnecte a passé son tour et garde ses points. S'il n'en reste aucun,
  la rotation s'arrête et les Fuyards encore en jeu sont sauvés (+3), sans bonus.
- Un tour dont tous les Chasseurs prévus sont absents est sauté. Un joueur connecté qui n'a
  pas été Chasseur et n'a plus de tour prévu (absent au début du mini-jeu ou à son tour) en
  reçoit un à la fin ; le total `Rotation k/N` augmente alors.
- Un joueur revenu reprend à la rotation suivante et conserve sa performance.

**Points**

| Performance | Points |
|-------------|--------|
| Fuyard sauvé | +3 |
| Élimination en tant que Chasseur | +2 |
| Premier Fuyard au sas dans la rotation (tous en cas d'arrivée au même pas) | +1 |

Après la dernière rotation, le classement de l'épreuve (performance, puis éliminations
causées, puis ex æquo ; tous premiers si personne n'a marqué) distribue le barème officiel.
Tout joueur encore dans le salon ayant disputé au moins une rotation est classé.

**Bots** (`HangarEscapeBot.js`, chemins et visibilité dans `HangarPaths.js`)

- Fuyard :
  - pendant la préparation, il s'agite dans la zone de départ ; au `GO`, il s'élance après
    0,6 s au plus ;
  - il suit un chemin calculé sur la carte, qui préfère les zones peu visibles depuis la
    baie et l'abri des murets, avec des préférences propres à chaque bot ;
  - il s'accroupit 0,6 à 1,5 s derrière les murets qu'il longe, et tant qu'il est dans un
    conduit ; il ne saute pas ;
  - ralenti sous 1 unité par seconde pendant 1 s, il s'écarte et recalcule sa route.
- Chasseur :
  - immobile pendant la préparation ; sans cible, il balaie le hangar du regard et change de
    poste de temps en temps ;
  - il ne vise que des Fuyards réellement visibles, après 0,35 à 0,7 s de réaction, et garde
    0,5 s en mémoire une cible qui disparaît ;
  - sa visée tourne à 2,5 radians par seconde au plus, avec une erreur qui se resserre
    pendant le suivi ;
  - il zoome pour viser (son laser prévient la cible) et tire dès que la recharge est prête
    et la cible alignée, en transmettant `viewTime` comme un joueur ;
  - deux bots Chasseurs évitent de viser la même cible.
- Réglage mesuré entre bots : 43 à 46 % de tirs réussis.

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
| `room:settings` | C → S | `{ maxPlayers?, mode?, gameCount?, selectedGames? }` : `mode` vaut `tournament` ou `custom`, `gameCount` 3, 5 ou 7, `selectedGames` une liste d'identifiants connus sans doublon (vide permis) | Réglages (hôte, lobby) |
| `room:addBot` | C → S | aucune | Ajouter un bot (hôte, lobby, salon non complet) |
| `room:removeBot` | C → S | aucune | Retirer le dernier bot ajouté (hôte, lobby) |
| `admin:login` | C → S | `{ key }` | Activer le mode admin pour cette connexion. Réponse `{ ok: true, admin: true }` |
| `game:debug` | C → S | `{ action }` | Action de debug de la manche (admin) : `pause`, `resume`, `nextWave`, `dropNow`, `resetArena` |
| `tournament:start` | C → S | aucune | Lancer le tournoi (hôte) |
| `tournament:ready` | C → S | aucune | Se déclarer prêt (écran des règles uniquement) |
| `tournament:replay` | C → S | aucune | Revenir au lobby depuis le podium (hôte) |
| `game:simulateEnd` | C → S | aucune | Terminer la manche en cours (hôte) |
| `game:input` | C → S | `{ x, z, jump, action, zoom?, yaw?, pitch?, viewTime? }` | Entrées du joueur, sans accusé, envoyées à chaque changement |

Champs de `game:input` :

- `x`, `z` : entre -1 et 1. En vue plongeante, `z` est positif vers la caméra ; en vue
  subjective, ils sont relatifs au regard (`x` vers la droite, `z` vers l'arrière).
- `jump`, `action` : booléens. `action` vaut poussée, accroupissement ou tir selon le
  mini-jeu et le rôle.
- Vue subjective seulement : `zoom` (booléen), `yaw` et `pitch` (radians ; lacet 0 vers la
  baie, ramené dans [-π, π[ ; tangage positif vers le haut, borné à ±1,5), `viewTime` (date
  de la manche affichée, en millisecondes, absente tant qu'aucun état n'est affiché). Le
  seul mouvement du regard est envoyé au plus 30 fois par seconde.

Limite de débit par connexion : 20 requêtes en rafale puis 10 par seconde ; 90 `game:input`
par seconde ; `admin:login` : 5 essais en rafale puis 1 toutes les 5 s.

### Serveur → client

| Événement | Sens | Données | Rôle |
|-----------|------|---------|------|
| `room:state` | S → C | `{ code, hostId, inTournament, maxPlayers, mode, gameCount, selectedGames, games: [{ id, name }], players: [{ id, name, color, connected, bot, score, eliminations }] }` | État du salon, à chaque changement (un bot est toujours `connected`) |
| `session:replaced` | S → C | `{}` | La place a été reprise par une autre connexion |
| `tournament:phase` | S → C | voir ci-dessous | Changement de phase |
| `tournament:readyState` | S → C | `{ readyIds, playerCount, remainingMs }` : joueurs connectés prêts, nombre de joueurs connectés, attente restante | Pendant les règles, à chaque confirmation, départ, déconnexion ou reconnexion |
| `tournament:countdown` | S → C | `{ value }` : 3, 2, 1, puis 0 pour GO | Compte à rebours |
| `game:state` | S → C | `{ tick, timeMs, timeLeftMs, players: [{ id, x, y, z, ry, alive, grounded, cooldown }], game? }` (champs en plus selon le mini-jeu) | État de la manche, jusqu'à 30 fois par seconde, préparation comprise |
| `game:event` | S → C | `{ type, ... }`, voir ci-dessous | Événement ponctuel (effets, sons) |

`x`, `y`, `z` désignent les pieds de l'avatar et `ry` son orientation (0 vers les `z`
positifs). `cooldown` vaut de 0 (poussée ou tir prêt) à 1. `timeMs` est négatif pendant une
préparation.

Champs de joueur ajoutés par `hangar-escape` : `pitch`, `crouched`, `escaped`, `zoom`,
`beam` (longueur du laser, 0 sans laser). `alive` vaut `false` dès que le joueur n'est plus
en jeu (éliminé, sauvé ou parti). Champ ajouté par `holographic-protocols` : `stun` (0 à 1,
fraction d'étourdissement restante).

| `type` | Données en plus | Mini-jeu |
|--------|-----------------|----------|
| `jump` | `playerId` | tous |
| `eliminated` | `playerId`, `by` (peut valoir `null`) | tous |
| `push` | `playerId`, `hits` : identifiants touchés | `holographic-protocols` |
| `shot` | `playerId`, `from: { x, y, z }`, `to: { x, y, z }`, `hit` (identifiant ou `null`) | `hangar-escape` |
| `escaped` | `playerId` | `hangar-escape` |
| `stun` | `playerId` (joueur étourdi), `by` (auteur) | `holographic-protocols` |
| `waveTick` | `value` : 3, 2, 1 | `holographic-protocols` |
| `tilesFall` | `tiles` : indices de dalles (0 à 80) | `holographic-protocols` |
| `tilesRise` | aucune | `holographic-protocols` |
| `tilesVanish` | `tiles` | `holographic-protocols` |

`game` (propre au mini-jeu) pour `holographic-protocols` :
`{ wave, stage, stageMs, target, paused, tiles }` où `stage` vaut `idle` (avant la première
vague), `announce`, `fall` ou `rise`, `stageMs` le temps restant de l'étape, `target`
l'indice de la forme cible (-1 avant la première vague), et `tiles` une chaîne de
81 caractères, un par dalle : `0` à `3` (indice de la forme dans `setup.shapes`), `.` (pas
encore de forme), `v` (dalle tombée qui se désintègre) ou `-` (dalle disparue). Son
`setup` : `{ grid, pitch, tileHalf, supportHalf, shapes, announceMs, fallMs, riseMs,
firstWaveMs }`.

Données de `tournament:phase` :

| `phase` | Champs |
|---------|--------|
| `lobby` | aucun autre |
| `rules`, `countdown`, `playing`, `scores`, `podium` | `durationMs`, `remainingMs`, `round: { gameNumber, gameCount, roundNumber, roundsPerGame, unit, isLast }`, `game: { id, name, rules }` |
| `rules` en plus | `ready: { readyIds, playerCount }` (`durationMs` reste à 10 000 même si l'attente est raccourcie) |
| `countdown`, `playing` en plus | `setup` (propre au mini-jeu), `state` (comme `game:state`), `canSimulateEnd` |
| `scores` en plus | `results: [{ id, name, color, rank, points, eliminations, survived }]` (`rank` vaut `null` pour un absent), `standings` |
| `scores` d'un mini-jeu à rotations | `interim` (booléen), `results: [{ id, name, color, rank, points, eliminations, saved, bonus, performance, gain }]` (cumuls sur le mini-jeu, `gain` : performance de la dernière rotation ; `points` vaut 0 si `interim`), `standings` |
| `podium` en plus | `standings` |

`standings` : `[{ id, name, color, score, eliminations, rank }]`.

`round.unit` vaut « Manche » ou « Rotation ». `roundsPerGame` vaut 2, ou le nombre de
rotations (`null` sur l'écran des règles d'un mini-jeu à rotations, où il n'est pas encore
connu). `isLast` signale que la manche clôt le tournoi (mini-jeu à rotations : vrai
seulement sur son tableau final). Avec une préparation, la phase `countdown` dure `prepMs`
(5 000 pour `hangar-escape`).

`setup` de `hangar-escape` : `{ map, sniperIds, eye: { standing, crouched } }`, où `map`
vaut `{ halfWidth, halfLength, height, booth, window, volume, sniperArea, exit, startZone,
boxes: [{ kind, x0, x1, y0, y1, z0, z1 }] }`.

## 7. Commandes Claude Code

| Commande | Usage |
|----------|-------|
| `/nouveau-minijeu <idée>` | Planifier, faire valider, puis coder un mini-jeu |
| `/debug <description du bug>` | Tracer un bug de bout en bout et le corriger |
