// Panel de YouTube Music (sesión propia, sin abrir el navegador) + mini reproductor.
import { app, on, emit, saveSettings } from './ctx.js';
import { $, $$, h, debounce, motionOK } from './ui.js';
import { icon } from './icons.js';

let panel;
let body;
let view = null;
let ready = false;
let now = { title: '', artist: '', artwork: '', playing: false };
const appEl = () => document.getElementById('app');

const saveWidth = debounce((w) => saveSettings({ musicWidth: w }), 400);
const saveAds = debounce((n) => saveSettings({ adsSkipped: n }), 1500);
const saveVolume = debounce((v) => saveSettings({ volume: v }), 600);
let volume = 0.8;
let wasAd = false;
let lastAdAt = 0;
let lastArt = '';

export function mount() {
  panel = $('#music');
  body = $('#musicBody');
  const s = app.state.settings;
  setWidth(s.musicWidth || 420);
  panel.classList.toggle('closed', !s.musicOpen);
  $('#musicClose').innerHTML = icon('chevR', 18);
  $('#musicReload').innerHTML = icon('refresh', 16);
  $('#musicReload').title = 'Recargar YouTube Music';
  $('#musicClose').addEventListener('click', () => toggle(false));
  $('#musicBack').addEventListener('click', () => {
    view?.loadURL('https://music.youtube.com/');
    $('#musicBack').hidden = true;
  });
  $('#musicReload').addEventListener('click', () => {
    if (!view) return;
    let url = '';
    try { url = view.getURL(); } catch { /* aún sin página */ }
    // Si quedó en YouTube normal, vuelve al inicio de YouTube Music.
    if (/^https:\/\/music\.youtube\.com\//.test(url)) view.reload();
    else view.loadURL('https://music.youtube.com/');
  });
  $('#toggleMusic').addEventListener('click', () => toggle());
  $('#mpArt').addEventListener('click', () => toggle());
  for (const b of document.querySelectorAll('[data-ytm]')) {
    b.innerHTML = icon(b.dataset.ytm === 'toggle' ? 'play' : b.dataset.ytm, 15);
    b.addEventListener('click', () => control(b.dataset.ytm));
  }
  renderToggle();
  renderAds(false);
  setupResize();
  setupDeck();
  // El panel se crea aunque esté cerrado, así la música no depende de verlo.
  createWebview();
  on('settings', () => {
    sendSettings();
    renderAds(false);
  });
}

function setWidth(w) {
  appEl().style.setProperty('--music-w', `${w}px`);
}

function createWebview() {
  body.innerHTML = `<div class="music-loading" id="musicLoading"><div>${icon('music', 26)}<span>Cargando YouTube Music…</span></div></div>`;
  view = document.createElement('webview');
  view.setAttribute('src', 'https://music.youtube.com/');
  view.setAttribute('partition', 'persist:ytm');
  view.setAttribute('webpreferences', 'backgroundThrottling=no');
  body.prepend(view);
  view.addEventListener('dom-ready', () => {
    ready = true;
    sendSettings();
  });
  const checkWhere = () => {
    let url = '';
    try { url = view.getURL(); } catch { /* aún sin página */ }
    const off = !!url && !/^https:\/\/music\.youtube\.com\//.test(url) && !/accounts\.google\.|\/signin/.test(url);
    $('#musicBack').hidden = !off;
  };
  view.addEventListener('did-navigate', checkWhere);
  view.addEventListener('did-navigate-in-page', checkWhere);
  view.addEventListener('did-stop-loading', () => {
    const l = $('#musicLoading');
    if (l) {
      l.style.opacity = '0';
      setTimeout(() => l.remove(), 400);
    }
  });
  view.addEventListener('ipc-message', (e) => {
    if (e.channel === 'ytm:now') updateNow(e.args[0] || {});
    if (e.channel === 'ytm:ready') {
      sendSettings();
      if (app.state.settings.volume != null) sendVolume();
    }
    if (e.channel === 'ytm:ad-skipped') {
      const n = (app.state.settings.adsSkipped || 0) + 1;
      app.state.settings.adsSkipped = n;
      saveAds(n);
      renderAds(true);
    }
  });
  view.addEventListener('did-fail-load', (e) => {
    if (e.errorCode === -3 || !e.isMainFrame) return; // cancelaciones normales
    body.insertAdjacentHTML('beforeend', `<div class="music-loading" style="pointer-events:auto"><div style="text-align:center;padding:20px">No se pudo cargar YouTube Music.<br><small>${e.errorDescription || ''}</small><br><br><button class="btn btn-sm" id="ytmRetry">Reintentar</button></div></div>`);
    $('#ytmRetry')?.addEventListener('click', () => {
      $('#ytmRetry').closest('.music-loading').remove();
      view.reload();
    });
  });
}

function sendSettings() {
  if (!view || !ready) return;
  const s = app.state.settings;
  try {
    view.send('ytm:settings', { enabled: s.adSkip !== false, fallback: s.adSkipFallback !== false });
  } catch { /* aún cargando */ }
}

/*
 * Controles del reproductor. Se ejecutan en la página misma (no en el
 * preload aislado) para poder usar la API del reproductor de YouTube
 * (#movie_player), que existe tanto en YouTube Music como en YouTube normal.
 * Orden: botones de YouTube Music → API del reproductor → elemento <video>.
 */
const PLAYER_JS = {
  toggle: `(() => {
    const b = document.querySelector('ytmusic-player-bar #play-pause-button');
    if (b) { b.click(); return 'ytm'; }
    const p = document.getElementById('movie_player');
    if (p && typeof p.getPlayerState === 'function') {
      const st = p.getPlayerState();
      if (st === 1 || st === 3) p.pauseVideo(); else p.playVideo();
      return 'api';
    }
    const v = document.querySelector('video');
    if (v) { if (v.paused) v.play(); else v.pause(); return 'video'; }
    return 'none';
  })()`,
  next: `(() => {
    const b = document.querySelector('ytmusic-player-bar .next-button');
    if (b && !b.disabled) { b.click(); return 'ytm'; }
    const yb = document.querySelector('#movie_player .ytp-next-button');
    if (yb && yb.offsetParent !== null && yb.getAttribute('aria-disabled') !== 'true') { yb.click(); return 'yt-btn'; }
    const p = document.getElementById('movie_player');
    if (p && typeof p.nextVideo === 'function') { p.nextVideo(); return 'api'; }
    return 'none';
  })()`,
  prev: `(() => {
    const b = document.querySelector('ytmusic-player-bar .previous-button');
    if (b && !b.disabled) { b.click(); return 'ytm'; }
    const p = document.getElementById('movie_player');
    const v = document.querySelector('video');
    // Si ya avanzó, "anterior" vuelve al inicio de la canción, como en cualquier reproductor.
    if (v && v.currentTime > 4) { if (p && typeof p.seekTo === 'function') p.seekTo(0, true); else v.currentTime = 0; return 'restart'; }
    const yb = document.querySelector('#movie_player .ytp-prev-button');
    if (yb && yb.offsetParent !== null && yb.getAttribute('aria-disabled') !== 'true') { yb.click(); return 'yt-btn'; }
    if (p && typeof p.previousVideo === 'function') { p.previousVideo(); return 'api'; }
    if (v) { v.currentTime = 0; return 'video'; }
    return 'none';
  })()`,
  volume: (v) => `(() => {
    const n = ${Math.round(v * 100)};
    const p = document.getElementById('movie_player');
    if (p && typeof p.setVolume === 'function') {
      p.setVolume(n);
      if (n > 0 && typeof p.isMuted === 'function' && p.isMuted()) p.unMute();
      if (n === 0 && typeof p.mute === 'function') p.mute();
    }
    const vid = document.querySelector('video');
    if (vid) { vid.volume = n / 100; vid.muted = n === 0; }
    const s = document.querySelector('ytmusic-player-bar #volume-slider');
    if (s) { try { s.value = n; } catch (e) {} }
    return p ? 'api' : vid ? 'video' : 'none';
  })()`,
};

async function runInPage(code) {
  if (!view || !ready) return 'none';
  try {
    return await view.executeJavaScript(code, true);
  } catch {
    return 'error';
  }
}

function control(cmd) {
  if (!view || !ready) {
    toggle(true);
    return;
  }
  if (!now.title) toggle(true);
  const code = PLAYER_JS[cmd];
  if (!code) return;
  runInPage(code).then(() => {
    // Pide al preload un reporte inmediato para que el deck se actualice ya.
    try { view.send('ytm:control', 'report'); } catch { /* sin panel */ }
  });
}

function updateNow(data) {
  const mp = $('#miniPlayer');
  const changed = data.title !== now.title;
  now = data;
  mp.dataset.state = data.ad ? 'ad' : data.playing ? 'playing' : data.title ? 'paused' : 'idle';
  if (changed) {
    $('#mpTitle').textContent = data.title || 'YouTube Music';
    $('#mpArtist').textContent = data.ad ? 'Saltando anuncio…' : data.artist || 'Elige algo para escuchar';
    const img = $('#mpImg');
    if (data.artwork) img.src = data.artwork;
    else img.removeAttribute('src');
    if (motionOK() && data.title) {
      mp.classList.remove('swap');
      void mp.offsetWidth;
      mp.classList.add('swap');
    }
  } else {
    $('#mpArtist').textContent = data.ad ? 'Saltando anuncio…' : data.artist || 'Elige algo para escuchar';
  }
  const play = mp.querySelector('[data-ytm="toggle"]');
  play.innerHTML = icon(data.playing ? 'pause' : 'play', 15);
  $('#mpProgress').style.width = data.duration ? `${Math.min(100, (data.position / data.duration) * 100)}%` : '0%';
  updateDeck(data, changed);
  if (changed && data.title && app.state.settings.volume != null) {
    clearTimeout(reapplyTimer);
    reapplyTimer = setTimeout(() => runInPage(PLAYER_JS.volume(volume)), 700);
  }
  // Al terminar un anuncio se vuelve a poner tu volumen (y se quita el silencio).
  if (data.ad) lastAdAt = Date.now();
  if (wasAd && !data.ad && app.state.settings.volume != null) {
    clearTimeout(reapplyTimer);
    reapplyTimer = setTimeout(() => runInPage(PLAYER_JS.volume(volume)), 400);
  }
  wasAd = !!data.ad;
  // Si cambiaste el volumen desde YouTube, la perilla lo refleja (nunca por un anuncio).
  if (typeof data.volume === 'number' && !data.ad && Date.now() - lastAdAt > 4000 && !knobBusy && Date.now() - lastVolumeSet > 1500 && Math.abs(data.volume - volume) > 0.02) {
    volume = data.volume;
    renderVolume();
    saveVolume(volume);
  }
}

// ------------------------------------------------------------ deck

function setupDeck() {
  const deck = $('#deck');
  const v = app.state.settings.volume;
  volume = typeof v === 'number' ? v : 0.8;
  renderVolume();
  for (const b of $$('[data-deck]')) b.addEventListener('click', () => control(b.dataset.deck));
  // Rueda del mouse sobre el deck = volumen.
  deck.addEventListener('wheel', (e) => {
    e.preventDefault();
    setVolume(volume + (e.deltaY < 0 ? 0.05 : -0.05));
  }, { passive: false });
  const knob = $('#deckKnob');
  knob.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    knob.setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, v: volume };
    knobBusy = true;
    const move = (ev) => setVolume(start.v + ((start.y - ev.clientY) + (ev.clientX - start.x)) / 160);
    const up = () => {
      knobBusy = false;
      knob.removeEventListener('pointermove', move);
      knob.removeEventListener('pointerup', up);
    };
    knob.addEventListener('pointermove', move);
    knob.addEventListener('pointerup', up);
  });
  knob.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowRight'].includes(e.key)) { e.preventDefault(); setVolume(volume + 0.05); }
    if (['ArrowDown', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); setVolume(volume - 0.05); }
  });
  updateDeck(now, true);
}

