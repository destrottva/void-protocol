// Effets éphémères : désintégration à l'élimination, onde de poussée, éclairs, étincelles
// et trait de tir.

import { disposeObject } from './dispose.js';
import * as THREE from './three.js';

const UP = new THREE.Vector3(0, 1, 0);

export function createEffects(parent) {
  const active = new Set();

  function add(object, duration, animate) {
    parent.add(object);
    active.add({ object, duration, age: 0, animate });
  }

  return {
    // Désintégration à l'élimination par défaut ; plus petite pour un impact.
    burst(position, color, { count = 70, size = 0.32, speed = 8, duration = 1.1 } = {}) {
      const positions = new Float32Array(count * 3);
      const velocities = Array.from({ length: count }, () =>
        new THREE.Vector3()
          .randomDirection()
          .multiplyScalar(THREE.MathUtils.randFloat(speed / 4, speed)),
      );
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.PointsMaterial({
        color,
        size,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const points = new THREE.Points(geometry, material);
      points.position.copy(position);
      points.frustumCulled = false;

      add(points, duration, (progress, age) => {
        velocities.forEach((velocity, index) => {
          positions[index * 3] = velocity.x * age;
          positions[index * 3 + 1] = velocity.y * age + age * 2;
          positions[index * 3 + 2] = velocity.z * age;
        });
        geometry.attributes.position.needsUpdate = true;
        material.opacity = 1 - progress;
      });
    },

    // Trait lumineux entre deux points, qui s'affine en s'éteignant.
    tracer(from, to, color, radius = 0.07) {
      const direction = to.clone().sub(from);
      const length = direction.length();
      if (length < 0.01) return;
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, length, 8, 1, true),
        material,
      );
      beam.position.copy(from).addScaledVector(direction, 0.5);
      beam.quaternion.setFromUnitVectors(UP, direction.divideScalar(length));

      add(beam, 0.32, (progress) => {
        beam.scale.set(1 - progress * 0.85, 1, 1 - progress * 0.85);
        material.opacity = 1 - progress;
      });
    },

    pushWave(position, facing, color) {
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      // Arc de 140° orienté vers l'avant, à la portée de la poussée.
      const spread = (140 * Math.PI) / 180;
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1, 32, 1, -Math.PI / 2 - spread / 2, spread),
        material,
      );
      arc.rotation.x = -Math.PI / 2;
      const holder = new THREE.Group();
      holder.position.copy(position);
      holder.position.y += 0.8;
      holder.rotation.y = facing;
      holder.add(arc);

      add(holder, 0.3, (progress) => {
        arc.scale.setScalar(0.6 + progress * 2.1);
        material.opacity = 1 - progress;
      });
    },

    // Éclairs de l'onde de choc électrique : arcs dentelés dans le cône avant.
    lightning(position, facing, color) {
      const bolts = 6;
      const segments = 7;
      const reach = 2.6;
      const spread = (130 * Math.PI) / 180;
      const positions = new Float32Array(bolts * segments * 2 * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const lines = new THREE.LineSegments(geometry, material);
      lines.frustumCulled = false;
      const holder = new THREE.Group();
      holder.position.copy(position);
      holder.position.y += 0.9;
      holder.rotation.y = facing;
      holder.add(lines);

      const angles = Array.from({ length: bolts }, (_, i) => (i / (bolts - 1) - 0.5) * spread);
      const redraw = () => {
        let cursor = 0;
        for (const angle of angles) {
          let previous = [0, 0, 0];
          for (let segment = 1; segment <= segments; segment += 1) {
            const distance = (segment / segments) * reach;
            const jitter = segment === segments ? 0 : THREE.MathUtils.randFloatSpread(0.45);
            const next = [
              Math.sin(angle) * distance + jitter,
              THREE.MathUtils.randFloatSpread(0.5),
              Math.cos(angle) * distance + jitter,
            ];
            positions.set([...previous, ...next], cursor);
            cursor += 6;
            previous = next;
          }
        }
        geometry.attributes.position.needsUpdate = true;
      };
      redraw();

      add(holder, 0.28, (progress) => {
        redraw();
        material.opacity = 1 - progress;
      });
    },

    // Gerbe d'étincelles d'un joueur étourdi.
    sparks(position, color) {
      const count = 36;
      const positions = new Float32Array(count * 3);
      const velocities = Array.from({ length: count }, () =>
        new THREE.Vector3().randomDirection().multiplyScalar(THREE.MathUtils.randFloat(1.5, 5)),
      );
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.PointsMaterial({
        color,
        size: 0.2,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const points = new THREE.Points(geometry, material);
      points.position.copy(position);
      points.position.y += 0.6;
      points.frustumCulled = false;

      add(points, 0.7, (progress, age) => {
        velocities.forEach((velocity, index) => {
          positions[index * 3] = velocity.x * age;
          positions[index * 3 + 1] = velocity.y * age - 6 * age * age;
          positions[index * 3 + 2] = velocity.z * age;
        });
        geometry.attributes.position.needsUpdate = true;
        material.opacity = 1 - progress;
      });
    },

    update(delta) {
      for (const effect of active) {
        effect.age += delta;
        if (effect.age >= effect.duration) {
          disposeObject(effect.object);
          active.delete(effect);
        } else {
          effect.animate(effect.age / effect.duration, effect.age);
        }
      }
    },

    clear() {
      for (const effect of active) disposeObject(effect.object);
      active.clear();
    },
  };
}
