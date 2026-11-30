// Moteur de rendu : scène, lumières, ombres, caméra et boucle d'affichage.

import { createBackground } from './background.js';
import * as THREE from './three.js';

const DEFAULT_FOV = 45;
const GAME_POSITION = new THREE.Vector3(0, 21, 20);
const GAME_TARGET = new THREE.Vector3(0, -0.5, 1);
const FOLLOW_OFFSET = Object.freeze([0, 9, 10]);
const SUN_POSITION = new THREE.Vector3(9, 22, 7);
// Demi-largeur de la zone ombrée par défaut, en unités.
const SHADOW_EXTENT = 18;
const REFERENCE_ASPECT = 16 / 9;

export function createStage(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#03040b');
  const camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.1, 600);

  const sun = new THREE.DirectionalLight('#fff0dd', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 4;

  // Adapte le soleil et sa carte d'ombres à la taille du décor.
  function setShadowExtent(extent) {
    const scale = extent / SHADOW_EXTENT;
    sun.position.copy(SUN_POSITION).multiplyScalar(scale);
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.camera.far = 60 * scale;
    sun.shadow.camera.updateProjectionMatrix();
  }
  setShadowExtent(SHADOW_EXTENT);

  const rim = new THREE.DirectionalLight('#b23cff', 1.1);
  rim.position.set(-14, 6, -16);

  scene.add(new THREE.HemisphereLight('#8fb4ff', '#241218', 1.1), sun, rim);

  const background = createBackground(scene);
  const world = new THREE.Group();
  scene.add(world);

  let mode = 'menu';
  let followedId = null;
  let locateTarget = () => null;
  // Cadrages propres au décor chargé (null : cadrages par défaut).
  let viewpoints = null;
  // Pilote de la caméra en vue subjective : (camera, delta) => void.
  let viewDriver = null;
  let elapsed = 0;
  const desiredPosition = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const followOffset = new THREE.Vector3();

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // Rétablit la focale par défaut et reprend le regard là où la vue subjective l'a laissé.
  function leaveFirstPerson() {
    camera.fov = DEFAULT_FOV;
    camera.updateProjectionMatrix();
    camera.getWorldDirection(lookTarget).multiplyScalar(10).add(camera.position);
  }

  function updateCamera(delta) {
    if (mode === 'firstPerson' && viewDriver) {
      viewDriver(camera, delta);
      return;
    }
    if (camera.fov !== DEFAULT_FOV) leaveFirstPerson();

    // Sur un écran étroit, la caméra recule pour garder tout le décor visible.
    const fit = Math.max(1, REFERENCE_ASPECT / camera.aspect);
    const followed = mode === 'spectator' && followedId ? locateTarget(followedId) : null;

    if (followed) {
      desiredTarget.copy(followed);
      followOffset.fromArray(viewpoints?.follow ?? FOLLOW_OFFSET);
      desiredPosition.copy(followed).add(followOffset);
    } else if (mode === 'game') {
      desiredTarget.copy(GAME_TARGET);
      desiredPosition.copy(GAME_POSITION).multiplyScalar(fit);
    } else if (viewpoints) {
      const { position, target, sway } = viewpoints.overview;
      desiredTarget.fromArray(target);
      desiredPosition.fromArray(position);
      desiredPosition.x += Math.sin(elapsed * 0.14) * sway;
      desiredPosition.sub(desiredTarget).multiplyScalar(fit).add(desiredTarget);
    } else {
      const spectator = mode === 'spectator';
      const angle = elapsed * (spectator ? 0.16 : 0.05);
      const radius = (spectator ? 24 : 32) * fit;
      desiredTarget.set(0, -1, 0);
      desiredPosition.set(
        Math.sin(angle) * radius,
        (spectator ? 19 : 11) * fit,
        Math.cos(angle) * radius,
      );
    }

    const blend = 1 - Math.exp(-delta * 3.5);
    camera.position.lerp(desiredPosition, blend);
    lookTarget.lerp(desiredTarget, blend);
    camera.lookAt(lookTarget);
  }

  camera.position.set(0, 11, 32);

  return {
    world,
    canvas: renderer.domElement,
    // 'menu' : orbite lente ; 'game' : vue plongeante fixe ; 'spectator' : vue
    // d'ensemble, ou suivi du joueur targetId ; 'firstPerson' : caméra pilotée par le
    // mini-jeu.
    setCameraMode(nextMode, targetId = null) {
      mode = nextMode;
      followedId = targetId;
    },
    setTargetLocator(locator) {
      locateTarget = locator;
    },
    // next : { shadowExtent, follow: [x, y, z], overview: { position, target, sway } },
    // ou null pour revenir aux cadrages par défaut.
    setViewpoints(next) {
      viewpoints = next;
      setShadowExtent(next?.shadowExtent ?? SHADOW_EXTENT);
    },
    setViewDriver(driver) {
      viewDriver = driver;
    },
    start(onFrame) {
      const timer = new THREE.Timer();
      renderer.setAnimationLoop((timestamp) => {
        timer.update(timestamp);
        const delta = Math.min(timer.getDelta(), 0.1);
        elapsed += delta;
        background.update(delta);
        onFrame(delta, timestamp);
        updateCamera(delta);
        renderer.render(scene, camera);
      });
    },
  };
}
