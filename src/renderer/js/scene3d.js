// Escenas 3D de fondo (Three.js). Una por estilo; siguen el mouse y se
// mueven más cuando suena música. Tope de 30 cuadros por segundo y pausa
// cuando la ventana no está visible.
import * as THREE from '../vendor/three.module.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { mergeVertices } from '../vendor/BufferGeometryUtils.js';

const FPS = 30;

function disposeTree(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const k of Object.keys(m)) if (m[k]?.isTexture) m[k].dispose();
      m.dispose();
    }
  });
}

function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

// ------------------------------------------------------------- mundos

/** Cromo: gota de cromo líquido holográfico con satélites. */
function chromeWorld(stage) {
  const group = new THREE.Group();
  const ico = new THREE.IcosahedronGeometry(1.25, 22);
  ico.deleteAttribute('uv');
  ico.deleteAttribute('normal');
  const geo = mergeVertices(ico); // sin costuras: normales suaves al deformar
  ico.dispose();
  geo.computeVertexNormals();
  const base = geo.attributes.position.array.slice();
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 1,
    roughness: 0.06,
    iridescence: 1,
    iridescenceIOR: 1.8,
    iridescenceThicknessRange: [220, 900],
    envMapIntensity: 1.15,
  });
  const blob = new THREE.Mesh(geo, mat);
  group.add(blob);

  // Reflejos de colores: un "cuarto" con franjas holográficas solo para el cromo.
  const envScene = new THREE.Scene();
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const g = cv.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 512, 0);
  ['#0d1018', '#5ff2ff', '#14161e', '#b9a2ff', '#ff6fc8', '#0d1018', '#fff38a', '#7cf0ff', '#0d1018'].forEach((c, i, a) => grad.addColorStop(i / (a.length - 1), c));
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);
  const vg = g.createLinearGradient(0, 0, 0, 256);
  vg.addColorStop(0, 'rgba(255,255,255,.85)');
  vg.addColorStop(0.45, 'rgba(255,255,255,0)');
  vg.addColorStop(0.75, 'rgba(0,0,0,.35)');
  vg.addColorStop(1, 'rgba(0,0,0,.85)');
  g.fillStyle = vg;
  g.fillRect(0, 0, 512, 256);
  const envTex = new THREE.CanvasTexture(cv);
  envTex.colorSpace = THREE.SRGBColorSpace;
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.MeshBasicMaterial({ map: envTex, side: THREE.BackSide })));
  const pmrem = new THREE.PMREMGenerator(stage.renderer);
  const holoEnv = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  envTex.dispose();
  stage.scene.environment = holoEnv;

  const satMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.05, iridescence: 0.7, envMapIntensity: 1.5 });
  const sats = [0.22, 0.14, 0.1].map((r, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), satMat);
    m.userData = { radius: 1.9 + i * 0.45, speed: 0.5 - i * 0.12, phase: i * 2.1, tilt: 0.35 + i * 0.25 };
    group.add(m);
    return m;
  });
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(2.05, 0.012, 8, 160),
    new THREE.MeshBasicMaterial({ color: 0x8af6ff, transparent: true, opacity: 0.55 }),
  );
  ring.rotation.x = Math.PI / 2.4;
  group.add(ring);

  const lights = [
    new THREE.PointLight(0x5ff2ff, 60, 14),
    new THREE.PointLight(0xff4fc8, 55, 14),
    new THREE.PointLight(0x8a7dff, 30, 14),
  ];
  lights[0].position.set(3, 2, 3);
  lights[1].position.set(-3, -1.5, 2);
  lights[2].position.set(0, 3, -2);
  for (const l of lights) group.add(l);

  let baseY = -1.0;
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  let frame = 0;
  return {
    group,
    layout(hw, hh) {
      const k = Math.min(hw, hh);
      group.scale.setScalar(k * 0.4);
      baseY = -hh * 0.42;
      group.position.set(hw * 0.5, baseY, 0);
    },
    update(t, dt, s) {
      const k = 0.55 + s.energy * 0.9;
      // Deformación tipo metal líquido (suma de ondas).
      for (let i = 0; i < pos.count; i++) {
        v.set(base[i * 3], base[i * 3 + 1], base[i * 3 + 2]).normalize();
        const n = Math.sin(v.x * 3.1 + t * 1.1 * k) * Math.cos(v.y * 2.7 - t * 0.9 * k) * 0.5
          + Math.sin(v.z * 4.3 + v.x * 1.7 + t * 1.6 * k) * 0.28
          + Math.sin((v.x + v.y + v.z) * 6 + t * 2.2) * 0.06 * s.energy;
        const r = 1.25 * (1 + n * (0.16 + 0.05 * s.energy));
        pos.setXYZ(i, v.x * r, v.y * r, v.z * r);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      frame++;
      blob.rotation.y += dt * (0.18 + s.energy * 0.25);
      blob.rotation.x = s.py * 0.35;
      group.rotation.y = s.px * 0.35;
      group.position.y = baseY + Math.sin(t * 0.7) * 0.12;
      for (const m of sats) {
        const d = m.userData;
        const a = t * d.speed * (1 + s.energy * 0.6) + d.phase;
        m.position.set(Math.cos(a) * d.radius, Math.sin(a * 1.3) * d.tilt, Math.sin(a) * d.radius);
      }
      ring.rotation.z = t * 0.15;
      ring.material.opacity = 0.35 + s.energy * 0.35;
    },
    leave() {
      stage.scene.environment = stage.env;
      holoEnv.dispose();
    },
  };
}

