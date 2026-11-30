import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';

import { DEFAULT_PORT } from './config.js';
import { RoomManager } from './RoomManager.js';
import {
  parseAdminLogin,
  parseBotRemoval,
  parseDebug,
  parseInput,
  parseJoin,
  parseProfile,
  parseRejoin,
  parseSettings,
} from './validation.js';

const port = process.env.PORT || DEFAULT_PORT;
// Clé du mode admin. Sans elle, le mode admin est désactivé.
const adminKey = process.env.ADMIN_KEY || null;

const app = express();
// Toutes les origines sont acceptées : l'application Electron compilée charge ses pages
// depuis un fichier local et n'a pas d'adresse web fixe.
app.use(cors({ origin: '*' }));

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' },
  maxHttpBufferSize: 4096,
  serveClient: false,
});
const rooms = new RoomManager(io);

app.get('/', (request, response) => {
  response.json({ name: 'VOID PROTOCOL', status: 'ok', rooms: rooms.roomCount });
});

// Contrôle de santé : sert à l'hébergeur et à vérifier que le serveur en ligne est réveillé.
app.get('/health', (request, response) => {
  response.set('Cache-Control', 'no-store').status(200).send('OK');
});

// Limiteur de débit à jetons, un par connexion et par type de message.
function createLimiter(burst, perSecond) {
  let tokens = burst;
  let previous = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(burst, tokens + ((now - previous) / 1000) * perSecond);
    previous = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

const INVALID = { ok: false, error: 'Données invalides.' };

// Comparaison en temps constant : les deux clés sont d'abord condensées à longueur fixe.
function isAdminKey(candidate) {
  if (!adminKey) return false;
  const digest = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(candidate), digest(adminKey));
}

io.on('connection', (socket) => {
  const allowRequest = createLimiter(20, 10);
  const allowInput = createLimiter(90, 90);
  const allowLogin = createLimiter(5, 0.2);

  // Enregistre un message avec accusé de réception : (données, réponse).
  const onRequest = (event, handler) => {
    socket.on(event, (...args) => {
      const reply = typeof args.at(-1) === 'function' ? args.pop() : () => {};
      if (!allowRequest()) {
        reply({ ok: false, error: 'Trop de requêtes, patientez un instant.' });
        return;
      }
      try {
        reply(handler(args[0]));
      } catch (error) {
        console.error(`Erreur pendant « ${event} » :`, error);
        reply({ ok: false, error: 'Erreur interne du serveur.' });
      }
    });
  };

  onRequest('room:create', (payload) => {
    const profile = parseProfile(payload);
    return profile ? rooms.create(socket, profile) : INVALID;
  });

  onRequest('room:join', (payload) => {
    const request = parseJoin(payload);
    return request ? rooms.join(socket, request.code, request.profile) : INVALID;
  });

  onRequest('room:rejoin', (payload) => {
    const request = parseRejoin(payload);
    return request ? rooms.rejoin(socket, request) : INVALID;
  });

  onRequest('room:leave', () => rooms.leave(socket));

  onRequest('room:settings', (payload) => {
    const settings = parseSettings(payload);
    return settings ? rooms.updateSettings(socket, settings) : INVALID;
  });

  onRequest('room:addBot', () => rooms.addBot(socket));

  onRequest('room:removeBot', (payload) => {
    const request = parseBotRemoval(payload);
    return request ? rooms.removeBot(socket, request.playerId) : INVALID;
  });

  onRequest('admin:login', (payload) => {
    const request = parseAdminLogin(payload);
    if (!request) return INVALID;
    if (!adminKey) return { ok: false, error: 'Le mode admin est désactivé sur ce serveur.' };
    if (!allowLogin()) return { ok: false, error: 'Trop d’essais, patientez un instant.' };
    if (!isAdminKey(request.key)) return { ok: false, error: 'Clé admin refusée.' };
    rooms.setAdmin(socket);
    return { ok: true, admin: true };
  });

  onRequest('game:debug', (payload) => {
    const request = parseDebug(payload);
    return request ? rooms.debug(socket, request.action) : INVALID;
  });

  onRequest('tournament:start', () => rooms.startTournament(socket));
  onRequest('tournament:replay', () => rooms.replay(socket));
  onRequest('tournament:ready', () => rooms.ready(socket));
  onRequest('game:simulateEnd', () => rooms.simulateEnd(socket));

  socket.on('game:input', (payload) => {
    if (!allowInput()) return;
    const input = parseInput(payload);
    if (input) rooms.input(socket, input);
  });

  socket.on('disconnect', () => rooms.disconnect(socket));
});

httpServer.on('error', (error) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? `Le port ${port} est déjà utilisé.`
      : `Erreur du serveur : ${error.message}`,
  );
  process.exit(1);
});

httpServer.listen(port, () => {
  console.log(`VOID PROTOCOL : serveur à l’écoute sur le port ${port}`);
});
