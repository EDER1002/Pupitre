// Explosión de confeti 3D al terminar una tarea (Three.js, ~1,8 s).
import * as THREE from '../vendor/three.module.js';

const PALETTES = {
  clasico: [0xf6dc4a, 0xf7a3c6, 0xa3e399, 0x96cdf6, 0xf8b672, 0xc7aef4],
  cromo: [0x8af6ff, 0xb9a2ff, 0xff9ad5, 0xfff4a3, 0xe8ecf0, 0x9aa2ad],
  codigo: [0x00ff41, 0x6bff8f, 0xb8ffcb, 0x1c8a3e],
  ejecutivo: [0x7e0b0f, 0xa3141a, 0x0f0f0f, 0xf3efe5, 0xc9bfa9],
};

let ctx = null;

function setup() {
  const canvas = document.getElementById('fxConfetti');
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -1000, 1000);
  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const dir = new THREE.DirectionalLight(0xffffff, 2);
  dir.position.set(0.3, 1, 1);
  scene.add(dir);
  const N = 220;
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.4, metalness: 0.25 });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const parts = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: new THREE.Vector3(), life: 0 }));
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.left = 0;
    camera.right = w;
    camera.top = 0;
    camera.bottom = -h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();
  return { canvas, renderer, scene, camera, mesh, parts, N, raf: 0, active: 0 };
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const color = new THREE.Color();

export function burst(x, y, skin = 'clasico') {
  try {
    if (!ctx) ctx = setup();
  } catch {
    return; // sin WebGL: no pasa nada
  }
  const c = ctx;
  const pal = PALETTES[skin] || PALETTES.clasico;
  for (let i = 0; i < c.N; i++) {
    const pt = c.parts[i];
    const a = Math.random() * Math.PI * 2;
    const sp = 380 + Math.random() * 720;
    pt.p.set(x + (Math.random() - 0.5) * 30, -y + (Math.random() - 0.5) * 16, 0);
    pt.v.set(Math.cos(a) * sp * 0.75, Math.abs(Math.sin(a)) * sp * 0.9 + 240, (Math.random() - 0.5) * 400);
    pt.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    pt.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
    const big = Math.random() < 0.25;
    pt.s.set(big ? 12 : 7 + Math.random() * 5, big ? 7 : 11 + Math.random() * 6, 1);
    pt.life = 1.4 + Math.random() * 0.6;
    c.mesh.setColorAt(i, color.setHex(pal[i % pal.length]));
  }
  c.mesh.instanceColor.needsUpdate = true;
  c.canvas.hidden = false;
  c.active = 2.1;
  let last = performance.now();
  cancelAnimationFrame(c.raf);
  const tick = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    c.active -= dt;
    for (let i = 0; i < c.N; i++) {
      const pt = c.parts[i];
      pt.life -= dt;
      pt.v.y -= 1500 * dt; // gravedad
      pt.v.multiplyScalar(1 - 1.6 * dt); // aire
      pt.p.addScaledVector(pt.v, dt);
      pt.r.x += pt.w.x * dt;
      pt.r.y += pt.w.y * dt;
      pt.r.z += pt.w.z * dt;
      const fade = Math.max(0, Math.min(1, pt.life / 0.4));
      q.setFromEuler(pt.r);
      m4.compose(pt.p, q, pt.s.clone().multiplyScalar(fade));
      c.mesh.setMatrixAt(i, m4);
    }
    c.mesh.instanceMatrix.needsUpdate = true;
    c.renderer.render(c.scene, c.camera);
    if (c.active > 0) c.raf = requestAnimationFrame(tick);
    else {
      c.renderer.clear();
      c.canvas.hidden = true;
    }
  };
  if (window.__fxManual) {
    // Modo de grabación: avanza cuadro por cuadro desde fuera.
    let fake = performance.now();
    last = fake;
    window.__confettiStep = (dt) => { fake += dt * 1000; tick(fake); cancelAnimationFrame(c.raf); return c.active > 0; };
    return;
  }
  c.raf = requestAnimationFrame(tick);
}