/** Código: túnel de caracteres que viene hacia ti. */
function codeWorld(stage) {
  const group = new THREE.Group();
  // Atlas de 8×8 caracteres dibujado en un canvas.
  const glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789ABCDEF';
  const cell = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = cell * 8;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, cv.width, cv.height);
  g.font = `${cell * 0.78}px "JetBrains Mono", monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  for (let i = 0; i < 64; i++) g.fillText(glyphs[i % glyphs.length], (i % 8) * cell + cell / 2, Math.floor(i / 8) * cell + cell / 2);
  const tex = new THREE.CanvasTexture(cv);

  const N = 2600;
  const positions = new Float32Array(N * 3);
  const glyph = new Float32Array(N);
  const seeds = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 1.6 + Math.random() * 4.2;
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 1] = Math.sin(a) * r;
    positions[i * 3 + 2] = -Math.random() * 40;
    glyph[i] = Math.floor(Math.random() * 64);
    seeds[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('glyph', new THREE.BufferAttribute(glyph, 1));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { atlas: { value: tex }, time: { value: 0 }, dpr: { value: stage.renderer.getPixelRatio() } },
    vertexShader: `
      attribute float glyph; attribute float seed;
      uniform float time; uniform float dpr;
      varying float vGlyph; varying float vFade; varying float vHead;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float depth = -mv.z;
        gl_PointSize = min(dpr * 210.0 / max(depth, 0.5), dpr * 42.0);
        vFade = (1.0 - smoothstep(6.0, 40.0, depth)) * smoothstep(1.0, 3.5, depth);
        vGlyph = floor(mod(glyph + floor(time * (2.0 + seed * 6.0)), 64.0));
        vHead = step(0.94, fract(seed * 7.0 + time * 0.25));
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      varying float vGlyph; varying float vFade; varying float vHead;
      void main() {
        vec2 cell = vec2(mod(vGlyph, 8.0), floor(vGlyph / 8.0));
        vec2 uv = (cell + vec2(gl_PointCoord.x, gl_PointCoord.y)) / 8.0;
        uv.y = 1.0 - uv.y;
        float a = texture2D(atlas, uv).r;
        vec3 col = mix(vec3(0.0, 1.0, 0.25), vec3(0.85, 1.0, 0.9), vHead);
        gl_FragColor = vec4(col * a, a * vFade);
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  group.add(pts);
  const pos = geo.attributes.position;
  return {
    group,
    update(t, dt, s) {
      mat.uniforms.time.value = t;
      const speed = (3.2 + s.energy * 5) * dt;
      for (let i = 0; i < N; i++) {
        let z = pos.array[i * 3 + 2] + speed * (0.6 + seeds[i] * 0.8);
        if (z > 1.5) z -= 41;
        pos.array[i * 3 + 2] = z;
      }
      pos.needsUpdate = true;
      group.rotation.z = t * 0.04;
      stage.camera.position.x = s.px * 0.9;
      stage.camera.position.y = -s.py * 0.6;
      stage.camera.lookAt(0, 0, -20);
    },
    leave() {
      stage.camera.position.set(0, 0, 6);
      stage.camera.lookAt(0, 0, 0);
    },
  };
}

