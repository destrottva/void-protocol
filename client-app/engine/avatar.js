// Avatar d'astronaute : combinaison à la couleur du joueur, visière lumineuse et pseudo
// flottant. Le modèle regarde vers +z.

import { disposeObject } from './dispose.js';
import * as THREE from './three.js';

// Hauteur du modèle debout, et part de cette hauteur perdue en s'accroupissant.
const MODEL_HEIGHT = 1.94;
const CROUCH_SQUASH = 0.43;
const CROUCH_RATE = 16;
const LABEL_WIDTH = 3.4;
const LABEL_HEIGHT = LABEL_WIDTH * (112 / 512);

function createNameSprite(name, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const context = canvas.getContext('2d');
  context.font = '600 56px Bahnschrift, "Segoe UI", sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  const width = Math.min(context.measureText(name).width + 56, 504);
  context.fillStyle = 'rgba(4, 8, 18, 0.78)';
  context.beginPath();
  context.roundRect(256 - width / 2, 14, width, 84, 14);
  context.fill();
  context.strokeStyle = color;
  context.lineWidth = 5;
  context.stroke();
  context.fillStyle = '#ffffff';
  context.fillText(name, 256, 58, 460);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false, toneMapped: false }),
  );
  sprite.scale.set(LABEL_WIDTH, LABEL_HEIGHT, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export function createAvatar({ color, name, isSelf }) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  root.add(model);

  const suit = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.42,
    metalness: 0.35,
    emissive: color,
    emissiveIntensity: 0.14,
  });
  const dark = new THREE.MeshStandardMaterial({ color: '#232938', roughness: 0.5, metalness: 0.7 });
  const visor = new THREE.MeshStandardMaterial({
    color: '#0b1d2a',
    emissive: '#9ff6ff',
    emissiveIntensity: 1.5,
    roughness: 0.1,
    metalness: 0.6,
  });

  const addPart = (geometry, material, x, y, z, parent = model) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };

  addPart(new THREE.CapsuleGeometry(0.42, 0.42, 6, 18), suit, 0, 0.88, 0);
  addPart(new THREE.SphereGeometry(0.39, 24, 18), suit, 0, 1.55, 0);
  addPart(
    new THREE.SphereGeometry(0.405, 24, 12, Math.PI / 2 - 0.95, 1.9, Math.PI / 2 - 0.42, 0.74),
    visor,
    0,
    1.55,
    0,
  );
  addPart(new THREE.TorusGeometry(0.32, 0.07, 10, 28), dark, 0, 1.26, 0).rotation.x = Math.PI / 2;
  addPart(new THREE.BoxGeometry(0.56, 0.66, 0.28), dark, 0, 0.98, -0.45);
  addPart(new THREE.BoxGeometry(0.3, 0.2, 0.1), dark, 0, 0.98, 0.4);
  addPart(new THREE.BoxGeometry(0.14, 0.05, 0.03), visor, 0, 0.99, 0.46);
  for (const side of [-1, 1]) {
    addPart(new THREE.CylinderGeometry(0.07, 0.1, 0.16, 10), visor, side * 0.16, 0.6, -0.5);
  }

  const limb = (x, y, length, thickness) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    model.add(pivot);
    addPart(new THREE.CapsuleGeometry(thickness, length, 4, 10), suit, 0, -length / 2, 0, pivot);
    addPart(new THREE.SphereGeometry(thickness * 1.15, 10, 8), dark, 0, -length - 0.04, 0, pivot);
    return pivot;
  };
  const legs = [limb(-0.2, 0.46, 0.26, 0.14), limb(0.2, 0.46, 0.26, 0.14)];
  const arms = [limb(-0.55, 1.12, 0.34, 0.11), limb(0.55, 1.12, 0.34, 0.11)];

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.66, isSelf ? 0.9 : 0.76, 40),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: isSelf ? 0.95 : 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  root.add(ring);

  const label = createNameSprite(name, color);
  label.position.y = 2.5;
  root.add(label);
  let labelScale = 1;
  let ringEnabled = true;
  // 0 : debout ; 1 : accroupi.
  let crouch = 0;

  let marker = null;
  if (isSelf) {
    marker = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.36, 4),
      new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    );
    marker.rotation.x = Math.PI;
    root.add(marker);
  }

  let walkPhase = 0;
  // Degré de couchage (0 debout, 1 allongé), lissé pour que la chute et le relevé se voient.
  let lying = 0;

  return {
    root,
    setTransform(x, y, z, facing) {
      root.position.set(x, y, z);
      model.rotation.y = facing;
    },
    // Pseudo flottant. occluded : le décor le cache ; scale : taille relative.
    setNameplate({ visible, occluded, scale }) {
      label.visible = visible;
      label.material.depthTest = occluded;
      labelScale = scale;
      label.scale.set(LABEL_WIDTH * scale, LABEL_HEIGHT * scale, 1);
    },
    setGroundRing(visible) {
      ringEnabled = visible;
      if (!visible) ring.visible = false;
    },
    // overGround : l'anneau reste au sol sous un avatar en saut, et disparaît dans le vide.
    // crouched : accroupi ; stunned : étourdi, allongé sur le dos.
    animate(delta, speed, grounded, overGround, time, { crouched = false, stunned = false } = {}) {
      crouch += (Number(crouched) - crouch) * (1 - Math.exp(-delta * CROUCH_RATE));
      lying += ((stunned ? 1 : 0) - lying) * (1 - Math.exp(-16 * delta));
      walkPhase += delta * (4 + speed * 1.5);
      const stride = grounded ? Math.min(speed / 8, 1) : 0;
      const swing = Math.sin(walkPhase) * stride * 0.85;
      legs[0].rotation.x = swing;
      legs[1].rotation.x = -swing;
      arms[0].rotation.x = grounded ? THREE.MathUtils.lerp(-swing, -0.9, crouch) : -2.2;
      arms[1].rotation.x = grounded ? THREE.MathUtils.lerp(swing, -0.9, crouch) : -2.2;
      model.position.y = grounded ? Math.abs(Math.sin(walkPhase)) * stride * 0.1 : 0;
      model.rotation.x = 0;
      // La silhouette accroupie suit la hauteur de la zone touchable.
      const squash = 1 - CROUCH_SQUASH * crouch;
      model.scale.set(1 + 0.06 * crouch, squash, 1 + 0.06 * crouch);
      label.position.y = MODEL_HEIGHT * squash + 0.19 + 0.37 * labelScale;
      if (lying > 0.01) {
        // Allongé sur le dos, la tête vers l'arrière ; membres écartés.
        model.rotation.x = -Math.PI / 2 * lying;
        model.position.y += 0.44 * lying;
        for (const [index, pivot] of arms.entries()) {
          pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, -2.6, lying);
          pivot.rotation.z = (index === 0 ? 0.5 : -0.5) * lying;
        }
        for (const [index, pivot] of legs.entries()) {
          pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, 0, lying);
          pivot.rotation.z = (index === 0 ? 0.25 : -0.25) * lying;
        }
      } else {
        for (const pivot of [...arms, ...legs]) pivot.rotation.z = 0;
      }
      ring.visible = ringEnabled && overGround;
      ring.position.y = 0.04 - root.position.y;
      if (marker) marker.position.y = 3.2 + Math.sin(time * 4) * 0.1;
    },
    dispose() {
      disposeObject(root);
    },
  };
}
