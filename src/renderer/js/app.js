// Pupitre — arranque de la interfaz, navegación y atajos.
import { app, on, emit, doneColumn, refreshSecrets, saveSettings } from './ctx.js';
import { $, $$, toast, longDate, todayISO, motionOK, esc } from './ui.js';
import { icon } from './icons.js';
import * as board from './board.js';
import * as agenda from './agenda.js';
import * as notes from './notes.js';
import * as assistant from './assistant.js';
import * as music from './music.js';
import { openSettings } from './settings.js';
import { newTask } from './task-modal.js';
import { applySkinFx } from './fx.js';

const VIEWS = {
  board: { title: 'Tablero', icon: 'board' },
  agenda: { title: 'Agenda', icon: 'calendar' },
  notes: { title: 'Notas', icon: 'note' },
  assistant: { title: 'Claude', icon: 'spark' },
};

// El asistente se llama "Claude" o "Asistente" según la IA elegida.
function viewTitle(name) {
  if (name === 'assistant') return app.state.settings.aiProvider === 'nvidia' ? 'Asistente' : 'Claude';
  return VIEWS[name].title;
}
function paintAssistantLabel() {
  const lbl = document.querySelector('.rail-btn[data-view="assistant"] .rail-lbl');
  if (lbl) lbl.textContent = viewTitle('assistant');
  if (app.view === 'assistant') $('#viewTitle').textContent = viewTitle('assistant');
}

let currentSkin = null;
function applyAppearance() {
  const s = app.state.settings;
  const root = document.documentElement;
  const skin = ['cromo', 'codigo', 'ejecutivo'].includes(s.skin) ? s.skin : 'clasico';
  root.dataset.skin = skin;
  // Claro / oscuro solo aplica al estilo Clásico; los demás tienen su propio mundo.
  if (skin === 'clasico' && (s.theme === 'light' || s.theme === 'dark')) root.dataset.theme = s.theme;
  else delete root.dataset.theme;
  root.classList.toggle('reduce-motion', !!s.reduceMotion);
  const with3d = s.effects3d !== false && motionOK();
  root.classList.toggle('fx3d-on', with3d);
  const key = `${skin}|${s.reduceMotion}|${with3d}|${root.dataset.theme || ''}`;
  if (key !== currentSkin) {
    currentSkin = key;
    applySkinFx(skin, { with3d });
    requestAnimationFrame(moveIndicator);
    if (with3d || scene3d) {
      afterIntro().then(loadScene3d).then((m) => m?.setScene({ enabled: with3d, skin, variant: skin === 'clasico' ? (root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) : '' }));
    }
  }
}

// La escena 3D arranca después de la entrada del tablero, para no frenarla.
let introDone = null;
function afterIntro() {
  if (!introDone) {
    introDone = new Promise((resolve) => {
      setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(resolve, { timeout: 800 }) : resolve()), 900);
    });
  }
  return introDone;
}

// Three.js se carga solo si los efectos 3D están encendidos.
let scene3d = null;
function loadScene3d() {
  if (!scene3d) scene3d = import('./scene3d.js').catch((err) => { console.warn(err); return null; });
  return scene3d;
}
let confetti = null;
on('task-done', ({ x, y }) => {
  const s = app.state.settings;
  if (s.effects3d === false || !motionOK()) return;
  if (!confetti) confetti = import('./confetti3d.js').catch(() => null);
  confetti.then((m) => m?.burst(x, y, document.documentElement.dataset.skin || 'clasico'));
});
window.addEventListener('pupitre:fx3d-slow', () => {
  saveSettings({ effects3d: false });
  toast('Apagué los efectos 3D porque tu computador iba lento con ellos. Puedes volver a encenderlos en Ajustes → Estilo.', { timeout: 8000 });
});
on('music-playing', (playing) => {
  if (scene3d) scene3d.then((m) => m?.setMusicPlaying(playing));
});

function subtitle() {
  const s = app.state;
  const el = $('#viewSub');
  if (app.view === 'board') {
    const done = doneColumn();
    const open = s.tasks.filter((t) => t.column !== done);
    const today = todayISO();
    const dueToday = open.filter((t) => t.due === today).length;
    const late = open.filter((t) => t.due && t.due < today).length;
    const parts = [`${longDate()}`, `<b>${open.length}</b> pendientes`];
    if (dueToday) parts.push(`<b>${dueToday}</b> para hoy`);
    if (late) parts.push(`<b>${late}</b> vencidas`);
    el.innerHTML = parts.join(' · ');
  } else if (app.view === 'agenda') {
    const g = app.secrets?.google;
    el.innerHTML = g?.connected ? `Google Calendar · <b>${esc(g.email || 'conectado')}</b>` : 'Tus tareas con fecha · conecta Google Calendar para ver tus eventos';
  } else if (app.view === 'notes') {
    const v = s.settings.vaultPath;
    el.innerHTML = v ? `Bóveda <b>${esc(v.split('/').pop())}</b>` : 'Conecta tu bóveda de Obsidian';
  } else {
    if (s.settings.aiProvider === 'nvidia') {
      const id = s.settings.nvidiaModel || '';
      const known = (app.info.nvidiaModels || []).find((m) => m.id === id);
      el.innerHTML = `NVIDIA · ${esc(known ? known.label.replace(/ \(.*\)/, '') : id)} · con acceso a tus tareas, agenda y notas`;
    } else {
      const model = app.info.models.find((m) => m.id === s.settings.claudeModel);
      el.innerHTML = `${esc(model ? model.label.replace(/ \(.*\)/, '') : s.settings.claudeModel)} · con acceso a tus tareas, agenda y notas`;
    }
  }
}

