// Bruitages synthétisés avec la Web Audio API ; aucun fichier son.

import { loadValue, saveValue } from './storage.js';

const MUTE_KEY = 'voidprotocol.muted';
const MASTER_VOLUME = 0.35;

export function createAudio() {
  let context = null;
  let master = null;
  let noiseBuffer = null;
  let muted = loadValue(MUTE_KEY) === true;

  function ensureContext() {
    if (!context) {
      context = new AudioContext();
      master = context.createGain();
      master.gain.value = MASTER_VOLUME;
      master.connect(context.destination);

      noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const samples = noiseBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    }
    if (context.state === 'suspended') context.resume();
  }

  // Enveloppe : attaque courte puis extinction exponentielle.
  function envelope(start, duration, volume) {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(volume, 0.0002), start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    gain.connect(master);
    return gain;
  }

  function tone({ from, to = from, duration, type = 'sine', volume = 0.5, delay = 0 }) {
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
    oscillator.connect(envelope(start, duration, volume));
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  function noise({ from, to, duration, volume = 0.4, delay = 0 }) {
    const start = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + duration);
    source.connect(filter);
    filter.connect(envelope(start, duration, volume));
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  const sounds = {
    click: (v) => tone({ from: 900, to: 1500, duration: 0.07, type: 'square', volume: 0.18 * v }),
    countdown: (v) => tone({ from: 440, duration: 0.18, type: 'triangle', volume: 0.6 * v }),
    go: (v) => {
      for (const frequency of [660, 880, 1320]) {
        tone({ from: frequency, duration: 0.5, type: 'sawtooth', volume: 0.22 * v });
      }
    },
    jump: (v) => tone({ from: 230, to: 620, duration: 0.2, type: 'square', volume: 0.22 * v }),
    push: (v) => {
      noise({ from: 2200, to: 260, duration: 0.22, volume: 0.7 * v });
      tone({ from: 160, to: 60, duration: 0.18, volume: 0.6 * v });
    },
    eliminated: (v) => {
      tone({ from: 520, to: 45, duration: 0.7, type: 'sawtooth', volume: 0.4 * v });
      noise({ from: 900, to: 90, duration: 0.6, volume: 0.6 * v });
    },
    // Tir plasma : claquement aigu qui chute, doublé d'un souffle.
    plasma: (v) => {
      tone({ from: 2400, to: 90, duration: 0.32, type: 'sawtooth', volume: 0.34 * v });
      tone({ from: 1300, to: 180, duration: 0.22, type: 'square', volume: 0.16 * v });
      noise({ from: 5200, to: 700, duration: 0.2, volume: 0.45 * v });
    },
    reload: (v) => {
      tone({ from: 620, to: 930, duration: 0.09, type: 'triangle', volume: 0.35 * v });
      tone({ from: 1240, duration: 0.1, type: 'triangle', volume: 0.3 * v, delay: 0.09 });
    },
    saved: (v) => {
      [660, 880, 1175, 1760].forEach((frequency, index) => {
        tone({ from: frequency, duration: 0.24, type: 'sine', volume: 0.42 * v, delay: index * 0.07 });
      });
    },
    zoom: (v) => tone({ from: 380, to: 1100, duration: 0.12, type: 'sine', volume: 0.3 * v }),
    // Tir au corps confirmé chez le Chasseur : double tic sec.
    hitmarker: (v) => {
      tone({ from: 1760, to: 1320, duration: 0.06, type: 'square', volume: 0.3 * v, delay: 0.04 });
      noise({ from: 6000, to: 3000, duration: 0.05, volume: 0.4 * v, delay: 0.04 });
    },
    // Armure brisée : choc métallique aux harmoniques dissonantes.
    armor: (v) => {
      noise({ from: 3800, to: 900, duration: 0.14, volume: 0.8 * v });
      [311, 523, 877, 1427].forEach((frequency, index) => {
        tone({ from: frequency, to: frequency * 0.97, duration: 0.55 - index * 0.08, type: 'triangle', volume: 0.3 * v });
      });
    },
    // Tir en pleine tête : claquement suivi d'un tintement aigu, reconnaissable entre tous.
    headshot: (v) => {
      noise({ from: 7000, to: 1800, duration: 0.09, volume: 0.7 * v });
      tone({ from: 2637, duration: 0.5, type: 'sine', volume: 0.45 * v, delay: 0.05 });
      tone({ from: 3951, duration: 0.4, type: 'sine', volume: 0.25 * v, delay: 0.05 });
      tone({ from: 220, to: 70, duration: 0.25, type: 'square', volume: 0.22 * v });
    },
    chat: (v) => {
      tone({ from: 740, duration: 0.07, type: 'sine', volume: 0.22 * v });
      tone({ from: 1108, duration: 0.09, type: 'sine', volume: 0.2 * v, delay: 0.06 });
    },
    // Annonce du rôle au début d'une rotation.
    hunter: (v) => {
      [196, 147, 196].forEach((frequency, index) => {
        tone({ from: frequency, duration: 0.26, type: 'sawtooth', volume: 0.35 * v, delay: index * 0.2 });
      });
    },
    fugitive: (v) => {
      [392, 587, 784].forEach((frequency, index) => {
        tone({ from: frequency, duration: 0.18, type: 'triangle', volume: 0.45 * v, delay: index * 0.12 });
      });
    },
    // Protocoles Holographiques.
    waveStart: (v) => {
      [440, 660, 880].forEach((frequency, index) => {
        tone({ from: frequency, duration: 0.25, type: 'triangle', volume: 0.45 * v, delay: index * 0.07 });
      });
    },
    waveTick: (v) => tone({ from: 560, duration: 0.14, type: 'square', volume: 0.3 * v }),
    tilesFall: (v) => {
      tone({ from: 300, to: 38, duration: 1.1, type: 'sawtooth', volume: 0.45 * v });
      noise({ from: 700, to: 60, duration: 1.1, volume: 0.7 * v });
    },
    tilesRise: (v) => {
      tone({ from: 90, to: 420, duration: 0.55, type: 'triangle', volume: 0.4 * v });
      noise({ from: 200, to: 1400, duration: 0.5, volume: 0.25 * v });
    },
    tilesVanish: (v) => {
      for (let i = 0; i < 6; i += 1) {
        noise({ from: 4200, to: 700, duration: 0.18, volume: 0.45 * v, delay: 0.2 + i * 0.06 });
      }
      tone({ from: 1400, to: 160, duration: 0.5, type: 'square', volume: 0.2 * v, delay: 0.2 });
    },
    stun: (v) => {
      noise({ from: 5200, to: 900, duration: 0.3, volume: 0.6 * v });
      tone({ from: 90, to: 880, duration: 0.12, type: 'sawtooth', volume: 0.35 * v });
      tone({ from: 880, to: 70, duration: 0.2, type: 'square', volume: 0.25 * v, delay: 0.1 });
    },
    roundWin: (v) => {
      [523, 659, 784].forEach((frequency, index) => {
        tone({ from: frequency, duration: 0.2, type: 'triangle', volume: 0.5 * v, delay: index * 0.1 });
      });
    },
    victory: (v) => {
      [523, 659, 784, 1047, 784, 1047].forEach((frequency, index) => {
        tone({ from: frequency, duration: 0.28, type: 'square', volume: 0.22 * v, delay: index * 0.15 });
      });
      for (const frequency of [523, 659, 784, 1047]) {
        tone({ from: frequency, duration: 1.2, type: 'triangle', volume: 0.3 * v, delay: 0.95 });
      }
    },
  };

  return {
    play(name, volume = 1) {
      if (muted) return;
      ensureContext();
      sounds[name](volume);
    },
    isMuted: () => muted,
    toggleMuted() {
      muted = !muted;
      saveValue(MUTE_KEY, muted);
      if (context) master.gain.value = muted ? 0 : MASTER_VOLUME;
      return muted;
    },
  };
}
