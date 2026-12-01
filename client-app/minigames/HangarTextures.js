// Textures du hangar de « Traversée sous Haute Surveillance », dessinées sur des canvas.

import * as THREE from '../engine/three.js';

const FONT = 'Bahnschrift, "Segoe UI", sans-serif';

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// Texture répétée dans les deux sens.
function tiled(texture, repeatX = 1, repeatY = 1) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  return texture;
}

// Rayures d'usure claires et sombres.
function scratches(context, width, height, count) {
  for (let i = 0; i < count; i += 1) {
    context.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'}, 0.06)`;
    context.fillRect(Math.random() * width, Math.random() * height, 4 + Math.random() * 36, 2);
  }
}

// Plaques métalliques répétées. line : couleur des joints.
export function panelTexture(base, line, repeatX, repeatY) {
  const texture = canvasTexture(256, 256, (context, size) => {
    context.fillStyle = base;
    context.fillRect(0, 0, size, size);
    scratches(context, size, size, 260);
    context.strokeStyle = line;
    context.lineWidth = 6;
    context.strokeRect(0, 0, size, size);
    context.fillStyle = 'rgba(190, 205, 230, 0.5)';
    for (const x of [16, size - 16]) {
      for (const y of [16, size - 16]) context.fillRect(x - 3, y - 3, 6, 6);
    }
  });
  return tiled(texture, repeatX, repeatY);
}

export function crateTexture() {
  return canvasTexture(256, 256, (context, size) => {
    context.fillStyle = '#4b4437';
    context.fillRect(0, 0, size, size);
    context.strokeStyle = '#221e18';
    context.lineWidth = 18;
    context.strokeRect(9, 9, size - 18, size - 18);
    context.beginPath();
    context.moveTo(18, 18);
    context.lineTo(size - 18, size - 18);
    context.moveTo(size - 18, 18);
    context.lineTo(18, size - 18);
    context.stroke();
    context.fillStyle = '#d99a22';
    context.fillRect(56, 104, size - 112, 48);
    context.fillStyle = '#1b1710';
    context.font = `700 32px ${FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('FRET Σ-7', size / 2, 130);
  });
}

// Tôle ondulée d'un conteneur, marquée de son numéro.
export function containerTexture(base, label) {
  const texture = canvasTexture(512, 512, (context, size) => {
    context.fillStyle = base;
    context.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 64) {
      const ridge = context.createLinearGradient(x, 0, x + 64, 0);
      ridge.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
      ridge.addColorStop(0.45, 'rgba(255, 255, 255, 0.16)');
      ridge.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
      context.fillStyle = ridge;
      context.fillRect(x, 0, 64, size);
    }
    scratches(context, size, size, 320);
    context.fillStyle = '#0c0f17';
    context.fillRect(0, 0, size, 24);
    context.fillRect(0, size - 24, size, 24);
    context.fillStyle = 'rgba(8, 10, 16, 0.78)';
    context.fillRect(112, 190, size - 224, 118);
    context.fillStyle = '#e9eefc';
    context.font = `700 54px ${FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('VOID CARGO', size / 2, 226, size - 240);
    context.font = `600 40px ${FONT}`;
    context.fillText(label, size / 2, 280, size - 240);
  });
  return tiled(texture);
}

// Caillebotis d'une passerelle.
export function gratingTexture() {
  const texture = canvasTexture(256, 256, (context, size) => {
    context.fillStyle = '#4a5470';
    context.fillRect(0, 0, size, size);
    context.fillStyle = '#10141f';
    for (let x = 12; x < size; x += 40) {
      for (let y = 12; y < size; y += 40) context.fillRect(x, y, 24, 24);
    }
    scratches(context, size, size, 120);
  });
  return tiled(texture);
}

export function stripeTexture(first, second, repeatX) {
  const texture = canvasTexture(128, 128, (context, size) => {
    context.fillStyle = first;
    context.fillRect(0, 0, size, size);
    context.fillStyle = second;
    for (let x = -size; x < size * 2; x += 64) {
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x + 32, 0);
      context.lineTo(x + 32 - size, size);
      context.lineTo(x - size, size);
      context.fill();
    }
  });
  return tiled(texture, repeatX, 1);
}

// Panneau lumineux, quatre fois plus large que haut.
export function signTexture(text, color) {
  return canvasTexture(1024, 256, (context, width, height) => {
    context.fillStyle = '#05101a';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = color;
    context.lineWidth = 14;
    context.strokeRect(10, 10, width - 20, height - 20);
    context.fillStyle = color;
    context.font = `700 128px ${FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, width / 2, height / 2 + 6, width - 80);
  });
}

// Inscription peinte au sol, sur fond transparent, quatre fois plus large que haute.
export function decalTexture(text, color) {
  return canvasTexture(1024, 256, (context, width, height) => {
    context.fillStyle = color;
    context.font = `700 150px ${FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, width / 2, height / 2 + 6, width - 40);
  });
}