/** Ejecutivo: gota carmesí brillante que cae sobre una superficie. */
function dropWorld() {
  const group = new THREE.Group();
  // Lágrima: x = sen(t)·sen(t/2), y = cos(t). Punta fina arriba, base redonda.
  const pts = [];
  for (let i = 0; i <= 64; i++) {
    const t = Math.PI - (i / 64) * Math.PI;
    pts.push(new THREE.Vector2(Math.max(0.0001, 0.78 * Math.sin(t) * Math.sin(t / 2)), Math.cos(t) * 1.15));
  }
  const geo = new THREE.LatheGeometry(pts, 96);
  geo.computeVertexNormals();
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x5c0509,
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xff3b3b),
    envMapIntensity: 1.25,
  });
  const drop = new THREE.Mesh(geo, mat);
  drop.scale.setScalar(0.95);
  group.add(drop);

  const ripples = [0, 1, 2].map((i) => {
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.008, 6, 160),
      new THREE.MeshBasicMaterial({ color: 0x7e0b0f, transparent: true, opacity: 0 }),
    );
    m.rotation.x = Math.PI / 2;
    m.position.y = -1.55;
    m.userData.offset = i / 3;
    group.add(m);
    return m;
  });
  const key = new THREE.PointLight(0xffe2d0, 18, 10);
  key.position.set(-2, 2.5, 3);
  const rim = new THREE.PointLight(0xff2a2a, 22, 10);
  rim.position.set(2.5, 0.5, -1.5);
  group.add(key, rim);
  return {
    group,
    layout(hw, hh) {
      const k = Math.min(hw, hh);
      group.scale.setScalar(k * 0.3);
      group.position.set(hw * 0.62, -hh * 0.36, 0);
    },
    update(t, dt, s) {
      const beat = 0.5 + 0.5 * Math.sin(t * (1.6 + s.energy * 2.2));
      drop.rotation.y += dt * 0.25;
      drop.scale.set(0.95 - beat * 0.02 * (0.5 + s.energy), 0.95 + beat * 0.035 * (0.5 + s.energy), 0.95);
      drop.position.y = Math.sin(t * 0.8) * 0.08;
      group.rotation.y = s.px * 0.25;
      group.rotation.x = s.py * 0.12;
      const period = 4.5 - s.energy * 1.5;
      for (const r of ripples) {
        const p = ((t / period) + r.userData.offset) % 1;
        r.scale.setScalar(0.25 + p * 2.4);
        r.material.opacity = (1 - p) * 0.35;
      }
    },
  };
}

/** Clásico: hojas de papel cuadriculado y notas flotando. */
function paperWorld() {
  const group = new THREE.Group();
  const dark = document.documentElement.dataset.theme === 'dark'
    || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const makeTex = (kind) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 320;
    const g = c.getContext('2d');
    const bg = kind === 'note' ? ['#f6dc4a', '#f7a3c6', '#96cdf6', '#a3e399'][Math.floor(Math.random() * 4)] : dark ? '#1b2621' : '#fbfcf9';
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 320);
    if (kind === 'paper') {
      g.strokeStyle = dark ? 'rgba(170,210,190,.18)' : 'rgba(62,112,86,.18)';
      for (let x = 0; x <= 256; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 320); g.stroke(); }
      for (let y = 0; y <= 320; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
      g.fillStyle = 'rgba(246,220,74,.55)';
      g.fillRect(24, 40 + Math.random() * 60, 120 + Math.random() * 80, 14);
    } else {
      g.fillStyle = 'rgba(0,0,0,.18)';
      for (let i = 0; i < 4; i++) g.fillRect(28, 60 + i * 34, 140 + Math.random() * 60, 8);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const sheets = [];
  for (let i = 0; i < 9; i++) {
    const note = i % 3 === 0;
    const geo = note ? new THREE.PlaneGeometry(0.8, 0.8, 1, 1) : new THREE.PlaneGeometry(1.0, 1.25, 8, 8);
    const mat = new THREE.MeshStandardMaterial({ map: makeTex(note ? 'note' : 'paper'), roughness: 0.85, side: THREE.DoubleSide, transparent: true, opacity: dark ? 0.75 : 0.9 });
    const m = new THREE.Mesh(geo, mat);
    m.userData = {
      x: -2.6 + Math.random() * 5.6,
      y: -2.4 + Math.random() * 3.8,
      z: -2 - Math.random() * 3.5,
      speed: 0.12 + Math.random() * 0.2,
      spin: (Math.random() - 0.5) * 0.6,
      phase: Math.random() * 10,
    };
    m.rotation.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() * 0.6 - 0.3);
    group.add(m);
    sheets.push(m);
  }
  group.add(new THREE.AmbientLight(0xffffff, dark ? 0.7 : 1.3));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(2, 3, 4);
  group.add(sun);
  return {
    group,
    update(t, dt, s) {
      for (const m of sheets) {
        const d = m.userData;
        m.position.set(d.x + Math.sin(t * d.speed + d.phase) * 0.35, d.y + Math.sin(t * d.speed * 0.8 + d.phase) * 0.3, d.z);
        m.rotation.y += dt * d.spin * (1 + s.energy);
        m.rotation.x = Math.sin(t * d.speed + d.phase) * 0.35;
      }
      group.rotation.y = s.px * 0.12;
      group.rotation.x = s.py * 0.08;
    },
  };
}

