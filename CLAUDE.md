# VOID PROTOCOL — Guide de référence

Ce fichier fait autorité sur le projet. Les règles ci-dessous sont obligatoires.

## 1. Vision du projet

**VOID PROTOCOL** est un Arcade Party Game multijoueur en ligne en 3D, dans une ambiance
spatiale futuriste / post-apocalyptique. Il est distribué sous forme d'application Windows
installable (`.exe`).

## 2. Architecture

Le code du jeu tient dans **exactement 2 dossiers**. Aucun autre dossier de code à la racine.

```
server/                  Serveur de jeu
  minigames/             Un module par mini-jeu + gestionnaire central
client-app/              Application de bureau
  client.js              Point d'entrée client (SERVER_URL en tête de fichier)
  minigames/             Un module par mini-jeu + gestionnaire central
```

### `server/`

- Stack : Node.js, Express, Socket.io.
- **Le serveur fait autorité** sur les positions, les collisions, les éliminations et les timers.
- Le serveur ne fait jamais confiance au client : celui-ci envoie des intentions (entrées du
  joueur), le serveur les vérifie, calcule le résultat et le diffuse.
- Le serveur calcule aussi les classements et les points.

### `client-app/`

- Stack : Electron (packaging `.exe` avec `electron-builder`), Three.js en ES Modules,
  Web Audio API.
- Les sons sont **synthétisés** avec la Web Audio API.
- `SERVER_URL` est une constante isolée **en haut de `client.js`**. L'adresse du serveur
  n'est écrite nulle part ailleurs.
- Le client affiche l'état reçu du serveur et ne décide jamais d'une collision, d'une
  élimination, d'un timer ou d'un score.

## 3. Système de jeu et points

### Salons

- Salons privés identifiés par un code de **4 lettres**.
- **4 à 8 joueurs**, nombre configurable par l'hôte du salon.

### Tournoi

- Tournoi en plusieurs manches ; les points s'additionnent d'une manche à l'autre.
- Barème fixe, attribué selon la position à la fin de chaque manche :

| Position | 1er | 2e | 3e | 4e | 5e | 6e | 7e | 8e |
|----------|-----|----|----|----|----|----|----|----|
| Points   | 10  | 8  | 6  | 4  | 3  | 2  | 1  | 0  |

- Avec moins de 8 joueurs, seules les premières positions du barème sont attribuées.

### Règles non définies

Ces points ne sont pas encore tranchés. Les faire valider avant de les coder, puis les
documenter ici :

- Départage des égalités.
- Déconnexion et reconnexion d'un joueur, départ de l'hôte.
- Nombre de manches d'un tournoi et ordre de rotation des mini-jeux.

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

Aucun mini-jeu enregistré pour le moment. Le gestionnaire central reste à créer.

## 6. Registre des événements Socket.io

| Événement | Sens | Données | Rôle |
|-----------|------|---------|------|

Aucun événement défini pour le moment.

## 7. Commandes Claude Code

| Commande | Usage |
|----------|-------|
| `/nouveau-minijeu <idée>` | Planifier, faire valider, puis coder un mini-jeu |
| `/debug <description du bug>` | Tracer un bug de bout en bout et le corriger |