let knobBusy = false;
let reapplyTimer = 0;
let lastVolumeSet = 0;
function setVolume(v) {
  lastVolumeSet = Date.now();
  volume = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  renderVolume();
  sendVolume();
  saveVolume(volume);
}

let volumeTimer = 0;
function sendVolume() {
  if (!view || !ready) return;
  // Agrupa los giros rápidos de la perilla en una sola orden.
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => runInPage(PLAYER_JS.volume(volume)), 40);
}

function renderVolume() {
  const knob = $('#deckKnob');
  const deck = $('#deck');
  knob.style.setProperty('--rot', `${-135 + 270 * volume}deg`);
  deck.style.setProperty('--vol', `${Math.round(volume * 100)}%`);
  knob.setAttribute('aria-valuenow', Math.round(volume * 100));
  knob.title = `Volumen ${Math.round(volume * 100)}%: gira con la rueda del mouse o arrastra`;
}

function drawArt(url) {
  const canvas = $('#deckArt');
  const ctx = canvas.getContext('2d');
  const img = new Image();
  img.onload = () => {
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Recorte cuadrado del centro, reducido para el efecto de píxel.
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  };
  img.src = url;
}

let wasPlaying = false;
function updateDeck(data, changed) {
  const deck = $('#deck');
  if (!deck) return;
  const playing = !!data.playing && !data.ad;
  if (playing !== wasPlaying) {
    wasPlaying = playing;
    emit('music-playing', playing);
  }
  deck.dataset.state = data.ad ? 'ad' : data.playing ? 'playing' : data.title ? 'paused' : 'idle';
  if (changed) {
    const title = $('#deckTitle');
    title.textContent = data.title || 'Esperando señal';
    requestAnimationFrame(() => {
      const box = title.parentElement;
      const long = title.scrollWidth > box.clientWidth + 2;
      deck.dataset.long = long ? '1' : '0';
      deck.style.setProperty('--marquee-s', `${Math.max(8, (data.title || '').length * 0.32)}s`);
    });
    if (motionOK() && data.title) {
      deck.animate([{ filter: 'brightness(1.35)' }, { filter: 'none' }], { duration: 420, easing: 'ease-out' });
    }
  }
  $('#deckArtist').textContent = data.ad ? 'Saltando anuncio…' : data.artist || 'Elige algo en YouTube Music';
  if (data.artwork && data.artwork !== lastArt) {
    lastArt = data.artwork;
    drawArt(data.artwork);
    $('#deckImg').src = data.artwork;
  }
  deck.dataset.art = data.artwork ? '1' : '0';
  $('#deckProg').style.width = data.duration ? `${Math.min(100, (data.position / data.duration) * 100)}%` : '0%';
  const toggleLbl = deck.querySelector('[data-deck="toggle"] small');
  if (toggleLbl) toggleLbl.textContent = data.playing ? 'PAUSE' : 'PLAY';
}

