---
description: Planifier puis coder un nouveau mini-jeu VOID PROTOCOL
argument-hint: <nom ou idée du mini-jeu>
---

Ajoute un nouveau mini-jeu à VOID PROTOCOL.

Demande : $ARGUMENTS

Si la demande est vide, demande-moi d'abord quel mini-jeu je veux créer.

## Étape 1 — Contexte

- Lis `CLAUDE.md`.
- Inspecte le gestionnaire de mini-jeux existant (`server/minigames/` et
  `client-app/minigames/`) ainsi que les mini-jeux déjà enregistrés. Si le gestionnaire
  n'existe pas encore, signale-le et inclus sa création dans le plan.

## Étape 2 — Plan (aucun code)

Propose un plan d'implémentation détaillé couvrant :

- **Règles serveur** : état du jeu, entrées acceptées et leur validation, positions,
  collisions, éliminations, timers.
- **Événements Socket.io** : nom, sens, structure des données, fréquence d'envoi.
- **Scène et objets Three.js** : décor, caméra, objets, animations, interface, sons
  synthétisés.
- **Conditions de victoire** : fin de manche, classement jusqu'à 8 joueurs (salons de 3 à 8,
  test possible seul), égalités, déconnexions, attribution des points selon le barème de
  `CLAUDE.md`.
- **Fichiers** à créer et à modifier.

Si une règle manque ou est ambiguë, pose-moi la question au lieu de la deviner.

**N'écris et ne modifie aucun fichier tant que je n'ai pas validé le plan explicitement.**
Répondre à tes questions ne vaut pas validation : présente le plan mis à jour et attends
mon accord.

## Étape 3 — Implémentation (après validation)

1. Code le module serveur dans `server/minigames/`.
2. Code le module client dans `client-app/minigames/`.
3. Enregistre les deux modules dans le gestionnaire central et dans la rotation.
4. Vérifie chaque événement Socket.io des deux côtés : même nom, même sens, même structure
   de données.
5. Mets à jour `CLAUDE.md` : registre des mini-jeux, registre des événements Socket.io et
   règles tranchées pendant la planification.

Livre du code complet, sans `// TODO` ni passage tronqué.
