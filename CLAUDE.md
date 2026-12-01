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
  server.js                  Point d'entrée : Express, Socket.io, CORS, limites de débit
  config.js                  Constantes de règles (salons, tournoi, durées, points)
  validation.js              Validation de tous les messages reçus
  RoomManager.js             Salons, Admin, réglages, chat, bots, déconnexion et reconnexion
  package.json
  package-lock.json
  minigames/                 Un module par mini-jeu + gestionnaire central
    GameManager.js           Gestionnaire central et déroulement du tournoi
    scoring.js               Classements et points
    HolographicProtocols.js  Mini-jeu « Protocoles Holographiques »
    HolographicProtocolsBot.js  Pilote des bots de « Protocoles Holographiques »
    HangarEscape.js          Mini-jeu « Traversée sous Haute Surveillance » et ses rotations
    HangarMap.js             Carte du hangar : zones, obstacles, poste de tir, sas
    HangarEscapeBot.js       Pilotes des bots du hangar : Fuyard et Chasseur
    HangarPaths.js           Grille de déplacement des bots du hangar : visibilité et chemins
    OrbitalBombardment.js    Mini-jeu « Bombardement Orbital » : duel, orbes et boucliers
    OrbitalArena.js          Géométrie de l'arène : plateformes, murets, rapprochement
    OrbitalBallistics.js     Trajectoire des orbes, contacts et visée
    OrbitalBombardmentBot.js  Pilote des bots de « Bombardement Orbital »
    NoyauInstable.js         Mini-jeu « Noyau Instable » : bombe portée, dash, bond
    ReactorArena.js          Salle du réacteur : deux niveaux, rampes, tremplins
    NoyauInstableBot.js      Pilote des bots de « Noyau Instable »
    BalayageLaser.js         Mini-jeu « Balayage Laser » : pilier rotatif, phases
    LaserArena.js            Anneau de confinement, lasers, dalles électrifiées
    BalayageLaserBot.js      Pilote des bots de « Balayage Laser »
    ZoneQuarantaine.js       Mini-jeu « Zone de Quarantaine » : oxygène, dôme, onde
    QuarantineArena.js       Pont du croiseur, abris, dôme mobile
    ZoneQuarantaineBot.js    Pilote des bots de « Zone de Quarantaine »
    GhostProtocol.js         Mini-jeu « Protocole Fantôme » : bruit, sonar, ruée plasma
    GhostArena.js            Labyrinthe généré de « Protocole Fantôme »
    GhostProtocolBot.js      Pilote des bots de « Protocole Fantôme »
    SentinelEye.js           Mini-jeu « L'Œil de la Sentinelle » : phases, tirs, brouillage
    SentinelArena.js         Hall de la Sentinelle : obstacles, départ, terminal
    SentinelEyeBot.js        Pilote des bots de « L'Œil de la Sentinelle »
    ZeroGravity.js           Mini-jeu « Gravité Zéro » : gravité variable, canon à impulsion
    DebrisField.js           Champ de débris flottants de « Gravité Zéro »
    ZeroGravityBot.js        Pilote des bots de « Gravité Zéro »
    MeteorRain.js            Mini-jeu « Pluie de Météores » : cibles, impacts, bulle
    MeteorArena.js           Plateforme en plaques destructibles
    MeteorRainBot.js         Pilote des bots de « Pluie de Météores »
    shared/
      gridPath.js            Chemins sur grille (labyrinthe de « Protocole Fantôme »)
      avatarPhysics.js       Physique des avatars sur plateforme (vue plongeante)
      boxPhysics.js          Physique parmi des obstacles, accroupissement, lancer de rayon
      fpsMath.js             Outils communs des mini-jeux FPS : angles, distances, déplacement
client-app/                  Application de bureau
  main.js                    Processus principal Electron (fenêtre, presse-papiers)
  preload.js                 Pont sécurisé `window.desktop`
  updater.js                 Mise à jour de l'application installée, au lancement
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
    input.js                 Clavier et souris, touches modifiables, capture de la souris en vue subjective
  engine/
    fpsKit.js                Socle des vues subjectives des nouveaux mini-jeux : caméra, mains, HUD
    three.js                 Point d'import unique de Three.js
    shapes.js                Les 4 formes holographiques (scène 3D et HUD)
    stage.js                 Rendu, lumières, ombres, caméras
    background.js            Décor spatial
    avatar.js                Avatars et pseudos flottants
    effects.js               Effets visuels
    dispose.js               Libération des ressources 3D
  ui/
    ui.js                    Écrans, HUD, tableaux, podium
    lobby.js                 Salon : équipage, réglages de la partie, chat et émotes
    admin.js                 Menu Admin en jeu
    killfeed.js              Fil des éliminations pendant les manches
    dom.js                   Outils DOM, boutons à confirmation, pseudos et badge Admin
    colors.js                Les 8 couleurs néon
    update.js                Écran de mise à jour : progression et messages
    keybindings.js           Menu « Touches » : changer la touche de chaque action
    scoreboard.js            Tableau des scores affiché en maintenant TAB
  minigames/                 Un module par mini-jeu + gestionnaire central
    GameManager.js           Gestionnaire central et affichage interpolé des avatars
    HolographicProtocols.js  Scène de « Protocoles Holographiques » : dalles et effets
    HolographicView.js       Vue subjective de « Protocoles Holographiques » : caméra, HUD
    HangarEscape.js          Décor du hangar
    HangarTextures.js        Textures du hangar dessinées sur des canvas
    HangarLights.js          Éclairage du hangar : faisceaux, balises du sas, poussière
    HangarView.js            Vue subjective du hangar : caméra, lasers, tirs, HUD
    OrbitalBombardment.js    Décor de « Bombardement Orbital » : plateformes, murets, vide
    OrbitalOrbs.js           Orbes en vol et en main, boucliers, barres de vie
    OrbitalView.js           Vue subjective de « Bombardement Orbital » : caméra, effets, HUD
    NoyauInstable.js         Décor de « Noyau Instable » : salle du réacteur, rampes, tremplins
    NoyauView.js             Vue subjective de « Noyau Instable » : bombe, halo rouge, HUD
    BalayageLaser.js         Décor de « Balayage Laser » : anneau, pilier, lasers, dalles
    BalayageView.js          Vue subjective de « Balayage Laser » : caméra, glissade, HUD
    ZoneQuarantaine.js       Décor de « Zone de Quarantaine » : pont, tempête, dôme
    QuarantineView.js        Vue subjective de « Zone de Quarantaine » : oxygène, onde, HUD
    GhostProtocol.js         Décor de « Protocole Fantôme » : labyrinthe sombre, néons
    GhostView.js             Vue subjective de « Protocole Fantôme » : anneaux de bruit, sonar, ruée
    SentinelEye.js           Décor de « L'Œil de la Sentinelle » : hall, tourelle, terminal
    SentinelView.js          Vue subjective de la Sentinelle : faisceau, micro-bouclier, HUD
    ZeroGravity.js           Décor de « Gravité Zéro » : débris flottants, vide
    ZeroGravityView.js       Vue subjective de « Gravité Zéro » : gravité, canon, HUD
    MeteorRain.js            Décor de « Pluie de Météores » : plaques, cercles d'alerte, météores
    MeteorView.js            Vue subjective de « Pluie de Météores » : bulle, HUD
```

Les dossiers `node_modules/` et `client-app/dist/` (installateur généré) ne sont pas
versionnés. À la racine, le fichier `render.yaml` décrit l'hébergement du serveur (voir
« Déploiement ») et `.github/workflows/publication.yml` la publication du jeu (voir
« Publication et mise à jour automatiques ») : ce sont des fichiers de configuration, pas du
code du jeu.

### `server/`

- Stack : Node.js, Express, Socket.io (ES Modules). Port : `process.env.PORT || 3000`.
- **Le serveur fait autorité** sur les positions, les collisions, les éliminations et les timers.
- Le serveur ne fait jamais confiance au client : celui-ci envoie des intentions (entrées du
  joueur), le serveur les vérifie, calcule le résultat et le diffuse.
- Les droits d'un joueur (Admin du salon, mode développeur) sont déterminés par le serveur à
  partir de la connexion, jamais à partir du contenu d'un message.
- Le serveur calcule aussi les classements et les points.
- La simulation avance à pas fixe, 30 fois par seconde.
- Routes HTTP : `GET /` (nom, état et nombre de salons en JSON) et `GET /health`
  (`200`, texte `OK`, pour l'hébergeur et pour vérifier que le serveur est réveillé).
- Variable d'environnement `ADMIN_KEY` (secret, à saisir dans le tableau de bord Render ;
  déclarée dans `render.yaml` avec `sync: false`) : clé du **mode développeur**. Sans elle, ce
  mode est désactivé. Elle n'est jamais écrite dans le dépôt.
- CORS accepte toutes les origines (`origin: '*'`), pour Express comme pour Socket.io :
  l'application Electron compilée charge ses pages depuis un fichier local.

### `client-app/`

- Stack : Electron (packaging `.exe` avec `electron-builder`), Three.js en ES Modules,
  Web Audio API. Aucun bundler.
- Fenêtre 1920×1080 sans barre de menu, en plein écran par défaut (F11 pour basculer).
- Les sons sont **synthétisés** avec la Web Audio API.
- Interface en verre dépoli sombre à bordures néon. Aucune police externe ; les textes reçus
  du réseau sont insérés avec `textContent` uniquement ; la CSP d'`index.html` reste stricte.
- `SERVER_URL` est une constante isolée **en haut de `client.js`**. L'adresse du serveur
  n'est écrite nulle part ailleurs. Elle vise le serveur en ligne ; la ligne
  `http://localhost:3000` reste en commentaire juste au-dessus. Pour tester en local,
  échanger les deux lignes, puis les rétablir avant `npm run dist` et avant tout envoi sur
  `master` (la publication s'arrête si l'adresse vise un serveur local).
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
- Valeurs de `server/config.js` recopiées côté client, à garder identiques :

| Serveur (`config.js`) | Client |
|-----------------------|--------|
| `PLAYER_COLORS` | `ui/colors.js` |
| `MIN_ROOM_CAPACITY`, `MAX_ROOM_CAPACITY`, `TOURNAMENT_LENGTHS`, `ROUND_OPTIONS`, `CHAT_EMOTES` | `ui/lobby.js` |
| `BOT_PREFIX` | `ui/ui.js` |
| `ROOM_CODE_LENGTH`, `NAME_MAX_LENGTH`, `CHAT_MAX_LENGTH`, `ADMIN_KEY_MAX_LENGTH` | champs de saisie d'`index.html` |

### Lancement

| Dossier | Commande | Effet |
|---------|----------|-------|
| `server/` | `npm start` | Lance le serveur |
| `client-app/` | `npm start` | Lance le jeu en plein écran |
| `client-app/` | `npm run joueur1` / `npm run joueur2` | Fenêtres de test, profils séparés |
| `client-app/` | `npm run dist` | Génère l'installateur Windows dans `dist/`, sans rien publier |

