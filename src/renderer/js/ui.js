// Utilidades de interfaz compartidas.
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function fold(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/** Quita el prefijo que Electron le pone a los errores de IPC. */
export function errMsg(e) {
  return String(e?.message || e || 'Error')
    .replace(/^Error invoking remote method '[^']+': /, '')
    .replace(/^(Calendar)?Error: /, '');
}

export const motionOK = () =>
  !document.documentElement.classList.contains('reduce-motion') &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches;

export function animate(el, frames, opts) {
  if (!el || !motionOK()) return { finished: Promise.resolve(), cancel() {} };
  return el.animate(frames, { easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both', ...opts });
}

// ---------- fechas ----------

export function todayISO() {
  return toISO(new Date());
}

export function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fromISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysBetween(aIso, bIso) {
  return Math.round((fromISO(bIso) - fromISO(aIso)) / 86400000);
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export function hour12(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const suf = h < 12 ? 'a. m.' : 'p. m.';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${suf}`;
}

/** "Hoy", "Mañana", "vie 20 oct"… y el estado (vencida, hoy, pronto). */
export function dueLabel(due, time) {
  if (!due) return null;
  const diff = daysBetween(todayISO(), due);
  const d = fromISO(due);
  let text;
  if (diff === 0) text = 'Hoy';
  else if (diff === 1) text = 'Mañana';
  else if (diff === -1) text = 'Ayer';
  else if (diff > 1 && diff < 7) text = DIAS_LARGOS[d.getDay()].replace(/^./, (c) => c.toUpperCase());
  else text = `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`;
  if (time) text += ` · ${hour12(time)}`;
  const state = diff < 0 ? 'late' : diff === 0 ? 'today' : diff <= 2 ? 'soon' : 'later';
  return { text, state, diff };
}

export function longDate(d = new Date()) {
  return `${DIAS_LARGOS[d.getDay()]} ${d.getDate()} de ${MESES_LARGOS[d.getMonth()]}`;
}

// ---------- etiquetas con colores de resaltador ----------

const HL = ['amarillo', 'rosa', 'verde', 'azul', 'naranja', 'lila'];
export function tagColor(tag) {
  let n = 0;
  for (const ch of fold(tag)) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return HL[n % HL.length];
}

export function tagChip(tag, extra = '') {
  return `<span class="tag hl-${tagColor(tag)}" ${extra}>${esc(tag)}</span>`;
}

// ---------- avisos ----------

export function toast(message, { kind = 'info', action, timeout = 4200 } = {}) {
  const root = $('#toasts');
  const el = h(`<div class="toast toast-${kind}" role="status">
    <span class="toast-icon">${icon(kind === 'error' ? 'x' : kind === 'ok' ? 'check' : 'bell', 16)}</span>
    <span class="toast-msg">${esc(message)}</span>
    ${action ? `<button class="toast-btn" type="button">${esc(action.label)}</button>` : ''}
    <span class="toast-bar" style="animation-duration:${timeout}ms"></span>
  </div>`);
  root.append(el);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    el.classList.add('out');
    setTimeout(() => el.remove(), motionOK() ? 260 : 0);
  };
  if (action) {
    el.querySelector('.toast-btn').addEventListener('click', () => {
      action.fn();
      close();
    });
  }
  setTimeout(close, timeout);
  return close;
}

// ---------- FLIP: anima elementos que cambian de lugar ----------

export function measure(els) {
  const m = new Map();
  for (const el of els) m.set(el, el.getBoundingClientRect());
  return m;
}

export function flip(before, { duration = 340 } = {}) {
  if (!motionOK()) return;
  for (const [el, a] of before) {
    if (!el.isConnected) continue;
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
      { duration, easing: 'cubic-bezier(.2,.9,.25,1)' },
    );
  }
}

// ---------- archivos de imagen ----------

export async function fileToImage(file) {
  if (!file || !/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(file.type)) {
    throw new Error('Ese archivo no es una imagen PNG, JPG, GIF o WebP.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return window.pupitre.saveImage(file.type, bytes);
}

export const imgURL = (name) => `pupitre://img/${encodeURIComponent(name)}`;

/** Botón de confirmación en dos pasos (en vez de confirm()). */
export function twoStep(btn, { confirmText = '¿Seguro?', onConfirm, ms = 3200 }) {
  let armed = false;
  let timer;
  const original = btn.innerHTML;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    if (!armed) {
      armed = true;
      btn.classList.add('armed');
      btn.innerHTML = `${icon('trash', 16)}<span>${esc(confirmText)}</span>`;
      timer = setTimeout(() => {
        armed = false;
        btn.classList.remove('armed');
        btn.innerHTML = original;
      }, ms);
      return;
    }
    clearTimeout(timer);
    onConfirm();
  });
}

export function autosize(ta, max = 520) {
  const fit = () => {
    ta.style.height = 'auto';
    const hgt = Math.min(ta.scrollHeight, max);
    ta.style.height = `${hgt}px`;
    ta.style.overflowY = ta.scrollHeight > max ? 'auto' : 'hidden';
  };
  ta.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return fit;
}
