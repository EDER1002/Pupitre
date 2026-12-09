// Efectos de los estilos: lluvia de caracteres del estilo Código.
import { motionOK } from './ui.js';

const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789ABCDEFZ:.=*+-<>¦';

class Rain {
  constructor(canvas, { size = 16, speed = 1 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.size = size;
    this.speed = speed;
    this.drops = [];
    this.raf = 0;
    this.last = 0;
    this.resize = this.resize.bind(this);
    this.frame = this.frame.bind(this);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = r.width;
    this.h = r.height;
    const cols = Math.ceil(this.w / this.size);
    this.drops = Array.from({ length: cols }, (_, i) => this.drops[i] ?? Math.random() * -this.h / this.size);
  }

  start() {
    if (this.raf) return;
    this.resize();
    window.addEventListener('resize', this.resize);
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.removeEventListener('resize', this.resize);
    this.ctx.clearRect(0, 0, this.w || 0, this.h || 0);
  }

  frame(t) {
    this.raf = requestAnimationFrame(this.frame);
    if (document.hidden || t - this.last < 55) return; // ~18 cuadros por segundo
    this.last = t;
    const { ctx, size } = this;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.font = `${size}px "JetBrains Mono", monospace`;
    for (let i = 0; i < this.drops.length; i++) {
      const y = this.drops[i] * size;
      const ch = GLYPHS[(Math.random() * GLYPHS.length) | 0];
      ctx.fillStyle = Math.random() > 0.975 ? '#e6ffe9' : '#00ff41';
      ctx.fillText(ch, i * size, y);
      if (y > this.h && Math.random() > 0.975) this.drops[i] = 0;
      else this.drops[i] += this.speed;
    }
  }
}

let bg = null;
let deck = null;

export function applySkinFx(skin, { with3d = false } = {}) {
  const on = skin === 'codigo' && motionOK();
  if (on) {
    if (!deck) deck = new Rain(document.getElementById('deckRain'), { size: 9, speed: 1 });
    deck.start();
    // Con efectos 3D el fondo lo pone el túnel de caracteres.
    if (!with3d) {
      if (!bg) bg = new Rain(document.getElementById('fxRain'), { size: 16 });
      bg.start();
    } else bg?.stop();
  } else {
    bg?.stop();
    deck?.stop();
  }
  document.getElementById('fxRain').hidden = !on || with3d;
}