`npm run dist` produit `dist/VOID-PROTOCOL-Setup-<version>.exe` (installateur),
`dist/win-unpacked/VOID PROTOCOL.exe` (lançable sans installation, avec les fichiers qui
l'accompagnent), ainsi que `dist/latest.yml` et le fichier `.blockmap` de l'installateur,
que lit la mise à jour automatique. L'exécutable n'est pas signé et utilise l'icône Electron
par défaut. Il ne contient pas le serveur : celui-ci doit tourner à l'adresse `SERVER_URL`.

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
- Le client et le serveur partagent le même protocole : après un changement d'événements,
  envoyer les deux côtés ensemble sur `master`. Render redéploie le serveur et GitHub publie
  le nouvel installateur.
- Les salons vivent en mémoire : un redéploiement, un redémarrage ou une mise en veille les
  efface.
- Limites de l'offre gratuite : mise en veille après 15 minutes sans trafic entrant, réveil
  d'environ une minute, redémarrage possible à tout moment, 750 heures par mois et par
  espace de travail.

### Publication et mise à jour automatiques

**Publication** (`.github/workflows/publication.yml`, GitHub Actions)

- Chaque envoi sur `master` qui modifie `client-app/` construit l'installateur sous Windows et
  le publie dans les « Releases » du dépôt `destrottva/void-protocol`, avec `latest.yml` et le
  fichier `.blockmap`. Il peut aussi être lancé à la main (onglet « Actions »), sur `master`
  seulement. Un envoi qui ne modifie que `server/` ne publie rien.
- Version publiée : `<majeur>.<mineur>.<numéro d'exécution>`. Les deux premiers nombres
  viennent de `client-app/package.json` (le troisième y est ignoré), le dernier augmente à
  chaque exécution. Ne jamais faire baisser les deux premiers.
- La publication s'arrête si `SERVER_URL` vise un serveur local. La version ne devient
  visible qu'une fois tous ses fichiers envoyés.
- **Le dépôt doit être public** : le jeu installé lit les publications sans identifiant.
  Aucune clé n'est écrite dans le dépôt ni dans le jeu.
- L'installateur n'étant pas signé, la sécurité des mises à jour repose sur celle du compte
  GitHub : qui peut publier sur le dépôt peut installer un programme chez les joueurs.
- Render redéploie le serveur et GitHub publie le jeu chacun à son rythme : après un envoi,
  il faut quelques minutes pour que les deux soient à jour.

**Mise à jour chez le joueur** (`client-app/updater.js` et `ui/update.js`, avec
`electron-updater`)

- La recherche a lieu **à chaque lancement** de l'application installée, jamais en cours de
  jeu ni avec `npm start`.
- Un écran couvre le jeu pendant la recherche, le téléchargement (barre de progression) et
  l'installation, puis le jeu redémarre seul. « Quitter le jeu » reste disponible jusqu'à
  l'installation.
- Le moindre échec laisse jouer avec la version installée, avec un message : recherche sans
  réponse après 15 s, téléchargement immobile pendant 30 s, erreur réseau ou d'installation.
- Après 2 installations tentées sans succès, une même version n'est plus retentée : le joueur
  est invité à télécharger le dernier installateur.
- La première version dotée de la mise à jour s'installe à la main ; les précédentes ne se
  mettent pas à jour.
- Entre le processus principal et l'interface : l'appel `desktop:update-watch` renvoie l'état
  courant, et `desktop:update-status` en signale chaque changement
  (`window.desktop.watchUpdates`). États : `{ stage }` avec `checking` ou `ready`,
  `{ stage: 'downloading', version, percent }`, `{ stage: 'installing', version }` et
  `{ stage: 'failed', reason, version? }` où `reason` vaut `network` ou `install`.

## 3. Système de jeu et points

### Salons

- Salons privés identifiés par un code de **4 lettres** majuscules.
- **4 à 8 joueurs** au maximum, nombre choisi par l'Admin (8 par défaut). Il ne peut pas
  descendre sous le nombre de joueurs présents.
- La partie peut être lancée dès **1 joueur**, pour tester seul.
- Pseudo de 16 caractères au plus. Une couleur déjà prise est remplacée par la première
  couleur libre.
- On ne rejoint pas un salon dont le tournoi est en cours.
- Un salon sans joueur humain est détruit, même s'il reste des bots.

### Écran du salon

Deux colonnes :

- **Équipage** : un emplacement par place du salon (`N / max`), occupé ou vide. L'Admin y
  trouve les boutons « + Ajouter un bot » et « - Retirer », et, sur chaque emplacement occupé
  par un autre : le transfert du rôle d'Admin (humain connecté) et la croix (exclure, ou
  retirer ce bot). Ces deux boutons de ligne demandent un second clic de confirmation.
- **Configuration de la partie** : réglages de l'Admin, visibles en direct par tous (en
  lecture seule pour les autres), puis le bouton « Lancer la partie » (Admin seul ; les
  autres voient un message d'attente).

**Chat et émotes** (salon uniquement, refusés pendant un tournoi) : message de 120 caractères
au plus, ou l'une des 8 émotes `wave`, `ready`, `wait`, `gg`, `laugh`, `fire`, `skull`,
`heart`. Limite : 5 envois en rafale puis 1 par seconde. Le serveur ne conserve aucun
message ; le client garde les 50 dernières lignes et vide le fil quand il change de salon. Un
message refusé est remis dans le champ de saisie.

### Admin du salon

- Le créateur du salon est son **Admin**. Une couronne et un badge `ADMIN` doré accompagnent
  son pseudo (salon, écran des règles, tableaux des scores, podium).
- Pouvoirs exclusifs, vérifiés par le serveur à partir de la connexion
  (`RoomManager`, refus « Seul l’Admin du salon peut faire cela. ») :
  - dans le salon : modifier les réglages, ajouter ou retirer des bots, lancer la partie ;
  - dans le salon ou en partie : exclure un joueur ou un bot (jamais soi-même), transférer le
    rôle à un autre humain connecté ;
  - pendant un tournoi : forcer la fin de la manche, renvoyer tout le monde au salon.
- **Menu Admin en jeu** (`ui/admin.js`) : s'ouvre avec la touche `Échap`, au centre de
  l'écran, pour le seul Admin, des règles au podium (plus de bouton dans la barre d'outils).
  En vue subjective, le premier `Échap` libère la souris et ouvre le menu (`onPointerLost`
  de `core/input.js`). Il propose « Terminer la manche » (pendant le compte à rebours ou la
  manche), « Retour au lobby », « Exclure » pour chaque autre joueur, bots compris, et, en mode
  développeur pendant une manche, « Panneau de debug ». Chaque action destructive demande un
  second clic ; `Échap`, la croix ou un clic à côté ferme le menu (un clic dans le jeu
  recapture la souris). Hors Admin, `Échap` ne fait que libérer la souris (et ouvre le panneau
  de debug en mode développeur).
- Un joueur exclu reçoit `room:kicked` et revient à l'accueil avec un message. L'exclusion
  vaut un départ volontaire. Rien ne l'empêche de rejoindre à nouveau le salon.
- Le rôle d'Admin est sans rapport avec le mode développeur.

### Bots

- L'Admin ajoute ou retire des bots **dans le salon** (« - Retirer » enlève le dernier
  ajouté ; la croix d'un emplacement enlève un bot précis). Un bot occupe une place et prend
  la première couleur libre.
- Pseudo : `[BOT] ` suivi du premier nom libre de la liste `VEX`, `ORION`, `NEXUS`, `KORA`,
  `NOVA`, `ATLAS`, `LYRA`, `ZEPHYR`. Le préfixe `[BOT]` est interdit aux joueurs : le client le
  refuse et le serveur le retire.
- Quand un salon est complet et contient des bots, un joueur qui arrive prend la place du
  dernier bot au lieu d'être refusé.
- Un bot est toujours connecté, n'est jamais Admin, reçoit des points et figure dans les
  scores et le podium. Il reste dans le salon après le retour au lobby.
- Dans un mini-jeu, un bot compte comme un joueur (formule et tours de Chasseur compris).
- Un bot est prêt d'office sur l'écran des règles et figure dans le compteur « Prêt ».
- Un bot n'envoie que des entrées de joueur (celles de `game:input`) : la manche lui applique
  les mêmes collisions, recharges et blocages qu'à un humain.
- Le serveur calcule ces entrées à chaque pas, d'après l'état diffusé aux joueurs, avec un
  module « pilote » propre à chaque mini-jeu. Un mini-jeu sans pilote a des bots immobiles.

### Mode développeur

- Le client envoie la clé saisie à l'écran d'accueil (« Mode développeur ») avec
  `debug:login` ; le serveur la compare à `ADMIN_KEY` en temps constant (5 essais, puis 1
  toutes les 5 s). Le client la mémorise sur l'ordinateur et la renvoie après une
  reconnexion.
- Le droit est tenu par le serveur, par connexion. Il donne accès au panneau de debug de la
  manche (touche Échap), voir « Debug de la map ».

### Admin et déconnexions

- Dès que l'Admin quitte, perd la connexion ou est exclu, le rôle passe au joueur humain
  connecté présent depuis le plus longtemps. L'ancien Admin ne le récupère pas à son retour.
- Dans le lobby, une déconnexion libère la place immédiatement.
- Pendant un tournoi, la place et les points sont réservés **60 s**. Le joueur revenu à temps
  reprend à la manche suivante.
- Une déconnexion pendant une manche vaut élimination, sauf règle propre au mini-jeu.
- Un départ volontaire libère la place immédiatement.
- Une reconnexion avec la même session ferme l'ancienne connexion.

### Tournoi

- Réglages du salon, modifiés par l'Admin :
  - **Mode Tournoi (Aléatoire)** (par défaut) : **2 à 6 mini-jeux** (3 par défaut), tirés au
    hasard. Chacun sort une fois avant qu'aucun ne revienne, et aucun n'est joué deux fois de
    suite.
  - **Sélection sur-mesure** : une carte cliquable par mini-jeu, toutes actives au départ.
    Chaque mini-jeu retenu est joué **une fois**, dans un ordre tiré au hasard (roulette, voir
    plus bas), et non dans celui du registre. Sans aucune carte
    active, « Lancer la partie » est grisé et le serveur refuse le lancement (« Sélectionnez
    au moins un mini-jeu »).
  - **Manches par mini-jeu** (les deux modes) : **1, 2 ou 3** (1 par défaut). Pour un
    mini-jeu à rotations, une manche est un cycle complet de rotations.
  - **Capacité du salon** : 4 à 8 joueurs.
- La liste des mini-jeux est fixée au lancement (`buildPlaylist`,
  `server/minigames/GameManager.js`) ; un nouveau lancement refait le tirage. Les réglages
  sont conservés après le retour au lobby.
- Une partie longue (6 mini-jeux de 3 manches) peut dépasser une heure.
- Ordre du registre (`MINI_GAMES`) : « Protocoles Holographiques », « Traversée sous Haute
  Surveillance », « Bombardement Orbital », « Noyau Instable », « Balayage Laser »,
  « Zone de Quarantaine », « Protocole Fantôme », « L'Œil de la Sentinelle », « Gravité Zéro »,
  puis « Pluie de Météores ».
