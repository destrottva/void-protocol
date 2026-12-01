// Bruitages synthétisés avec la Web Audio API ; aucun fichier son.

import { loadValue, saveValue } from './storage.js';

const MUTE_KEY = 'voidprotocol.muted';
const MASTER_VOLUME = 0.35;

export function createAudio() {
  let context = null;
  let master = null;
  let noiseBuffer = null;
  let muted = loadValue(MUTE_KEY) === true;
  // Son de charge en cours, ou null : le seul son continu, que l'on peut arrêter.
  let charge = null;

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

  // Charge d'un tir : deux notes qui montent et un grésillement qui s'accélère.
  function startCharge() {
    const gain = context.createGain();
    gain.gain.value = 0.0001;
    gain.connect(master);
    const voices = [
      { type: 'sawtooth', ratio: 1 },
      { type: 'triangle', ratio: 2.01 },
    ].map(({ type, ratio }) => {
      const oscillator = context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = 110 * ratio;
      oscillator.connect(gain);
      oscillator.start();
      return { oscillator, ratio };
    });
    const tremolo = context.createOscillator();
    tremolo.frequency.value = 8;
    const depth = context.createGain();
    depth.gain.value = 0;
    tremolo.connect(depth);
    depth.connect(gain.gain);
    tremolo.start();
    return { gain, voices, tremolo, depth };
  }

  // level : de 0 à 1.
  function tuneCharge({ voices, gain, tremolo, depth }, level) {
    const now = context.currentTime;
    for (const { oscillator, ratio } of voices) {
      oscillator.frequency.setTargetAtTime((110 + 520 * level) * ratio, now, 0.04);
    }
    const volume = 0.05 + 0.15 * level;
    gain.gain.setTargetAtTime(volume, now, 0.04);
    tremolo.frequency.setTargetAtTime(8 + 22 * level, now, 0.04);
    depth.gain.setTargetAtTime(volume * 0.5 * level, now, 0.04);
  }

  function stopCharge() {
    if (!charge) return;
    const { gain, voices, tremolo, depth } = charge;
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    depth.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, 0.02);
    depth.gain.setTargetAtTime(0, now, 0.02);
    for (const { oscillator } of voices) oscillator.stop(now + 0.12);
    tremolo.stop(now + 0.12);
    charge = null;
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
    // Bombardement Orbital.
    orbThrow: (v) => {
      tone({ from: 720, to: 180, duration: 0.24, type: 'triangle', volume: 0.4 * v });
      noise({ from: 2600, to: 500, duration: 0.2, volume: 0.35 * v });
    },
    superThrow: (v) => {
      tone({ from: 1500, to: 70, duration: 0.55, type: 'sawtooth', volume: 0.34 * v });
      tone({ from: 190, to: 45, duration: 0.5, type: 'square', volume: 0.3 * v });
      noise({ from: 6000, to: 300, duration: 0.45, volume: 0.6 * v });
    },
    orbImpact: (v) => {
      tone({ from: 300, to: 70, duration: 0.18, type: 'triangle', volume: 0.4 * v });
      noise({ from: 1800, to: 250, duration: 0.2, volume: 0.45 * v });
    },
    orbHit: (v) => {
      tone({ from: 420, to: 55, duration: 0.34, type: 'square', volume: 0.35 * v });
      noise({ from: 3200, to: 200, duration: 0.3, volume: 0.65 * v });
    },
    // Une orbe adverse arrive sur le joueur : deux notes aiguës, pour lever le bouclier à temps.
    orbWarning: (v) => {
      tone({ from: 1320, duration: 0.09, type: 'square', volume: 0.3 * v });
      tone({ from: 1760, duration: 0.12, type: 'square', volume: 0.3 * v, delay: 0.11 });
    },
    shield: (v) => {
      tone({ from: 240, to: 720, duration: 0.2, type: 'sine', volume: 0.4 * v });
      noise({ from: 900, to: 3200, duration: 0.18, volume: 0.2 * v });
    },
    parry: (v) => {
      tone({ from: 880, to: 330, duration: 0.2, type: 'square', volume: 0.25 * v });
      noise({ from: 4200, to: 1100, duration: 0.16, volume: 0.5 * v });
    },
    // Parade parfaite : coup de cloche métallique aux harmoniques dissonantes.
    perfectParry: (v) => {
      noise({ from: 7000, to: 2600, duration: 0.07, volume: 0.6 * v });
      [1046, 1567, 2489, 3322].forEach((frequency, index) => {
        tone({ from: frequency, to: frequency * 0.995, duration: 0.75 - index * 0.12, type: 'sine', volume: (0.38 - index * 0.06) * v });
      });
    },
    coverHit: (v) => {
      noise({ from: 3000, to: 1200, duration: 0.14, volume: 0.45 * v });
      tone({ from: 520, to: 260, duration: 0.14, type: 'square', volume: 0.18 * v });
    },
    coverBreak: (v) => {
      noise({ from: 5200, to: 180, duration: 0.5, volume: 0.7 * v });
      [660, 440, 262].forEach((frequency, index) => {
        tone({ from: frequency, to: frequency * 0.5, duration: 0.22, type: 'sawtooth', volume: 0.2 * v, delay: index * 0.06 });
      });
    },
    orbReturn: (v) => {
      tone({ from: 330, to: 990, duration: 0.16, type: 'sine', volume: 0.35 * v });
      tone({ from: 1320, duration: 0.14, type: 'triangle', volume: 0.22 * v, delay: 0.13 });
    },
    // Noyau Instable.
    bombBeep: (v) => tone({ from: 1180, duration: 0.07, type: 'square', volume: 0.3 * v }),
    bombStart: (v) => {
      tone({ from: 90, to: 400, duration: 0.5, type: 'sawtooth', volume: 0.4 * v });
      tone({ from: 1500, to: 600, duration: 0.3, type: 'square', volume: 0.2 * v, delay: 0.1 });
      noise({ from: 400, to: 3000, duration: 0.4, volume: 0.35 * v });
    },
    bombPass: (v) => {
      tone({ from: 300, to: 1400, duration: 0.14, type: 'sawtooth', volume: 0.38 * v });
      tone({ from: 1400, to: 500, duration: 0.18, type: 'square', volume: 0.22 * v, delay: 0.12 });
      noise({ from: 5000, to: 800, duration: 0.2, volume: 0.45 * v });
    },
    dash: (v) => {
      noise({ from: 6500, to: 900, duration: 0.2, volume: 0.65 * v });
      tone({ from: 200, to: 1800, duration: 0.15, type: 'sawtooth', volume: 0.3 * v });
      tone({ from: 1800, to: 120, duration: 0.18, type: 'square', volume: 0.18 * v, delay: 0.1 });
    },
    leap: (v) => {
      tone({ from: 260, to: 900, duration: 0.2, type: 'triangle', volume: 0.35 * v });
      noise({ from: 1800, to: 4200, duration: 0.14, volume: 0.25 * v });
    },
    pad: (v) => {
      tone({ from: 120, to: 760, duration: 0.3, type: 'sine', volume: 0.45 * v });
      tone({ from: 760, to: 1520, duration: 0.2, type: 'triangle', volume: 0.25 * v, delay: 0.1 });
      noise({ from: 800, to: 3600, duration: 0.25, volume: 0.3 * v });
    },
    explosion: (v) => {
      noise({ from: 1600, to: 50, duration: 1.3, volume: 1 * v });
      tone({ from: 160, to: 28, duration: 1.1, type: 'sawtooth', volume: 0.6 * v });
      tone({ from: 90, to: 22, duration: 1.4, type: 'sine', volume: 0.7 * v });
      noise({ from: 6000, to: 400, duration: 0.3, volume: 0.6 * v });
    },
    // Balayage Laser.
    slide: (v) => {
      noise({ from: 2400, to: 500, duration: 0.4, volume: 0.45 * v });
      tone({ from: 420, to: 150, duration: 0.35, type: 'triangle', volume: 0.2 * v });
    },
    laserHit: (v) => {
      noise({ from: 7000, to: 1200, duration: 0.3, volume: 0.7 * v });
      tone({ from: 1600, to: 90, duration: 0.3, type: 'sawtooth', volume: 0.4 * v });
      tone({ from: 120, to: 60, duration: 0.25, type: 'square', volume: 0.3 * v });
    },
    laserPhase: (v) => {
      [220, 330, 495].forEach((frequency, index) => {
        tone({ from: frequency, to: frequency * 1.5, duration: 0.3, type: 'sawtooth', volume: 0.3 * v, delay: index * 0.09 });
      });
      noise({ from: 300, to: 2400, duration: 0.5, volume: 0.25 * v });
    },
    laserAlarm: (v) => {
      tone({ from: 880, to: 660, duration: 0.14, type: 'square', volume: 0.3 * v });
      tone({ from: 660, to: 880, duration: 0.14, type: 'square', volume: 0.3 * v, delay: 0.14 });
    },
    tilesWarn: (v) => tone({ from: 740, duration: 0.07, type: 'triangle', volume: 0.3 * v }),
    tilesZap: (v) => {
      noise({ from: 8000, to: 600, duration: 0.35, volume: 0.8 * v });
      tone({ from: 2400, to: 80, duration: 0.3, type: 'sawtooth', volume: 0.4 * v });
      tone({ from: 90, duration: 0.3, type: 'square', volume: 0.3 * v });
    },
    // Zone de Quarantaine.
    wave: (v) => {
      tone({ from: 150, to: 60, duration: 0.4, type: 'sine', volume: 0.6 * v });
      tone({ from: 600, to: 200, duration: 0.3, type: 'triangle', volume: 0.3 * v });
      noise({ from: 2200, to: 300, duration: 0.3, volume: 0.45 * v });
    },
    radiationTick: (v) => {
      noise({ from: 5000, to: 2500, duration: 0.04, volume: 0.5 * v });
      tone({ from: 1400, duration: 0.03, type: 'square', volume: 0.15 * v });
    },
    domeLeave: (v) => {
      tone({ from: 520, to: 180, duration: 0.3, type: 'sawtooth', volume: 0.3 * v });
      noise({ from: 2000, to: 500, duration: 0.25, volume: 0.25 * v });
    },
    domeShrink: (v) => {
      tone({ from: 400, to: 90, duration: 1.1, type: 'sawtooth', volume: 0.35 * v });
      noise({ from: 1400, to: 120, duration: 1, volume: 0.35 * v });
    },
    // Gravité Zéro
    gravityWarn: (v) => {
      tone({ from: 440, duration: 0.14, type: 'square', volume: 0.28 * v });
      tone({ from: 440, duration: 0.14, type: 'square', volume: 0.28 * v, delay: 0.22 });
    },
    gravityShift: (v) => {
      tone({ from: 90, to: 320, duration: 0.7, type: 'sawtooth', volume: 0.32 * v });
      noise({ from: 300, to: 2400, duration: 0.7, volume: 0.3 * v });
    },
    impulseCannon: (v) => {
      tone({ from: 220, to: 50, duration: 0.3, type: 'sawtooth', volume: 0.5 * v });
      noise({ from: 2600, to: 300, duration: 0.25, volume: 0.45 * v });
    },
    // Pluie de Météores
    meteorBeep: (v) => {
      tone({ from: 1500, duration: 0.07, type: 'square', volume: 0.22 * v });
    },
    meteorAlert: (v) => {
      tone({ from: 700, to: 1100, duration: 0.2, type: 'sawtooth', volume: 0.3 * v });
      tone({ from: 700, to: 1100, duration: 0.2, type: 'sawtooth', volume: 0.3 * v, delay: 0.24 });
    },
    meteorWhistle: (v) => {
      tone({ from: 2600, to: 380, duration: 1.4, type: 'sine', volume: 0.3 * v });
      noise({ from: 3000, to: 500, duration: 1.4, volume: 0.12 * v });
    },
    meteorImpact: (v) => {
      tone({ from: 130, to: 36, duration: 0.9, type: 'sine', volume: 0.7 * v });
      noise({ from: 1800, to: 80, duration: 0.9, volume: 0.65 * v });
    },
    bubble: (v) => {
      tone({ from: 500, to: 1300, duration: 0.18, type: 'sine', volume: 0.4 * v });
      tone({ from: 1300, to: 800, duration: 0.25, type: 'triangle', volume: 0.3 * v, delay: 0.1 });
    },
    // Protocole Fantôme
    ghostStep: (v) => {
      noise({ from: 900, to: 300, duration: 0.09, volume: 0.35 * v });
      tone({ from: 160, to: 90, duration: 0.08, type: 'triangle', volume: 0.25 * v });
    },
    sonarPing: (v) => {
      tone({ from: 1500, to: 1480, duration: 0.9, type: 'sine', volume: 0.4 * v });
      tone({ from: 750, duration: 0.6, type: 'sine', volume: 0.2 * v, delay: 0.05 });
    },
    sonarReveal: (v) => {
      tone({ from: 900, to: 400, duration: 0.35, type: 'square', volume: 0.3 * v });
      tone({ from: 400, to: 900, duration: 0.2, type: 'square', volume: 0.25 * v, delay: 0.35 });
    },
    ghostArmed: (v) => {
      tone({ from: 300, to: 900, duration: 0.25, type: 'sawtooth', volume: 0.3 * v });
    },
    ghostDash: (v) => {
      tone({ from: 1100, to: 140, duration: 0.4, type: 'sawtooth', volume: 0.45 * v });
      noise({ from: 4000, to: 400, duration: 0.4, volume: 0.45 * v });
    },
    plasmaHit: (v) => {
      noise({ from: 3600, to: 200, duration: 0.5, volume: 0.6 * v });
      tone({ from: 260, to: 50, duration: 0.5, type: 'square', volume: 0.45 * v });
    },
    redFlash: (v) => {
      tone({ from: 880, to: 220, duration: 0.8, type: 'sawtooth', volume: 0.4 * v });
      tone({ from: 880, to: 220, duration: 0.8, type: 'square', volume: 0.2 * v, delay: 0.02 });
    },
    // L'Œil de la Sentinelle
    sentinelAlarm: (v) => {
      tone({ from: 1800, to: 1200, duration: 0.18, type: 'square', volume: 0.3 * v });
    },
    sentinelLaser: (v) => {
      tone({ from: 2400, to: 160, duration: 0.3, type: 'sawtooth', volume: 0.5 * v });
      noise({ from: 5000, to: 800, duration: 0.2, volume: 0.35 * v });
    },
    sentinelGreen: (v) => {
      tone({ from: 660, duration: 0.15, type: 'sine', volume: 0.35 * v });
      tone({ from: 990, duration: 0.25, type: 'sine', volume: 0.3 * v, delay: 0.12 });
    },
    jamWave: (v) => {
      tone({ from: 200, to: 1400, duration: 0.4, type: 'sawtooth', volume: 0.35 * v });
      noise({ from: 800, to: 5000, duration: 0.4, volume: 0.3 * v });
    },
    microShield: (v) => {
      tone({ from: 1000, to: 1700, duration: 0.2, type: 'triangle', volume: 0.4 * v });
    },
    rouletteTick: (v) => {
      tone({ from: 900, to: 600, duration: 0.05, type: 'square', volume: 0.16 * v });
    },
    rouletteLand: (v) => {
      [392, 523, 659, 784].forEach((frequency, index) => {
        tone({ from: frequency, duration: 0.3, type: 'triangle', volume: 0.45 * v, delay: index * 0.08 });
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
    // Son de charge continu : level de 0 (arrêt) à 1.
    setCharge(level) {
      if (muted || level <= 0) {
        stopCharge();
        return;
      }
      ensureContext();
      charge ??= startCharge();
      tuneCharge(charge, Math.min(level, 1));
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