const WORLDS = { cromo: chromeWorld, codigo: codeWorld, ejecutivo: dropWorld, clasico: paperWorld };

// ------------------------------------------------------------- escenario

class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.env;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.camera.position.set(0, 0, 6);
    this.state = { px: 0, py: 0, tx: 0, ty: 0, energy: 0.3, targetEnergy: 0.3 };
    this.time = 0;
    this.last = 0;
    this.raf = 0;
    this.running = false;
    this.manual = false;
    this.world = null;
    this.onPointer = (e) => {
      this.state.tx = (e.clientX / window.innerWidth) * 2 - 1;
      this.state.ty = (e.clientY / window.innerHeight) * 2 - 1;
    };
    this.resize = this.resize.bind(this);
    this.frame = this.frame.bind(this);
    window.addEventListener('pointermove', this.onPointer, { passive: true });
    this.ro = new ResizeObserver(this.resize);
    this.ro.observe(canvas);
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
    this.layout();
  }

  /** Mitad del ancho y alto visibles en z = 0 (para ubicar los objetos). */
  layout() {
    const hh = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 6;
    const hw = hh * this.camera.aspect;
    this.world?.layout?.(hw, hh);
  }

  setWorld(skin) {
    if (this.world) {
      this.world.leave?.();
      this.scene.remove(this.world.group);
      disposeTree(this.world.group);
    }
    this.world = (WORLDS[skin] || paperWorld)(this);
    this.scene.add(this.world.group);
    this.layout();
    this.renderOnce();
  }

  setPlaying(on) {
    this.state.targetEnergy = on ? 1 : 0.3;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    if (!this.manual) this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  step(dt) {
    const s = this.state;
    const k = Math.min(1, dt * 3);
    s.px += (s.tx - s.px) * k;
    s.py += (s.ty - s.py) * k;
    s.energy += (s.targetEnergy - s.energy) * Math.min(1, dt * 1.5);
    this.time += dt;
    this.world?.update(this.time, dt, s);
    this.renderer.render(this.scene, this.camera);
  }

  renderOnce() {
    this.world?.update(this.time, 0, this.state);
    this.renderer.render(this.scene, this.camera);
  }

  frame(now) {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    if (document.hidden) return;
    const focused = document.hasFocus();
    const minGap = focused ? 1000 / FPS : 1000 / 10;
    const gap = now - this.last;
    if (gap < minGap) return;
    const dt = Math.min(0.1, gap / 1000);
    this.last = now;
    if (focused) this.watchSpeed(gap);
    this.step(dt);
  }

  /*
   * Si el computador no logra ~18 cuadros por segundo, baja la resolución de
   * la escena; si aun así va lento, apaga los efectos 3D y avisa.
   */
  watchSpeed(gap) {
    if (window.__fx3dKeep) return;
    this.samples = this.samples || [];
    this.samples.push(gap);
    if (this.samples.length < 90) return;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.samples = [];
    if (avg < 55) return;
    const pr = this.renderer.getPixelRatio();
    if (pr > 0.6) {
      this.renderer.setPixelRatio(Math.max(0.5, pr * 0.6));
      this.resize();
    } else {
      this.onTooSlow?.();
    }
  }
}

let stage = null;

export function setScene({ enabled, skin, variant = '' }) {
  const canvas = document.getElementById('fx3d');
  if (!enabled) {
    stage?.stop();
    canvas.hidden = true;
    return;
  }
  canvas.hidden = false;
  if (!stage) {
    try {
      stage = new Stage(canvas);
    } catch (err) {
      console.warn('WebGL no disponible:', err);
      canvas.hidden = true;
      return;
    }
    window.__fx3d = stage; // usado por las pruebas
    stage.onTooSlow = () => {
      stage.stop();
      canvas.hidden = true;
      window.dispatchEvent(new CustomEvent('pupitre:fx3d-slow'));
    };
  }
  const key = `${skin}|${variant}`;
  if (stage.key !== key) {
    stage.key = key;
    stage.setWorld(skin);
  }
  stage.start();
}

export function setMusicPlaying(on) {
  stage?.setPlaying(on);
}