- **Roulette** (phase `roulette`, 6 s, `TIMINGS.rouletteMs`) : avant l'écran des règles de
  **chaque mini-jeu** (pas avant chaque manche), en mode Tournoi comme en Sélection sur-mesure,
  dès que la partie compte au moins 2 mini-jeux (avec un seul, pas de roulette).
  - Le **serveur tire** : l'ordre est fixé au lancement (`buildPlaylist`) et la phase annonce le
    mini-jeu désigné (`game`) et les candidats encore en lice (`roulette.candidates`). Le client
    anime seulement le défilement (`ui.showRoulette`, cartes de `GAME_CARDS`, tics sonores
    `rouletteTick`, son d'arrivée `rouletteLand`) et s'arrête sur `game` après environ 4,5 s,
    puis marque une pause de 1,5 s. Un joueur qui se reconnecte en cours de roulette retrouve
    l'animation à la bonne étape (elle suit `remainingMs`).
  - **Aucun mini-jeu ne revient** avant que tout le cycle ait été joué : les candidats sont ceux
    du cycle en cours qui n'ont pas encore été joués (tout le registre en mode Tournoi, la
    sélection en mode sur-mesure). En mode Tournoi avec 2 à 6 mini-jeux sur 10, la roulette ne
    boucle jamais.
  - L'Admin garde son menu (« Retour au lobby ») pendant la roulette. Il n'y a ni bouton « Prêt »
    ni fin forcée de manche à ce stade.
- Déroulement de chaque manche : écran des règles (10 s au plus) → compte à rebours
  `3, 2, 1, GO` → manche → tableau des scores (5 s). L'écran des règles précède **chaque**
  manche. Après la dernière manche du dernier mini-jeu : podium final. Les mini-jeux à
  rotations ont leur propre déroulement.
- **Bouton « Prêt »** (écran des règles) : chaque joueur se déclare prêt et tous voient le
  compteur (`2 / 4 joueurs prêts`) et la liste des joueurs prêts.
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
- **Fin forcée** (Admin) : possible pendant le compte à rebours ou la manche. Une manche
  classique arrêtée avant le « GO » n'attribue ni place ni point, mais compte comme jouée.
  Une rotation arrêtée garde les performances déjà acquises.
- **Retour au lobby** (Admin) : possible à tout moment du tournoi, podium compris. Les points
  sont remis à zéro et les joueurs déconnectés retirés. Sur le podium, c'est le bouton
  « Retour au lobby ».
- Les points s'additionnent d'une manche à l'autre.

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
- Le réglage « manches par mini-jeu » donne le nombre de cycles de la suite ; les
  performances se cumulent sur tous les cycles.
- Les participants sont fixés à chaque rotation : les joueurs connectés au début de sa
  préparation.

### Fil des éliminations

Pendant une manche, en haut à droite (`ui/killfeed.js`) : 5 lignes au plus, 6 s chacune.
Élimination par un joueur (« A a éliminé B », avec « (Headshot) » ou « (Chute) »), chute
seule, mise hors jeu, départ, arrivée au sas. Il reste visible sur le tableau des scores et
se vide au compte à rebours suivant.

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

Dans « Bombardement Orbital », chaque joueur part seul sur sa plateforme ; une fois les parois
retirées (voir « Anneau et disque central »), les avatars se rencontrent et sont des cylindres solides.

### Classements et points

