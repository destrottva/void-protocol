// Enveloppe Socket.io. L'adresse du serveur est fournie par client.js.

import { io } from '../node_modules/socket.io-client/dist/socket.io.esm.min.js';

const REQUEST_TIMEOUT_MS = 5000;

export function createNetwork(url) {
  const socket = io(url, { reconnectionDelayMax: 3000 });

  return {
    get connected() {
      return socket.connected;
    },
    on: (event, handler) => socket.on(event, handler),
    onConnect: (handler) => socket.on('connect', handler),
    onDisconnect: (handler) => socket.on('disconnect', handler),
    onConnectError: (handler) => socket.on('connect_error', handler),
    reconnect: () => socket.connect(),

    // Demande avec accusé de réception : renvoie toujours { ok, ... }.
    async request(event, payload = {}) {
      if (!socket.connected) {
        return { ok: false, timedOut: true, error: 'Serveur injoignable.' };
      }
      try {
        return await socket.timeout(REQUEST_TIMEOUT_MS).emitWithAck(event, payload);
      } catch {
        return { ok: false, timedOut: true, error: 'Le serveur ne répond pas.' };
      }
    },

    // Message sans réponse ; abandonné hors ligne pour ne pas rejouer de vieilles entrées.
    send(event, payload) {
      if (socket.connected) socket.emit(event, payload);
    },
  };
}