function moveIndicator() {
  const btn = $(`.rail-nav .rail-btn[data-view="${app.view}"]`);
  const ind = $('.rail-indicator');
  if (!btn || !ind) return;
  ind.style.setProperty('--y', `${btn.offsetTop}px`);
}

export function showView(name, { instant = false } = {}) {
  if (!VIEWS[name]) return;
  const swap = () => {
    app.view = name;
    for (const v of $$('.view')) {
      const on = v.dataset.view === name;
      v.hidden = !on;
      v.classList.toggle('active', on);
    }
    for (const b of $$('.rail-nav .rail-btn')) {
      const on = b.dataset.view === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on);
    }
    $('#viewTitle').textContent = viewTitle(name);
    $('#boardSearchWrap').hidden = name !== 'board';
    $('#newTaskBtn').hidden = name !== 'board' && name !== 'agenda';
    subtitle();
    moveIndicator();
    emit('view', name);
  };
  if (!instant && document.startViewTransition && motionOK() && name !== app.view) {
    const vt = document.startViewTransition(swap);
    // Si el equipo va lento el navegador cancela la transición: no es un error.
    vt.ready.catch(() => {});
    vt.finished.catch(() => {});
  } else {
    swap();
  }
}

function setupChrome() {
  for (const b of $$('.rail-btn')) {
    const v = b.dataset.view;
    b.querySelector('.rail-ico').innerHTML = icon(v ? VIEWS[v].icon : 'gear', 21);
    if (v) b.addEventListener('click', () => showView(v));
  }
  $('#openSettings').addEventListener('click', () => openSettings());
  $('.search-ico').innerHTML = icon('search', 16);
  $('#newTaskBtn .btn-ico').innerHTML = icon('plus', 17);
  $('#newTaskBtn').addEventListener('click', () => newTask(app.view === 'agenda' ? { due: agenda.selectedDate() } : {}));
  $('#boardSearch').addEventListener('input', (e) => emit('filter', e.target.value));
  on('navigate', (v) => showView(v));
  on('secrets', subtitle);
  on('settings', () => {
    applyAppearance();
    paintAssistantLabel();
    subtitle();
  });
  window.addEventListener('resize', moveIndicator);
}

function isTyping(e) {
  const t = e.target;
  return t.closest?.('input, textarea, select, [contenteditable="true"]');
}

function setupShortcuts() {
  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const modalOpen = !!document.querySelector('.overlay');
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      showView('assistant');
      setTimeout(() => emit('focus-composer'), 60);
    } else if (mod && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      music.toggle();
    } else if (mod && e.key === ',') {
      e.preventDefault();
      if (!modalOpen) openSettings();
    } else if (mod && e.key.toLowerCase() === 'f' && !modalOpen) {
      e.preventDefault();
      if (app.view !== 'board') showView('board');
      setTimeout(() => $('#boardSearch').focus(), 50);
    } else if (!mod && !e.altKey && !isTyping(e) && !modalOpen) {
      if (['1', '2', '3', '4'].includes(e.key)) showView(Object.keys(VIEWS)[Number(e.key) - 1]);
      else if (e.key.toLowerCase() === 'n' && (app.view === 'board' || app.view === 'agenda')) {
        e.preventDefault();
        newTask();
      }
    }
  });
}

async function boot() {
  const { state, info } = await window.pupitre.getState();
  app.state = state;
  app.info = info;
  await refreshSecrets();
  applyAppearance();
  setupChrome();
  paintAssistantLabel();

  board.mount($('#view-board'));
  agenda.mount($('#view-agenda'));
  notes.mount($('#view-notes'));
  assistant.mount($('#view-assistant'));
  music.mount();

  showView('board', { instant: true });
  requestAnimationFrame(() => document.body.classList.add('ready'));

  window.pupitre.onState((s) => {
    const prev = app.state;
    app.state = s;
    emit('state', { prev, next: s });
    if (['theme', 'reduceMotion', 'skin', 'effects3d'].some((k) => prev.settings[k] !== s.settings[k])) applyAppearance();
    if (prev.settings.aiProvider !== s.settings.aiProvider) paintAssistantLabel();
    subtitle();
  });
  window.pupitre.onToast((t) => toast(t.message, { kind: t.kind }));
  setupShortcuts();
  // Mantiene el subtítulo al día si la app queda abierta de un día para otro.
  setInterval(subtitle, 60000);
}

boot().catch((err) => {
  document.body.innerHTML = `<pre style="padding:24px;color:#c4432f;white-space:pre-wrap">No se pudo iniciar Pupitre:\n${esc(err.stack || err)}</pre>`;
});