- Barème fixe, attribué selon la position à la fin de chaque manche (mini-jeu à rotations :
  selon la position au classement de l'épreuve, une seule fois) :

| Position | 1er | 2e | 3e | 4e | 5e | 6e | 7e | 8e |
|----------|-----|----|----|----|----|----|----|----|
| Points   | 10  | 8  | 6  | 4  | 3  | 2  | 1  | 0  |

- Avec moins de 8 joueurs, seules les premières positions du barème sont attribuées.
- Classement d'une manche : les survivants devant les éliminés, puis l'élimination la plus
  tardive. Un mini-jeu peut départager ses survivants par une note qui lui est propre
  (`getSurvivorScore` ; « Bombardement Orbital » : les points de vie restants).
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
5. **Mise en ligne** — Quand le propriétaire demande de mettre une version en ligne, les
   modifications validées sont poussées **directement sur `master`**, sans pull request : Render
   redéploie alors le serveur et GitHub publie le jeu (voir « Publication et mise à jour
   automatiques »). La version `0.1.N` est numérotée toute seule : on ne la modifie pas à la main.
   `master` avance en parallèle (d'autres sessions y fusionnent leur travail) : avant tout travail
   à mettre en ligne, récupérer `origin/master` (`git fetch`) et repartir de lui, sans fusionner
   une branche ancienne ni écraser le travail déjà présent. `SERVER_URL` doit viser le serveur en
   ligne avant l'envoi.

## 5. Registre des mini-jeux

| Identifiant | Nom | Module serveur | Module client | Condition de victoire |
|-------------|-----|----------------|---------------|-----------------------|
| `holographic-protocols` | Protocoles Holographiques | `server/minigames/HolographicProtocols.js` | `client-app/minigames/HolographicProtocols.js` | Rester le dernier en vie |
| `hangar-escape` | Traversée sous Haute Surveillance | `server/minigames/HangarEscape.js` (+ `HangarMap.js`) | `client-app/minigames/HangarEscape.js` (+ `HangarTextures.js`, `HangarLights.js`, `HangarView.js`) | Meilleure performance cumulée sur toutes les rotations |
| `orbital-bombardment` | Bombardement Orbital | `server/minigames/OrbitalBombardment.js` (+ `OrbitalArena.js`, `OrbitalBallistics.js`) | `client-app/minigames/OrbitalBombardment.js` (+ `OrbitalOrbs.js`, `OrbitalView.js`) | Rester le dernier en vie ; à la fin du temps, le plus de points de vie |
| `unstable-core` | Noyau Instable | `server/minigames/NoyauInstable.js` (+ `ReactorArena.js`) | `client-app/minigames/NoyauInstable.js` (+ `NoyauView.js`) | Rester le dernier en vie |
| `laser-sweep` | Balayage Laser | `server/minigames/BalayageLaser.js` (+ `LaserArena.js`) | `client-app/minigames/BalayageLaser.js` (+ `BalayageView.js`) | Rester le dernier en vie ; à la fin du temps, le plus de points de vie |
| `quarantine-zone` | Zone de Quarantaine | `server/minigames/ZoneQuarantaine.js` (+ `QuarantineArena.js`) | `client-app/minigames/ZoneQuarantaine.js` (+ `QuarantineView.js`) | Rester le dernier en vie ; à la fin du temps, le plus d'oxygène |
| `ghost-protocol` | Protocole Fantôme | `server/minigames/GhostProtocol.js` (+ `GhostArena.js`) | `client-app/minigames/GhostProtocol.js` (+ `GhostView.js`) | Rester le dernier en vie ; à la fin du temps, ex æquo des survivants, départagés par les éliminations |
| `sentinel-eye` | L'Œil de la Sentinelle | `server/minigames/SentinelEye.js` (+ `SentinelArena.js`) | `client-app/minigames/SentinelEye.js` (+ `SentinelView.js`) | Arriver au terminal, dans l'ordre d'arrivée ; sinon aller le plus loin |
| `zero-gravity` | Gravité Zéro | `server/minigames/ZeroGravity.js` (+ `DebrisField.js`) | `client-app/minigames/ZeroGravity.js` (+ `ZeroGravityView.js`) | Rester le dernier en vie |
| `meteor-rain` | Pluie de Météores | `server/minigames/MeteorRain.js` (+ `MeteorArena.js`) | `client-app/minigames/MeteorRain.js` (+ `MeteorView.js`) | Rester le dernier en vie |

### Contrat d'un mini-jeu

**Serveur** : `{ id, name, rules, durationMs, create(playerIds) }`.
`create` renvoie une manche exposant `getSetup()`, `setInput(playerId, input, live)`,
`removePlayer(playerId)`, `step(dt, { live, timeMs })` →
`{ events, eliminations: [{ playerId, by, cause }] }` et `getState()`.
`cause` vaut `fall`, `shot`, `headshot`, `orb`, `explosion`, `laser`, `radiation`, `plasma`,
`sentinel` ou `meteor` (le gestionnaire central ajoute `disconnect`).
Enregistrement : liste `MINI_GAMES` de `server/minigames/GameManager.js`.

Compléments facultatifs du module :

- `prepMs` : préparation à la place du compte à rebours (simulation avec `live: false`,
  `timeMs` négatif).
- `roundUnit` : nom d'une manche à l'écran (« Manche » par défaut).
- `createSeries(playerIds, { cycles })`, à la place de `create` : suite de manches propre au
  mini-jeu, répétée `cycles` fois (réglage « manches par mini-jeu »). La série expose
  `roundCount`, `nextRound(connectedIds)` → `{ playerIds, round }` ou `null` quand elle est
  terminée, `recordRound(report)` et `getStats()` →
  `[{ id, performance, kills, saved, bonus, gain }]`.

Compléments facultatifs de la manche : `removePlayer` renvoie `false` quand le départ ne
vaut pas élimination ; `isOver()` remplace la condition de fin par défaut ; `getReport()`
fournit le bilan transmis à `recordRound` ; `getGameState()` donne l'état propre au
mini-jeu, envoyé dans `game:state.game` ; `getSurvivorScore(playerId)` départage les
survivants d'une manche classique avant les éliminations causées (le plus haut devant) ;
`debug(action)` exécute une action du mode développeur (`false` si refusée). Les joueurs de
`getState()` peuvent porter des champs en plus.

**Pilote des bots** (facultatif) : un module `<MiniJeu>Bot.js` par mini-jeu, exportant
`createPilot({ playerId, setup, shared, random? })` → `{ think(state, dt) }`, qui renvoie une
entrée de `game:input`. Le gestionnaire central crée un pilote par bot et par manche
(`shared` est un objet commun aux pilotes d'une même manche) et l'appelle à chaque pas avec
l'état diffusé aux joueurs. Un pilote ne lit que cet état et `setup`. Enregistrement : table
`BOT_PILOTS` de `server/minigames/GameManager.js`.

**Client** : `{ id, controlsHint, createScene(setup, { players }), createView? }`, où
`players` vaut `[{ id, name, color }]` pour les joueurs de la manche. `createScene` renvoie
`{ group, update(delta, time, game), isOverGround(x, z) }`, où `game` est l'état propre au
mini-jeu de l'image affichée (même retard que les avatars), ou `null`. Au besoin :
`viewpoints` (cadrages de la caméra), `setPrep(prep)`, `hud(game)` →
`{ shape, color, label, text, seconds }` ou `null` (objectif du HUD), `handleEvent(event)`
(effets du décor), `setDebug(enabled)` et `dispose()` (libère les ressources non attachées à
la scène). Facultatifs sur le module :
`pushStyle: 'electric'` (éclairs et onde au sol à la poussée) et
`hitbox: { radius, height, crouchedHeight? }` (cylindre affiché en mode debug).
Enregistrement : table `MINI_GAMES` de `client-app/minigames/GameManager.js`.

`createView({ setup, selfId, effects, readLook, players })` est réservé aux mini-jeux en vue
subjective. Il renvoie `{ group, role, controls, blindDuringPrep, controlsHint,
pushState(state), update(delta, shown, fighters, frame), driveCamera(camera, delta),
handleEvent(event, fighter), isFollowable(player), describeHud(state, prep) }`, où `frame`
(`{ from, to, alpha, time }`) donne les deux états qui encadrent l'image affichée. Un
accesseur facultatif `charge` (0 à 1) pilote le son de charge. `controls` vaut
`{ mouseAction, keyAction, canZoom, zoomSensitivity, shield? }` : ce qui déclenche `action`
(clic gauche, touche `E`), le droit de zoomer, la sensibilité en zoom et, avec `shield`, le
bouclier (clic droit ou `E`). `describeHud` renvoie `{ counter, statusOf(player), action,
role, spectatorTitle, immersed, crosshair, zoomed, briefing, vitals?, duel?, zone? }`, avec
`action` = `{ label, cooldown }` ou `null`, `role` = `{ id, title }` ou `null`, `briefing` =
`{ role, title, mission, blind }` ou `null`, `vitals` =
`{ hp, maxHp, stamina, sprinting, boosted }` ou `null`, et `duel` =
`{ hp, maxHp, charge, own: { held, color, status }, captured: { name, color } ou null,
invulnerable }` ou `null`, et `zone` = `'safe'`, `'danger'` ou `null` (indicateur « ZONE SÛRE »
/ « DANGER » du HUD). `crosshair` vaut `orbital` pour le réticule qui s'ouvre avec la charge,
`plain` pour le simple point. Champs facultatifs en plus de `describeHud` : `tint` =
`{ color, intensity }` ou `null` (halo coloré qui borde l'écran), `gauge` =
`{ label, value, color, low }` ou `null` (jauge générique : oxygène, points de vie), et
`duel.own` peut être absent. Une vue accumule ses sons dans `drainSounds()` →
`[{ name, volume }]`, que `client.js` joue avec `audio.play` : chaque nom doit exister dans
`core/audio.js`.

### Protocoles Holographiques

- Grille de 9×9 dalles (pas 2,4 ; dalle de 2,2 ; zone d'appui de 1,32 autour du centre).
  Un joueur par dalle au départ, en anneau, tourné vers le centre. Manche de **120 s**.
- Formes : cercle, triangle, carré, étoile (cyan, orange, vert néon, magenta ; les mêmes
  couleurs existent pour les joueurs, la forme lève l'ambiguïté).
- Cycle d'une vague : première vague **3 s** après « GO », puis en boucle :
  1. `announce` (3 s) : chaque dalle active reçoit une forme au hasard ; la forme cible est
     tirée et affichée dans le HUD avec un décompte 3-2-1. Elle porte au moins 25 % des
     dalles (au moins une) et au plus assez pour qu'il reste des dalles tombées à faire
     disparaître.
  2. `fall` (2 s) : à t = 0, les dalles sans la forme cible tombent. Tout joueur au-dessus
     d'une dalle tombée est condamné, même en plein saut ; les condamnés d'une même vague
     sont éliminés **au même tick, 0,8 s après la chute** (ex æquo possible).
  3. `rise` (0,6 s) : les dalles remontent. `max(1, 25 %)` des dalles actives disparaissent
     définitivement, **tirées parmi les dalles tombées** (aucune élimination par la
     désintégration), en gardant **au moins 1 dalle**. Une nouvelle vague démarre aussitôt.
- Une dalle tombée n'est plus un appui ; marcher dans le vide ou être projeté hors d'une dalle
  élimine sous la hauteur -8 (au tick de la chute).
- Poussée (`E` ou clic gauche) : onde de choc électrique, portée 2,6, cône de 70° de part et
  d'autre du regard (celui de la caméra, voir « Vue subjective »), recharge **2,5 s**. Un joueur touché est projeté d'environ 3,5 unités,
  couché et **étourdi 1 s** : ses entrées sont ignorées (les touches maintenues reprennent
  ensuite), il reste un cylindre solide. Un joueur étourdi ne peut pas être étourdi à
  nouveau. L'élimination est créditée au dernier pousseur pendant 4 s ; le crédit s'efface
  aussi après 1 s de rétablissement au sol.
- Fin de manche : un seul survivant (ou aucun si les derniers tombent ensemble : ils sont
  ex æquo, départagés par les éliminations), ou fin des 120 s : les survivants sont
  départagés par le **nombre d'éliminations causées**, puis ex æquo. Seul, la manche s'arrête
  à l'élimination du joueur.

**Vue subjective** (`HolographicView.js`) : le mini-jeu se joue à la première personne.

- Dès le compte à rebours, la caméra est aux yeux du joueur local (1,62 de haut, champ de
  vision de 78°). Un clic capture la souris (`PointerLock`), `Échap` la libère ; l'invite
  « Cliquez pour prendre le contrôle » s'affiche tant qu'elle ne l'est pas. La position suit
  l'état du serveur (même retard de 100 ms que les autres avatars), le regard répond sans délai.
- Le serveur reçoit le regard (`yaw`, `pitch` de `game:input`) : `x` et `z` sont relatifs au
  regard, et l'avatar fait face à `yaw + π` (`ry`), donc **la poussée part exactement dans la
  direction où regarde la caméra** (à l'horizontale). Sans `yaw` (les bots), les entrées restent
  dans le repère du monde. Le joueur diffuse aussi `pitch`, repris au début de la manche.
- Le joueur local ne voit ni son corps, ni son pseudo, ni son anneau au sol ; les adversaires
  restent visibles en entier. Étourdi, sa caméra s'abaisse et se relève comme celle d'un joueur
  couché.
- Éliminé, il passe en **caméra spectateur** (vue d'ensemble, `E` ou clic pour suivre un
  autre joueur) ; à la fin de la manche, la caméra et la souris reviennent à l'état normal pour
  le tableau des scores et le mini-jeu suivant.
- HUD : réticule au centre ; en haut de l'écran, grande forme cible (icône, nom, couleur) avec
  le décompte 3-2-1 ; indicateur « ZONE SÛRE » (dalle de la forme cible sous les pieds, mêmes zones
  d'appui que le serveur) ou « DANGER » ; éclair cyan quand le joueur lance l'onde de choc,
  éclair blanc quand il est étourdi.
- Lisibilité à hauteur d'homme : bordures néon épaisses et très lumineuses, et un mur de lumière
  translucide (visible de l'extérieur seulement) à la couleur de la forme autour de chaque dalle.
  Les murs des dalles de la forme cible sont bien plus hauts, repérables de loin ; ceux des dalles
  condamnées clignotent en rouge pendant la dernière seconde.

**Affichage**

- Aucun hologramme ne flotte au-dessus des dalles : chaque dalle est une plaque métallique
  gravée (texture dessinée sur un canvas de 512 px) portant son symbole lumineux et un
  contour néon à la couleur de la forme.
- Pendant l'annonce, la forme cible pulse. Pendant les **0,6 dernières secondes**, les
  mauvaises dalles tremblent et virent au rouge d'alerte, puis tombent.
- Désintégration : éclats, étincelles, poussière spatiale et onde au sol. Poussée : éclairs,
  onde de choc circulaire au sol et étincelles sur les joueurs étourdis.

**Bots** (`HolographicProtocolsBot.js`)

- Après 0,4 à 0,8 s de réaction à l'annonce, ils rejoignent une dalle cible proche et peu
  occupée, en contournant les trous (à pied, sur les dalles en place), puis s'y maintiennent
  jusqu'à la vague suivante.
- Une fois sur dix, ils choisissent une dalle moins bonne ; ils ne visent pas toujours le
  centre.
- Ils ne sautent pas : sans chemin à pied vers une dalle cible, ils restent sur place.
- Immobiles et poussée prête, sans personne devant eux, ils se tournent vers un joueur à
  portée.
- Ils ne poussent qu'un joueur devant eux (±35°) et à moins de 90 % de la portée, après 0,2 à
  0,6 s, avec au moins 0,8 à 2 s entre deux poussées ; ils ignorent les joueurs étourdis.

### Debug de la map (mode développeur)

Touche Échap pendant une manche, en mode développeur uniquement :
- affichage local (le client ne décide de rien) : indices des dalles (0 à 80) et leur forme,
  zones d'appui, cylindres de collision des avatars ;
- actions serveur (`game:debug`, refusées hors mode développeur et hors manche en cours) :
  `pause` / `resume` (fige ou relance le cycle des vagues, pas le temps de la manche),
  `nextWave`, `dropNow` (pendant l'annonce), `resetArena` (remet les 81 dalles). Les autres
  mini-jeux n'en gèrent aucune.

### Traversée sous Haute Surveillance

Mini-jeu à rotations en vue subjective. Les **Fuyards** traversent le hangar pour atteindre
le sas ; les **Chasseurs** (snipers) tirent depuis la baie vitrée.

**Rotations des Chasseurs**

- Le nombre N de joueurs connectés à la fin des règles fixe la formule : 1 Chasseur par
  rotation si N ≤ 5, 2 si N ≥ 6. L'ordre de passage est tiré au sort et chacun passe
  Chasseur au moins une fois par cycle. Avec 2 Chasseurs et N impair (N = 7), le dernier duo
  du cycle est complété par tirage au sort, et tout ce que fait le joueur désigné deux fois
  compte.
- Chaque cycle (réglage « manches par mini-jeu ») retire un nouvel ordre de passage.
- Seul (sans bot) : 2 rotations par cycle, sans adversaire simulé. D'abord en Fuyard sans
  Chasseur, puis en Chasseur, tir libre jusqu'à la fin du temps.

**Hangar** (`HangarMap.js`, envoyé au client : les obstacles affichés sont ceux des
collisions et des tirs ; la décoration ne cache aucune cible)

- 28 de large, **120 de long**, 14 de haut. Trois zones, du départ vers le sas :

| Zone | Étendue (z) | Contenu |
|------|-------------|---------|
| 1 « Entrée » | 20 à 60 | Conteneurs (dont un empilé), caisses, murets |
| 2 « Réacteurs » | -23,6 à 19,2 | Piliers de réacteurs, deux passerelles, deux conduits |
| 3 « Approche finale » | -60 à -24,4 | Presque à découvert : quelques murets et caisses |

- Deux **goulots d'étranglement** : des cloisons hautes de 2,6 (plus qu'un saut), à z = 19,6
  et z = -24, percées de trois passages chacune ; à la seconde, le passage central est un
  conduit.
- Les conduits laissent 1,35 de hauteur : on n'y passe qu'accroupi. Les murets font 1,45.
- Poste de tir derrière la baie vitrée, plancher à la hauteur 7,2 : les Chasseurs ne peuvent
  pas le quitter.
- Sas de sortie au pied du mur, sous la baie (6 de large), encadré de contreforts. Un Fuyard
  est sauvé dès que son centre y entre, sous la hauteur 2,2.
- Départ des Fuyards à l'opposé, derrière une barrière pendant la préparation.
- Éclairage (`HangarLights.js`) : une teinte par zone, projecteurs à faisceaux translucides,
  balises vertes au-dessus du sas, poussière en suspension.

**Déroulement d'une rotation**

- Préparation de 5 s. Les Fuyards voient leur rôle et se déplacent, sautent et
  s'accroupissent dans la zone de départ. Les Chasseurs sont **aveuglés** (écran opaque :
  rôle, `Rotation k/N`, décompte) et le serveur ignore leurs déplacements, visée, zoom et
  tirs. La vue leur est rendue au `GO`.
- Action de **90 s** au plus. La rotation s'arrête dès que tous les Fuyards sont sauvés ou
  éliminés. Un Fuyard encore en jeu à la fin du temps ne marque rien.

**Commandes**

- Cliquer capture la souris (ce clic ne déclenche aucune action), `Échap` la libère.
  `ZQSD` ou flèches pour bouger, `Espace` pour sauter.
- Fuyards : 6 unités par seconde, 9 en sprint, 3 accroupi. `Maj` **maintenue** pour
  sprinter, `E` **maintenu** pour s'accroupir (le clic gauche n'accroupit pas).
- Chasseurs : 4 unités par seconde. Clic gauche : tir. Clic droit **maintenu** : lunette
  (champ de 70° à 20°, sensibilité réduite à 30 %). Perdre la capture de la souris coupe la
  lunette.
- La souris reste capturée d'une rotation à l'autre pour les joueurs encore en jeu à la fin ;
  elle est libérée pour les joueurs éliminés ou sauvés, et au classement final.

**Sprint**

- Jauge d'endurance : **2,5 s** de sprint à pleine charge, recharge complète en 5 s, qui
  commence 0,6 s après l'arrêt.
- Il faut avancer et ne pas être accroupi. Une jauge vidée doit remonter à 25 % avant de
  resservir.
- Le champ de vision s'élargit (77°) pendant le sprint et la panique.

**Vies et tirs**

- Chaque Fuyard a **2 points de vie** (HUD : « Armure intacte » puis « Armure brisée »).
- **Tir au corps** : -1 point de vie. Le premier brise l'armure (flash rouge, impact
  métallique) et déclenche la **panique** : vitesse ×1,35 pendant 1 s. Le second élimine.
- **Tir à la tête** : élimination immédiate, son distinct et mention « Headshot » dans le fil
  des éliminations.
- Hitbox : tête, cylindre de rayon 0,37 au-dessus de 72 % de la taille ; corps, cylindre de
  rayon 0,5 en dessous. Taille de 1,9 debout, 1,1 accroupi.
- Tir instantané, recharge de 1,5 s ; un clic pendant la recharge est ignoré. La visée est
  figée au clic. Le tir touche le Fuyard le plus proche situé devant le premier obstacle, et
  un seul (tête ou corps : la surface la plus proche).
- Compensation du retard : le serveur juge le tir sur les positions à la date `viewTime`
  affichée chez le tireur, en remontant de 400 ms au plus.
- Tirer sans lunette reste permis, mais **sans aucun viseur** : ni réticule ni laser. En
  lunette apparaissent le réticule et le **laser rouge**, arrêté par le décor. Les autres
  joueurs et les spectateurs le voient ; son auteur n'en voit qu'un trait fin.
- Le Chasseur qui touche reçoit un repère d'impact visuel et sonore : blanc pour le corps,
  rouge pour la tête.

**Affichage**

- Son propre avatar est masqué. Les Chasseurs en jeu ne voient ni pseudo ni repère au sol.
  Entre Fuyards en jeu, le décor cache les pseudos.
- Un Fuyard éliminé ou sauvé passe en spectateur (bandeau en bas de l'écran) : vue
  d'ensemble, puis suivi des Fuyards encore en jeu (clic ou `E`). La caméra plongeante
  revient pour les autres mini-jeux.

**Déconnexions** (une exclusion compte comme un départ)

- Un Fuyard encore en jeu qui se déconnecte est éliminé ; aucun Chasseur n'en est crédité.
- Un Chasseur qui se déconnecte a passé son tour et garde ses points. S'il n'en reste aucun,
  la rotation s'arrête et les Fuyards encore en jeu sont sauvés (+3), sans bonus.
- Un tour dont tous les Chasseurs prévus sont absents est sauté. Un joueur connecté qui n'a
  jamais été Chasseur et n'a plus de tour prévu (absent au début du mini-jeu ou à son tour)
  en reçoit un à la fin ; le total `Rotation k/N` augmente alors.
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
  - il s'accroupit 0,6 à 1,5 s derrière les murets qu'il longe (un tir reçu écourte la
    pause) et tant qu'il est dans un conduit ; il ne saute pas ;
  - il sprinte quand il est touché, ou à découvert dès que sa jauge atteint un seuil qui lui
    est propre (30 à 80 %), jusqu'à l'épuiser ou se remettre à l'abri ;
  - ralenti sous 1 unité par seconde pendant 1 s, il s'écarte et recalcule sa route.
- Chasseur :
  - immobile pendant la préparation ; sans cible, il balaie le hangar du regard, sans
    lunette, et change de poste de temps en temps ;
  - il ne vise que des Fuyards réellement visibles, après 0,35 à 0,7 s de réaction, et garde
    0,5 s en mémoire une cible qui disparaît ;
  - sa visée tourne à 2,5 radians par seconde au plus, avec une erreur qui se resserre
    pendant le suivi (plus large quand seule la tête dépasse d'un abri) ; une fois sur dix,
    il vise la tête ;
  - il prend la lunette sur sa cible (son laser la prévient) et tire quand la recharge est
    prête, la cible alignée, visible et suivie depuis 0,25 s au moins, en transmettant
    `viewTime` comme un joueur ;
  - deux bots Chasseurs évitent de viser la même cible.
- Réglage mesuré entre bots : 35 à 41 % de tirs réussis.

### Bombardement Orbital

Balle au prisonnier futuriste en vue subjective, sur des plateformes suspendues au-dessus du
vide. Manche classique de **120 s**.

**Arène** (`OrbitalArena.js`)

- Autant de plateformes que de participants (de 1 à 8), une par joueur, tirée au sort, en
  cercle et tournées vers le centre. Chaque plateforme est un **trapèze** de 6 de profondeur et
  0,6 d'épaisseur, étroit côté centre et large à l'arrière, taillé (`shapeFor`) pour que deux
  voisines se jouxtent au contact : polygone de `max(5, joueurs)` côtés, trou central de
  rayon `max(5, 3,6 / tan(π/côtés))`. Rayon de contact = trou + 3 ; rayon de départ = contact + 6.
- Des parois invisibles retiennent le centre du joueur à 0,5 du bord : on ne tombe pas.
- Deux murets d'énergie par plateforme (1,8 de large, 1,1 de haut, 0,35 d'épaisseur), côté
  centre, à 2,3 de part et d'autre de l'axe. Un muret encaisse **2 impacts** puis éclate ; un
  Super Tir en compte 2. Il arrête aussi les orbes de son propriétaire, qui l'abîment.

**Commandes**

- Cliquer capture la souris (ce clic ne déclenche aucune action), `Échap` la libère.
  `ZQSD` ou flèches pour bouger (6,5 unités par seconde), `Espace` pour sauter. Ni sprint ni
  accroupissement.
- Clic gauche **maintenu** : charge ; relâché : tir. Clic droit ou `E` : bouclier.
- Avant le « GO », seuls le déplacement et le regard sont pris en compte.

**Lancer**

- Un clic bref lance droit, avec une légère gravité. La charge dure jusqu'à **1,2 s** : la
  vitesse passe de 26 à 36 unités par seconde, et la charge complète déclenche le **Super
  Tir** (52).
- 0,35 s au moins séparent deux tirs ; un tir demandé plus tôt, ou pendant le bouclier,
  attend.
- La charge est abandonnée sans tir si la souris n'est plus capturée, si la fenêtre perd la
  main ou si le bouclier s'active.

**Orbes**

- Chaque joueur possède **une seule orbe**, à sa couleur. Elle disparaît au premier contact
  (adversaire, bouclier, décor) ou se perd dans le vide (sous la hauteur -10, loin du cercle,
  ou après 4 s de vol), puis revient dans la main de son propriétaire **2 s** plus tard.
  Aucune orbe ne se ramasse.
- Une orbe ne touche jamais son lanceur, traverse un joueur invulnérable et ne heurte pas les
  autres orbes.

**Bouclier déflecteur**

- Actif **0,6 s**, recharge de **3 s** comptée depuis l'activation. Il protège 60° de part et
  d'autre du regard.
- Parade simple : l'orbe est renvoyée dans le vide, sans plus pouvoir blesser.
- **Parade parfaite** (dans les 0,25 premières secondes) : l'orbe est capturée dans l'autre
  main, avec un son métallique et un éclair cyan.
- L'orbe capturée part **avant** celle de l'intercepteur, qui en tient donc 2 au plus. Une
  seule capture à la fois : une seconde parade parfaite renvoie simplement l'orbe.
- Son propriétaire reste sans orbe tant qu'elle n'a pas été lancée : elle lui revient 2 s
  après son contact. Elle peut toucher tout le monde sauf son lanceur, propriétaire compris ;
  l'élimination est créditée au lanceur. Un propriétaire qui pare parfaitement sa propre orbe
  la récupère aussitôt.
- Gardée **8 s**, une orbe capturée part d'elle-même dans l'axe du regard (après le
  bouclier).

**Points de vie**

- **3 points de vie** : -1 par coup, -2 par Super Tir. HUD du joueur, et 3 barres lumineuses
  au-dessus des adversaires.
- Chaque coup reçu donne **1,5 s d'invulnérabilité** (l'avatar clignote). Le joueur touché
  voit un flash rouge ; le lanceur reçoit un repère d'impact (rouge pour un Super Tir).

**Compensation du retard** (bouclier uniquement)

- La fenêtre de parade commence à la date `viewTime` affichée chez le joueur, en remontant de
  250 ms au plus.
- Un impact sur un joueur dont le bouclier est prêt reste en suspens le temps de son retard
  (250 ms au plus) : une parade partie à temps compte encore. Un bot n'a pas de retard.
- Les tirs partent du lanceur au moment où le serveur reçoit son relâchement.

**Rapprochement des plateformes** (remplace toute mort subite)

- Dès le « GO », les plateformes **avancent sans jamais s'arrêter** vers le centre : le rayon
  du cercle diminue de `0,1 + 0,12 × (joueurs éliminés)` unité par seconde, jusqu'au contact.
  Rien ne bouge avant le « GO », ni quand il reste moins de 2 joueurs en vie (seul, l'arène
  reste fixe).
- Les murets avancent avec leur plateforme et restent en place jusqu'à leur destruction par les impacts.
- La plateforme d'un joueur éliminé ou déconnecté reste visible, atténuée, et praticable : seuls
  ses murets disparaissent.
- Les bots suivent le déplacement (position des plateformes lue dans `game.radius`).

**Anneau et disque central** (`OrbitalArena.js`, `APPROACH`, `DISK`)

- Au contact (événement `ringLink`), les plateformes sont jointives. À 5 joueurs et plus
  (`ringClosed`), les **parois invisibles latérales se retirent** : on marche d'une
  plateforme à l'autre sur tout l'anneau, celles des éliminés comprises. En dessous de 5
  joueurs, les plateformes ne se jouxtent pas et seules les parois avant tombent (disque).
- 2 s après le contact (événement `diskOpen`), un **disque central** apparaît et grandit
  pendant 2 s jusqu'à `diskRadius` : une fois complet, les **parois invisibles avant**
  des plateformes tombent aussi. Le joueur se promène alors partout sur le rond, sans jamais
  tomber dans le vide.
- Les avatars sont des cylindres solides entre eux (aucune poussée). Les murets de chaque
  plateforme restent des obstacles ; les orbes (le disque les arrête) et boucliers sont
  inchangés.

**Alerte d'orbe** (client)

- Quand une orbe adverse en vol se dirige vers le joueur local (trajectoire balistique sur
  1,2 s qui passe à moins de 1,3 de lui), la vue joue une fois le son `orbWarning` (deux notes
  aiguës) pour lever le bouclier à temps. C'est un son seulement, le serveur n'envoie rien.

**Éliminations et déconnexions** (une exclusion compte comme un départ)

- L'orbe d'un éliminé disparaît si elle est en main ou sur le retour. Lancée ou capturée,
  elle reste dangereuse, ne peut plus être capturée et disparaît après son prochain contact.
- Les orbes tenues par un éliminé, ou en suspens sur lui, reviennent à leur propriétaire. Une
  orbe qu'il a lancée garde son vol et lui reste créditée.
- Un joueur qui se déconnecte est éliminé : son orbe disparaît, et les orbes qu'il tenait ou
  venait de lancer reviennent à leur propriétaire sans blesser.

**Fin et classement**

- La manche s'arrête quand il reste au plus un survivant, ou après 120 s. Les survivants sont
  alors départagés par leurs **points de vie**, puis par les éliminations causées, puis ex
  æquo.
- Seul (sans bot), il n'y a personne à éliminer : la manche dure 120 s, sauf fin forcée.

**Affichage**

- Vue subjective (champ de 75°) : sa propre orbe en main droite (elle grossit, blanchit et
  tremble pendant la charge, avec un son montant), l'orbe capturée en main gauche, réticule
  qui s'ouvre avec la charge. Son propre avatar est masqué.
- Plateformes métalliques avec néons à la couleur de leur occupant et propulseur ; murets
  translucides, fissurés au premier impact ; épave de réacteur et débris sous les plateformes,
  qui ne cachent aucune cible. La plateforme d'un joueur déconnecté s'éteint.
- Chaque orbe garde la couleur de son propriétaire et sa traînée prend celle du lanceur
  (plus longue et plus large en Super Tir).
- Un éliminé passe en spectateur : vue d'ensemble, puis suivi des survivants (clic ou `E`).
  La caméra plongeante revient pour les autres mini-jeux.

**Bots** (`OrbitalBombardmentBot.js`)

- Ils restent sur leur plateforme (ils ne chassent pas sur l'anneau).
- Ils se déplacent latéralement et en profondeur sans passer devant leurs murets, et sautent
  de temps en temps.
- Contre chaque orbe qui les menace, après 0,2 à 0,35 s de réaction, une seule décision :
  bouclier (45 %, s'il est prêt), esquive par un pas de côté ou un saut (35 %), ou rien. Ils
  visent la parade parfaite une fois sur quatre.
- Toutes les 0,8 à 2,2 s, ils visent un adversaire au hasard (de préférence vulnérable), en
  anticipant son mouvement, avec une petite erreur et en évitant leurs murets ; une fois sur
  quatre en Super Tir.
- Réglage mesuré entre bots : 11 à 18 % de tirs réussis.

### Noyau Instable

Patate chaude en vue subjective, dans une salle de réacteur (44 × 44, hauteur 14) à deux
niveaux (`ReactorArena.js`), avec rampes et **4 tremplins** (poussée verticale de 17).
Manche classique de **150 s**.

- Une **bombe** (le Noyau) est confiée à un joueur tiré au sort. Elle explose **15 s** plus
  tard : le porteur est éliminé (cause `explosion`), devient spectateur, et l'onde repousse
  les voisins (rayon 6) sans les blesser. Une nouvelle bombe est alors confiée à un autre
  survivant. Si le porteur quitte la partie, la bombe passe à un autre joueur avec au moins
  5 s restantes.
- Le porteur court 20 % plus vite (8,4 au lieu de 7), son écran est bordé d'un halo rouge
  et le bip de la bombe s'accélère à l'approche de l'explosion.
- **Dash électrique** (porteur, `E` ou clic gauche, recharge 1,5 s) : si un joueur est devant
  (portée 1,45), la bombe lui est transférée. Le donneur est **invulnérable 0,8 s** et le
  receveur ne peut pas dasher pendant 0,8 s. L'élimination est créditée au dernier passeur.
- **Bond d'esquive** (autres joueurs, `E` ou clic gauche, recharge 3 s) : impulsion de
  18 pendant 0,18 s.
- Classement : dernier en vie ; à la fin du temps, ex æquo des survivants, départagés par les
  éliminations causées.
- **Bots** (`NoyauInstableBot.js`) : le porteur fonce sur le survivant le plus proche et
  dashe à portée ; les autres fuient le porteur par les rampes et les tremplins, et
  esquivent d'un bond quand il arrive.

### Balayage Laser

Dernier survivant dans un anneau de confinement (`LaserArena.js`) dont le pilier central
tourne en projetant des lasers rouges. Manche classique de **120 s**.

- **3 points de vie** ; chaque laser touché retire 1 point, puis **1 s d'invulnérabilité**.
  Un joueur à 0 est éliminé (cause `laser`, sans auteur).
- Lasers **bas** (hauteur 0 à 0,6) : se franchissent en sautant. Lasers **hauts** (1,2 à 2,3) :
  on passe dessous en glissant (`E` ou clic gauche, 0,7 s, recharge 1,2 s).
- Première phase 3 s après le « GO », puis une nouvelle **toutes les 10 s** : le pilier tourne
  plus vite (jusqu'à 2,6 rad/s), le sens peut s'inverser (alarme sonore et visuelle
  **1,5 s** avant), des lasers se croisent, et des **dalles** de l'anneau (3 anneaux de 12
  secteurs) sont électrifiées : alerte orange 1,5 s puis décharge de 0,7 s.
- Vitesse 6,5. À la fin du temps, les survivants sont départagés par leurs **points de vie**,
  puis les éliminations, puis ex æquo.
- **Bots** (`BalayageLaserBot.js`) : calculent la date d'arrivée de chaque faisceau
  (angle et vitesse de `game`), puis sautent (bas) ou glissent (haut) au bon moment avec une
  petite marge d'erreur propre à chaque bot ; ils quittent les dalles qui vont s'électrifier.

### Zone de Quarantaine

Tempête de radiations sur le pont d'un croiseur (64 × 44, `QuarantineArena.js`). Un **dôme
cyan** mobile protège les joueurs ; manche classique de **120 s**.

- Rayon du dôme : 12 au départ, immobile 6 s, il rétrécit jusqu'à 2,2 à 105 s en suivant des
  points de passage (vitesse 1,8).
- **Oxygène** : 4 s hors du dôme avant l'élimination (cause `radiation`) ; teinte verte et
  bip pendant l'épuisement. Dans le dôme, la jauge se recharge en 2 s.
- **Onde répulsive** (`E` ou clic gauche, recharge 3,5 s) : cône de 60° de part et d'autre du
  regard, portée 7, sans dégâts, repousse à 22 pendant 0,45 s. Une élimination par radiation
  est créditée au dernier qui a repoussé la victime (6 s).
- Vitesse 7. À la fin du temps, départage par l'**oxygène** restant, puis les éliminations,
  puis ex æquo.
- **Bots** (`ZoneQuarantaineBot.js`) : rejoignent en permanence le centre mobile du dôme,
  sautent les murets qui les bloquent et déclenchent l'onde quand un adversaire proche du
  bord du dôme est devant eux.

### Protocole Fantôme

Infiltration en vue subjective dans un labyrinthe de coursives presque noir
(`GhostArena.js`, généré à chaque manche : grille 17 × 17 de pas 3,5, murs de 4,2, boucles et
salles). Manche classique de **70 s**.

- Vitesse 6,2. **`Maj` maintenue = se faufiler** (accroupi, 2,8, silencieux) : dans ce mini-jeu
  `sprint` de `game:input` signifie « se faufiler » et non sprinter.
- **Bruit** : au-dessus de 1,2 unité par seconde, hors faufilement, le joueur est `noisy` : le
  client dessine des anneaux au sol et joue des pas métalliques. Immobile ou faufilé, il est
  quasi invisible (silhouette atténuée côté client).
- **Sonar** (`E` ou clic gauche, recharge 3,5 s) : impulsion de 0,5 s, portée 26, qui révèle
  1,5 s à travers les murs les silhouettes touchées (`revealed`, 0 à 1) ; le lanceur ralentit
  (×0,35) pendant l'impulsion. Le sonar arme ensuite la **ruée plasma** pendant 1,5 s : un
  second appui lance une ruée de 0,4 s (vitesse 23) qui élimine d'un contact (portée 1,15,
  cause `plasma`) ; elle révèle le lanceur 1 s.
- **Anti-camping** : après 45 s, un **flash rouge** (`redFlash`) révèle tout le monde 1,2 s,
  toutes les 5 s. `game.nextFlashMs` donne l'échéance.
- Le serveur diffuse toutes les positions : le noir et la discrétion sont **des effets
  d'affichage du client**, la vérité reste côté serveur.
- Fin : dernier en vie ou fin du temps ; survivants ex æquo, départagés par les éliminations.
- **Bots** (`GhostProtocolBot.js`) : embuscade immobile dans un coin sombre, sonar régulier,
  puis ruée sur la silhouette révélée la plus proche (chemins de `shared/gridPath.js`). Ils ne
  voient un adversaire que s'il est révélé, bruyant (portée 15) ou tout proche (3,5).

### L'Œil de la Sentinelle

« 1, 2, 3, Soleil » mortel en vue subjective, dans un hall de 24 × 80 (`SentinelArena.js`).
Une tourelle géante au fond surveille les joueurs, qui partent du côté opposé et doivent
atteindre le **terminal d'arrêt**. Manche classique de **60 s**.

- **3 points de vie**, vitesse 6,5. Cycle : phase **verte** (5 s au début, puis 3,5 à 5,5 s) →
  **alerte** 1 s (`sentinelAlert`, alarme) → phase **rouge** de 2,2 à 3,8 s (`sentinelRed`) →
  retour au vert (`sentinelGreen`).
- En phase rouge, tout joueur **exposé** (en ligne de vue de la tourelle, hors abri) qui bouge
  (> 0,8 unité par seconde) ou tourne la caméra brusquement (0,7 rad en 0,25 s) est touché
  (`sentinelHit`, -1 point de vie, 1,2 s d'invulnérabilité) ; 0,25 s de grâce au début de la
  phase. À 0 point de vie : élimination (cause `sentinel`).
- **Brouillage** (`E` ou clic gauche, recharge 4 s) : onde dans un cône de 15° (portée 14) qui
  fait **glisser** un adversaire pendant 0,6 s (donc en mouvement en phase rouge). S'il est
  touché dans les 5 s, l'élimination est créditée à l'auteur. Sans cible, la même touche
  active un **micro-bouclier** de 0,8 s (`sentinelShield`) qui absorbe un tir (`blocked`).
- Arrivée au terminal (`escaped`) : le joueur est sauvé et suit les autres en spectateur. La
  manche s'arrête quand plus personne n'est en course.
- Classement : les sauvés devant, par **ordre d'arrivée**, puis les autres selon leur avancée
  vers le terminal (`getSurvivorScore`), puis les éliminations.
- **Bots** (`SentinelEyeBot.js`) : avancent en phase verte par un chemin de grille, s'immobilisent
  après un temps de réaction à l'alerte, et brouillent les joueurs placés devant eux pendant
  que la Sentinelle regarde.

### Gravité Zéro

Survie sur un champ de débris flottant au-dessus du vide (`DebrisField.js`), en vue subjective.
Manche classique de **90 s**.

- Gravité : **1 G**, **0,35 G** ou **1,8 G**, changée toutes les **10 s** ; l'avertissement
  (`gravityWarn`, 2 s avant) annonce la suivante, puis `gravityShift`. `game` :
  `{ gravity, nextGravity, shiftInMs, warning }`. Le serveur applique la gravité par
  `gravityScale` de `shared/avatarPhysics.js`.
- **Canon à impulsion** (`E` ou clic gauche, recharge 2 s) : cône de 35° (portée 9), repousse
  fort (16, élan vertical 4,5) et étourdit 0,4 s ; recul de 4 pour le tireur. Une chute sous la
  hauteur -12 élimine (cause `fall`), créditée au dernier tireur pendant 4 s.
- Saut avec `Espace`. Les débris sont des plateformes fixes de tailles différentes ; un joueur
  sans appui tombe.
- Fin : dernier en vie ou fin du temps (survivants ex æquo, départagés par les éliminations).
- **Bots** (`ZeroGravityBot.js`) : sautent de débris en débris par le chemin le plus court vers
  l'adversaire le plus proche, adaptent leurs sauts à la gravité en cours et tirent le canon
  quand un adversaire est aligné devant eux.

### Pluie de Météores

Dernier survivant sur une plateforme circulaire (rayon 20) en plaques de 3 destructibles
(`MeteorArena.js`), en vue subjective. Manche classique de **90 s**.

- Un météore s'annonce par un **cercle rouge** au sol 2 s avant l'impact (`meteorWarn`), puis
  frappe (`meteorImpact`) : les plaques du rayon sont détruites (`tiles`), le cœur (45 % du
  rayon) élimine (cause `meteor`, sans auteur) et le souffle repousse. Le niveau monte toutes les
  12 s (jusqu'à 7) : plus de météores, plus gros (rayon 2,8, +0,45 par niveau, 6 au plus).
  Premier impact 3 s après le « GO ».
- **Bulle déflectrice** (`E` ou clic gauche, 1 s, recharge 3,5 s, rayon 3) : repousse les
  voisins (`bubble`) ; une chute dans le vide est créditée au dernier qui a repoussé la victime
  (4 s, cause `fall`).
- `game` : `{ level, plates, meteors: [{ id, x, z, radius, leftMs }] }`, où `plates` est la
  chaîne des plaques restantes.
- Fin : dernier en vie ou fin du temps (survivants ex æquo, départagés par les éliminations).
- **Bots** (`MeteorRainBot.js`) : fuient les cercles d'alerte, contournent les trous (en
  sautant les plus étroits) et lèvent la bulle quand un voisin menace de les pousser vers un trou.

### Touches modifiables et tableau des scores

- Bouton « Touches » (barre d'outils) : ouvre le menu `ui/keybindings.js`. Chaque action
  (déplacements, saut, action, sprint, bouclier, accroupissement, tableau des scores) peut
  être réattribuée ; les touches sont conservées sur l'ordinateur (`localStorage`, clé
  `voidprotocol.keys`). Les flèches doublent toujours les déplacements. `Échap` et `F11` sont
  réservés ; attribuer une touche déjà prise échange les deux actions.
- **TAB** (modifiable) maintenue : affiche le tableau des scores du salon (`ui/scoreboard.js`),
  classé par points puis éliminations. Il se ferme au relâchement ou quand la fenêtre perd la
  main.

## 6. Registre des événements Socket.io

### Client → serveur

Avec accusé de réception, de la forme `{ ok: true, ... }` ou `{ ok: false, error }`.
Pour `room:create`, `room:join` et `room:rejoin`, la réussite renvoie
`{ ok, session: { code, playerId, token }, room, phase }`, où `room` suit `room:state` et
`phase` suit `tournament:phase`.

| Événement | Sens | Données | Rôle |
|-----------|------|---------|------|
| `room:create` | C → S | `{ name, color }` | Créer un salon (et en devenir l'Admin) |
| `room:join` | C → S | `{ code, name, color }` | Rejoindre un salon |
| `room:rejoin` | C → S | `{ code, playerId, token }` | Reprendre sa place |
| `room:leave` | C → S | aucune | Quitter le salon |
| `room:chat` | C → S | `{ text }` ou `{ emote }`, l'un ou l'autre | Message ou émote (lobby) |
| `room:settings` | C → S | `{ maxPlayers?, mode?, gameCount?, roundsPerGame?, selectedGames? }` : `maxPlayers` de 4 à 8, `mode` vaut `tournament` ou `custom`, `gameCount` de 2 à 6, `roundsPerGame` de 1 à 3, `selectedGames` une liste d'identifiants connus sans doublon (vide permis) | Réglages (Admin, lobby) |
| `room:addBot` | C → S | aucune | Ajouter un bot (Admin, lobby, salon non complet) |
| `room:removeBot` | C → S | aucune | Retirer le dernier bot ajouté (Admin, lobby) |
| `room:kick` | C → S | `{ playerId }` | Exclure un joueur ou un bot (Admin, lobby ou partie) |
| `room:transferAdmin` | C → S | `{ playerId }` : humain connecté | Transférer le rôle d'Admin |
| `tournament:start` | C → S | aucune | Lancer le tournoi (Admin) |
| `tournament:ready` | C → S | aucune | Se déclarer prêt (écran des règles uniquement) |
| `tournament:returnToLobby` | C → S | aucune | Renvoyer tout le monde au lobby (Admin, tournoi en cours ou podium) |
| `game:forceEnd` | C → S | aucune | Terminer la manche en cours (Admin) |
| `debug:login` | C → S | `{ key }` | Activer le mode développeur pour cette connexion. Réponse `{ ok: true, developer: true }` |
| `game:debug` | C → S | `{ action }` | Action de debug de la manche (mode développeur) : `pause`, `resume`, `nextWave`, `dropNow`, `resetArena` |
| `game:input` | C → S | `{ x, z, jump, action, sprint?, shield?, cancel?, zoom?, yaw?, pitch?, viewTime? }` | Entrées du joueur, sans accusé, envoyées à chaque changement |

Champs de `game:input` :

- `x`, `z` : entre -1 et 1. En vue plongeante, `z` est positif vers la caméra ; en vue
  subjective, ils sont relatifs au regard (`x` vers la droite, `z` vers l'arrière).
- `jump`, `action` : booléens. `action` vaut poussée, accroupissement ou tir selon le
  mini-jeu et le rôle ; dans `orbital-bombardment`, la maintenir charge et la relâcher lance.
- `sprint` : booléen (`Maj` maintenue), faux par défaut.
- `shield`, `cancel` : booléens, faux par défaut, envoyés par les vues à bouclier
  (`orbital-bombardment`). `shield` : clic droit ou `E` maintenu, le bouclier s'activant à
  l'appui. `cancel` : le clic gauche a été abandonné sans que le joueur le relâche (capture
  perdue, fenêtre quittée ou coupure) ; la charge est annulée sans tir.
- Vue subjective seulement : `zoom` (booléen, lunette maintenue), `yaw` et `pitch`
  (radians ; lacet 0 vers la baie, ramené dans [-π, π[ ; tangage positif vers le haut, borné
  à ±1,5), `viewTime` (date de la manche affichée, en millisecondes, absente tant qu'aucun
  état n'est affiché). Le seul mouvement du regard est envoyé au plus 30 fois par seconde.

Limites de débit par connexion : 20 requêtes en rafale puis 10 par seconde ; 90 `game:input`
par seconde ; `room:chat` : 5 en rafale puis 1 par seconde ; `debug:login` : 5 essais en
rafale puis 1 toutes les 5 s. Un message de plus de 4 096 octets est refusé.

### Serveur → client

| Événement | Sens | Données | Rôle |
|-----------|------|---------|------|
| `room:state` | S → C | `{ code, adminId, inTournament, maxPlayers, mode, gameCount, roundsPerGame, selectedGames, games: [{ id, name }], players: [{ id, name, color, connected, bot, score, eliminations }] }` | État du salon, à chaque changement (un bot est toujours `connected`) |
| `room:chat` | S → C | `{ playerId, name, color, text }` ou `{ playerId, name, color, emote }` | Message ou émote diffusé au salon |
| `room:kicked` | S → C | `{}` | Ce joueur vient d'être exclu du salon |
| `session:replaced` | S → C | `{}` | La place a été reprise par une autre connexion |
| `tournament:phase` | S → C | voir ci-dessous | Changement de phase |
| `tournament:readyState` | S → C | `{ readyIds, playerCount, remainingMs }` : joueurs connectés prêts, nombre de joueurs connectés, attente restante | Pendant les règles, à chaque confirmation, départ, déconnexion ou reconnexion |
| `tournament:countdown` | S → C | `{ value }` : 3, 2, 1, puis 0 pour GO | Compte à rebours |
| `game:state` | S → C | `{ tick, timeMs, timeLeftMs, players: [{ id, x, y, z, ry, alive, grounded, cooldown }], game? }` (champs en plus selon le mini-jeu) | État de la manche, jusqu'à 30 fois par seconde, préparation comprise |
| `game:event` | S → C | `{ type, ... }`, voir ci-dessous | Événement ponctuel (effets, sons) |

`x`, `y`, `z` désignent les pieds de l'avatar et `ry` son orientation (0 vers les `z`
positifs). `cooldown` vaut de 0 (poussée ou tir prêt) à 1. `timeMs` est négatif pendant une
préparation.

Champs de joueur ajoutés par `hangar-escape` : `pitch`, `crouched`, `escaped`, `hp` (0 à 2,
toujours 0 pour un Chasseur), `stamina` (0 à 1), `sprinting`, `boosted` (panique), `zoom`,
`beam` (longueur du laser, 0 sans laser). `alive` vaut `false` dès que le joueur n'est plus
en jeu (éliminé, sauvé ou parti). Champs ajoutés par `holographic-protocols` : `stun` (0 à 1,
fraction d'étourdissement restante) et `pitch` (hauteur du regard).

Champs de joueur ajoutés par `orbital-bombardment` : `pitch`, `hp` (0 à 3), `ownOrb` (sa
propre orbe est en main), `capturedFrom` (identifiant du propriétaire de l'orbe capturée, ou
`null`), `charge` (0 à 1), `shield` (fraction restante du bouclier, 0 sans bouclier),
`invulnerable`. Son champ `cooldown` est la recharge du bouclier.

| `type` | Données en plus | Mini-jeu |
|--------|-----------------|----------|
| `jump` | `playerId` | tous |
| `eliminated` | `playerId`, `by` (peut valoir `null`), `cause` : `fall`, `shot`, `headshot`, `orb`, `explosion`, `laser`, `radiation`, `plasma`, `sentinel`, `meteor` ou `disconnect` | tous |
| `push` | `playerId`, `hits` : identifiants touchés | `holographic-protocols` |
| `shot` | `playerId`, `from: { x, y, z }`, `to: { x, y, z }`, `hit` (identifiant ou `null`), `zone` (`body`, `head` ou `null`), `lethal` (booléen) | `hangar-escape` |
| `escaped` | `playerId` | `hangar-escape` |
| `stun` | `playerId` (joueur étourdi), `by` (auteur) | `holographic-protocols` |
| `waveTick` | `value` : 3, 2, 1 | `holographic-protocols` |
| `tilesFall` | `tiles` : indices de dalles (0 à 80) | `holographic-protocols` |
| `tilesRise` | aucune | `holographic-protocols` |
| `tilesVanish` | `tiles` | `holographic-protocols` |
| `orbThrow` | `playerId` (lanceur), `orbId`, `power` (0 à 1), `super` | `orbital-bombardment` |
| `shield` | `playerId` | `orbital-bombardment` |
| `parry` | `playerId` (qui pare), `by` (lanceur), `orbId`, `perfect`, `captured`, `x`, `y`, `z` | `orbital-bombardment` |
| `orbHit` | `playerId` (touché), `by`, `damage` (1 ou 2), `hp` (restants), `super` | `orbital-bombardment` |
| `orbImpact` | `orbId`, `x`, `y`, `z`, `surface` : `platform`, `cover` ou `void` | `orbital-bombardment` |
| `coverHit` | `index` (muret), `hp` (restants, 0 : détruit) | `orbital-bombardment` |
| `ringLink` | aucune (les plateformes se touchent) | `orbital-bombardment` |
| `diskOpen` | aucune (le disque central commence à apparaître) | `orbital-bombardment` |
| `orbReturn` | `playerId` (propriétaire qui retrouve son orbe après un vol ou une capture) | `orbital-bombardment` |
| `dash` | `playerId` | `unstable-core` |
| `leap` | `playerId` | `unstable-core` |
| `pad` | `playerId`, `x`, `z` (tremplin utilisé) | `unstable-core` |
| `bombStart` | `playerId` (porteur), `ms` (compte à rebours), `reason` | `unstable-core` |
| `bombPass` | `from`, `to` | `unstable-core` |
| `explosion` | `playerId`, `x`, `y`, `z`, `radius` | `unstable-core` |
| `slide` | `playerId` | `laser-sweep` |
| `laserPhase` | aucune | `laser-sweep` |
| `laserAlarm` | aucune | `laser-sweep` |
| `tilesWarn` | `tiles` : indices de dalles (0 à 35) | `laser-sweep` |
| `tilesZap` | `tiles` | `laser-sweep` |
| `laserHit` | `playerId`, `source` : `beam` ou `floor`, `hp` (restants) | `laser-sweep` |
| `wave` | `playerId`, `hits` : identifiants repoussés | `quarantine-zone` |
| `domeShrink` | aucune | `quarantine-zone` |
| `sonar` | `playerId`, `x`, `z` | `ghost-protocol` |
| `ghostDash` | `playerId` | `ghost-protocol` |
| `redFlash` | aucune | `ghost-protocol` |
| `sentinelAlert` | aucune (alerte de 1 s avant la phase rouge) | `sentinel-eye` |
| `sentinelRed` | aucune | `sentinel-eye` |
| `sentinelGreen` | aucune | `sentinel-eye` |
| `sentinelHit` | `playerId`, `hp` (restants), `blocked` (absorbé par un micro-bouclier) | `sentinel-eye` |
| `sentinelShield` | `playerId` | `sentinel-eye` |
| `jam` | `playerId`, `hits` : identifiants brouillés | `sentinel-eye` |
| `gravityWarn` | `gravity` (la prochaine) | `zero-gravity` |
| `gravityShift` | `gravity` (la nouvelle) | `zero-gravity` |
| `impulse` | `playerId`, `hits` : identifiants repoussés | `zero-gravity` |
| `meteorWarn` | `id`, `x`, `z`, `radius`, `ms` | `meteor-rain` |
| `meteorImpact` | `id`, `x`, `z`, `radius`, `tiles` : plaques détruites | `meteor-rain` |
| `bubble` | `playerId` | `meteor-rain` |

`game` (propre au mini-jeu) pour `holographic-protocols` :
`{ wave, stage, stageMs, target, paused, tiles }` où `stage` vaut `idle` (avant la première
vague), `announce`, `fall` ou `rise`, `stageMs` le temps restant de l'étape, `target`
l'indice de la forme cible (-1 avant la première vague), et `tiles` une chaîne de
81 caractères, un par dalle : `0` à `3` (indice de la forme dans `setup.shapes`), `.` (pas
encore de forme), `v` (dalle tombée qui se désintègre) ou `-` (dalle disparue). Son
`setup` : `{ grid, pitch, tileHalf, supportHalf, shapes, announceMs, fallMs, riseMs,
firstWaveMs }`.

`game` pour `orbital-bombardment` : `{ radius, standing, covers, linked, disk, orbs }`, où `linked`
dit que les plateformes se touchent, `disk` est la taille du disque central (0 à 1, 0 tant qu'il
n'est pas apparu) et `radius` le rayon courant du cercle des plateformes (de `setup.radius`
vers `setup.minRadius`), `standing` dit pour chaque plateforme (dans l'ordre de
`setup.platforms`) si elle tient encore (`false` : elle est tombée), `covers` les points restants de
chaque muret (0 à 2, dans l'ordre de `setup.covers`) et `orbs` les seules orbes en vol :
`[{ id, owner, thrower, x, y, z, vx, vy, vz, super, state }]`. `id` est le numéro de la
plateforme du propriétaire et `state` vaut `flying`, `pending` (impact en suspens) ou
`deflected`. Son `setup` : `{ radius, minRadius, shape: { halfFront, halfBack, halfDepth, hole,
touchRadius, diskRadius, ringClosed }, platforms: [{ owner, angle, x, z }], covers: [{ platform,
x0, x1, y0, y1, z0, z1 }], orb: { radius, gravity }, chargeMs, hitPoints, eyeHeight, shield:
{ radius, height, halfAngle, durationMs, perfectMs } }`, `radius` étant le rayon de départ,
`halfFront` / `halfBack` les demi-largeurs du trapèze côté centre et à l'arrière, et les murets
étant décrits dans le repère de leur plateforme (x vers la droite d'un joueur tourné vers le
centre, z vers l'extérieur).

Champs de joueur ajoutés par `unstable-core` : `pitch`, `carrier` (porte le Noyau),
`cooldown` (dash ou bond), `bursting` (en plein dash ou bond), `immune` (invulnérabilité de
transfert). `game` : `{ carrier, remainingMs, totalMs }`.

Champs de joueur ajoutés par `laser-sweep` : `pitch`, `hp` (0 à 3), `invulnerable`,
`crouched`, `sliding`, `cooldown` (glissade). `game` : `{ phase, active, angle, speed, dir,
beams, alarm, phaseLeftMs, tiles }`, où `tiles` est une chaîne de 36 caractères, un par dalle.

Champs de joueur ajoutés par `quarantine-zone` : `pitch`, `oxygen` (0 à 1), `inDome`,
`cooldown` (onde), `knocked`. `game` : `{ x, z, radius, shrinking }` (le dôme).

Champs de joueur ajoutés par `ghost-protocol` : `pitch`, `crouched`, `noisy`, `revealed`
(0 à 1), `ability` (`sonar` ou `dash` armé), `cooldown` (sonar). `game` : `{ nextFlashMs }`.
Par `sentinel-eye` : `pitch`, `hp` (0 à 3), `invulnerable`, `saved`, `rank` (ordre d'arrivée,
0 si non arrivé), `shield`, `exposed`, `cooldown` (brouillage), `gliding`. `game` :
`{ phase, phaseLeftMs }`, où `phase` vaut `green`, `alert` ou `red`. L'événement `escaped`
sert aussi à `sentinel-eye` (arrivée au terminal). Par `zero-gravity` : `pitch`, `cooldown`
(canon), `stun`. `game` : `{ gravity, nextGravity, shiftInMs, warning }`. Par `meteor-rain` :
`pitch`, `cooldown` (bulle), `bubble` (fraction restante), `stun`. `game` : `{ level, plates,
meteors }`. Le `setup` de chaque mini-jeu décrit son arène (labyrinthe, hall, débris, plaques).

Données de `tournament:phase` :

| `phase` | Champs |
|---------|--------|
| `lobby` | aucun autre |
| `rules`, `countdown`, `playing`, `scores`, `podium` | `durationMs`, `remainingMs`, `round: { gameNumber, gameCount, roundNumber, roundsPerGame, unit, isLast }`, `game: { id, name, rules }` |
| `roulette` | `durationMs` (6 000), `remainingMs`, `round` (sans `isLast` utile), `game: { id, name, rules }` : le mini-jeu tiré, `roulette: { candidates: [{ id, name }] }` : les mini-jeux encore en lice, dont le tiré |
| `rules` en plus | `ready: { readyIds, playerCount }` (`durationMs` reste à 10 000 même si l'attente est raccourcie) |
| `countdown`, `playing` en plus | `setup` (propre au mini-jeu), `state` (comme `game:state`) |
| `scores` en plus | `results: [{ id, name, color, rank, points, eliminations, survived }]` (`rank` vaut `null` pour un absent), `standings` |
| `scores` d'un mini-jeu à rotations | `interim` (booléen), `results: [{ id, name, color, rank, points, eliminations, saved, bonus, performance, gain }]` (cumuls sur le mini-jeu, `gain` : performance de la dernière rotation ; `points` vaut 0 si `interim`), `standings` |
| `podium` en plus | `standings` |

`standings` : `[{ id, name, color, score, eliminations, rank }]`.

`round.unit` vaut « Manche » ou « Rotation ». `roundsPerGame` vaut le réglage du salon, ou le
nombre de rotations d'un mini-jeu à rotations (`null` sur son écran des règles, où ce nombre
n'est pas encore connu). `isLast` signale que la manche clôt le tournoi (mini-jeu à
rotations : vrai seulement sur son tableau final). Avec une préparation, la phase
`countdown` dure `prepMs` (5 000 pour `hangar-escape`).

`setup` de `hangar-escape` : `{ map, sniperIds, eye: { standing, crouched }, hitPoints }`, où
`map` vaut `{ halfWidth, halfLength, height, booth, window, volume, sniperArea, exit,
startZone, zones: [{ name, z0, z1 }], boxes: [{ kind, x0, x1, y0, y1, z0, z1 }] }`.

## 7. Commandes Claude Code

| Commande | Usage |
|----------|-------|
| `/nouveau-minijeu <idée>` | Planifier, faire valider, puis coder un mini-jeu |
| `/debug <description du bug>` | Tracer un bug de bout en bout et le corriger |
