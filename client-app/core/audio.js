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
