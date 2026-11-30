---
description: Tracer un bug de bout en bout (client, Socket.io, serveur, Three.js) et le corriger
argument-hint: <description du bug>
---

Débogue ce problème dans VOID PROTOCOL.

Bug décrit : $ARGUMENTS

Si la description est vide ou insuffisante pour identifier le problème, demande-moi les
étapes pour le reproduire, le comportement attendu et le comportement observé.

## Étape 1 — Tracer le flux complet

Lis `CLAUDE.md`, puis suis le trajet dans le code réel, maillon par maillon :

1. **Action du joueur** (`client-app/`) : capture de l'entrée et données préparées.
2. **Événement Socket.io** : nom, données émises, récepteur correspondant.
3. **Calcul** (`server/`) : validation, logique, état modifié, événement renvoyé.
4. **Mise à jour visuelle** (Three.js) : réception de l'état et mise à jour de la scène.

Identifie le maillon où le comportement diverge de l'attendu, avec le fichier et la ligne.

## Étape 2 — Expliquer la cause

Avant toute modification, explique la cause exacte en **3 lignes maximum**. Si tu n'as pas
pu l'établir, dis-le et indique ce qu'il faut observer pour la confirmer, sans appliquer de
correctif à l'aveugle.

## Étape 3 — Corriger

- Applique un correctif ciblé sur la cause, en gardant le serveur seul décisionnaire.
- Vérifie les événements Socket.io concernés des deux côtés.
- Mets à jour `CLAUDE.md` si un événement réseau ou un mini-jeu change.
- Livre du code complet, sans `// TODO` ni passage tronqué.
- Indique comment tu as vérifié le correctif, ou ce qu'il me reste à tester.
