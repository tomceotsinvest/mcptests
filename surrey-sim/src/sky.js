// Sky dome with painted clouds, sun + hemisphere light, camera-following sun shadow, sky-derived environment map.
import * as THREE from 'three';
import { makeCanvas, rnd, rr } from './textures.js';

export const SUN_DIR = new THREE.Vector3(-0.38, 0.62, 0.69).normalize(); // late-morning sun from the south-south-east
export function skyTexture() {
  const W = 2048, H = 1024, c = makeCanvas(W, H), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, H / 2);
  gr.addColorStop(0, '#3f72b8'); gr.addColorStop(0.55, '#7fa6d6'); gr.addColorStop(0.92, '#c9d8e6'); gr.addColorStop(1, '#dfe5e8');
  g.fillStyle = gr; g.fillRect(0, 0, W, H / 2);
  g.fillStyle = '#9aa38c'; g.fillRect(0, H / 2, W, H / 2);
  // cumulus: clusters of soft blobs, flatter and smaller towards the horizon
  for (let k = 0; k < 70; k++) {
    const cy = rr(0.12, 0.47) * H, hz = cy / (H / 2), cx = rnd() * W, sz = rr(30, 90) * (0.35 + 0.65 * (1 - hz * 0.7));
    for (let i = 0; i < 26; i++) {
      const x = cx + rr(-2.4, 2.4) * sz, y = cy + rr(-0.5, 0.25) * sz * (1 - hz * 0.6), r = rr(0.35, 0.95) * sz;
      const b = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
      b.addColorStop(0, 'rgba(255,255,255,0.75)'); b.addColorStop(0.6, 'rgba(236,240,246,0.45)'); b.addColorStop(1, 'rgba(210,218,230,0)');
      g.fillStyle = b; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; return t;
}
export function buildSky(scene, renderer) {
  const skyTex = skyTexture();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3800, 48, 24), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
  dome.material.map.wrapS = THREE.RepeatWrapping; dome.renderOrder = -10; scene.add(dome);
  // environment from the sky (+ a green ground) for reflections on the train
  const envScene = new THREE.Scene(); envScene.background = skyTex;
  const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromScene(envScene, 0.02).texture; scene.environment = env; scene.environmentIntensity = 0.55;
  const hemi = new THREE.HemisphereLight(0xbcd4f0, 0x4f5a34, 0.95); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  const S = 75; Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 20, far: 250 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  return {
    dome, sun, hemi,
    update(cam, focus) { // keep the shadow box centred ahead of the camera, snapped to texels to avoid shimmer
      dome.position.copy(cam.position);
      const f = focus || cam.position, step = (2 * S) / 2048;
      const c = new THREE.Vector3(Math.round(f.x / step) * step, Math.round(f.y / step) * step, Math.round(f.z / step) * step);
      sun.target.position.copy(c); sun.position.copy(c).addScaledVector(SUN_DIR, 170);
    },
  };
}