function renderAds(bump) {
  const el = $('#musicAds');
  const s = app.state.settings;
  const n = s.adsSkipped || 0;
  el.textContent = s.adSkip === false ? 'saltador apagado' : n ? `${n} anuncio${n === 1 ? '' : 's'} saltado${n === 1 ? '' : 's'}` : '';
  const da = $('#deckAds');
  if (da) da.textContent = s.adSkip === false ? 'ADS: OFF' : `ADS ${String(n).padStart(3, '0')}`;
  if (bump && motionOK()) {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }
}

function renderToggle() {
  const open = !panel.classList.contains('closed');
  const btn = $('#toggleMusic');
  btn.innerHTML = icon(open ? 'panel' : 'music', 19);
  btn.classList.toggle('on', open);
  btn.title = open ? 'Ocultar YouTube Music (Ctrl+M)' : 'Mostrar YouTube Music (Ctrl+M)';
}

export function toggle(force) {
  const open = force ?? panel.classList.contains('closed');
  panel.classList.toggle('closed', !open);
  renderToggle();
  saveSettings({ musicOpen: open });
  // Las columnas se reacomodan con la transición del panel.
  window.dispatchEvent(new Event('resize'));
}

function setupResize() {
  const handle = $('#musicResize');
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    panel.classList.add('resizing');
    // El webview se "traga" el puntero: se cubre mientras se arrastra.
    const shield = h('<div style="position:fixed;inset:0;z-index:999;cursor:col-resize"></div>');
    document.body.append(shield);
    const move = (ev) => {
      const w = Math.round(Math.max(320, Math.min(820, window.innerWidth - ev.clientX)));
      setWidth(w);
      saveWidth(w);
    };
    const up = () => {
      panel.classList.remove('resizing');
      shield.remove();
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
}

export async function logout() {
  await window.pupitre.ytmLogout();
  view?.reload();
}
