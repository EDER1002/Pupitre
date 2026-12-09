'use strict';
/*
 * YTM Ad Skipper dentro de Pupitre.
 * Autor: Eder Rosadas (https://github.com/EDER1002) — portado de la extensión
 * de Firefox "ytm-ad-skipper" para que corra en el panel de YouTube Music.
 *
 * No bloquea peticiones de red: observa el reproductor y, cuando detecta un
 * anuncio, lo silencia y lo adelanta al final. También le cuenta a Pupitre qué
 * canción suena y recibe los botones de reproducir / siguiente / anterior.
 */
const { ipcRenderer } = require('electron');

(() => {
  // YouTube cambia estos selectores de vez en cuando. Si deja de detectar
  // anuncios, este es el único bloque que hay que actualizar.
  const SELECTORS = {
    player: '#movie_player',
    adClasses: ['ad-showing', 'ad-interrupting'],
    skipButton: [
      '.ytp-skip-ad-button',
      '.ytp-ad-skip-button',
      '.ytp-ad-skip-button-modern',
      '.ytp-ad-skip-button-container button',
    ].join(','),
    next: 'ytmusic-player-bar .next-button',
    previous: 'ytmusic-player-bar .previous-button',
    playPause: 'ytmusic-player-bar #play-pause-button',
    title: 'ytmusic-player-bar .title',
    byline: 'ytmusic-player-bar .byline',
    art: 'ytmusic-player-bar .image',
  };

  const TICK_MS = 300;
  const FALLBACK_AFTER_MS = 6000;
  const MAX_FALLBACKS = 2;
  const BACK_DELAY_MS = 1200;
  const AD_RATE = 16;
  const MAX_SEEKS = 3;
  const SEEK_GAP_MS = 500;

  const settings = { enabled: true, fallback: true };

  const ad = {
    active: false, since: 0, mutedBefore: false, rateBefore: 1,
    fallbacks: 0, lastSrc: null, seeks: 0, lastSeek: 0,
  };

  const isVisible = (el) => !!el && el.getClientRects().length > 0;
  const getVideo = () => document.querySelector(`${SELECTORS.player} video`) || document.querySelector('video');

  function isAdShowing() {
    const player = document.querySelector(SELECTORS.player);
    return !!player && SELECTORS.adClasses.some((c) => player.classList.contains(c));
  }

  function canSeekTo(video, time) {
    const ranges = video.seekable;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= time && ranges.end(i) >= time - 0.5) return true;
    }
    return false;
  }

  function startAd(video) {
    ad.active = true;
    ad.since = Date.now();
    ad.fallbacks = 0;
    ad.lastSrc = null;
    ad.seeks = 0;
    ad.lastSeek = 0;
    ad.mutedBefore = video ? video.muted : false;
    ad.rateBefore = video ? video.playbackRate : 1;
    ipcRenderer.sendToHost('ytm:ad-skipped');
  }

  function endAd(video) {
    ad.active = false;
    if (!video) return;
    video.muted = ad.mutedBefore;
    video.playbackRate = ad.rateBefore;
  }

  function nextThenBack() {
    const next = document.querySelector(SELECTORS.next);
    if (!next || next.disabled) return;
    next.click();
    setTimeout(() => {
      const previous = document.querySelector(SELECTORS.previous);
      if (previous && !previous.disabled) previous.click();
    }, BACK_DELAY_MS);
  }

  function handleAd(video) {
    const skip = document.querySelector(SELECTORS.skipButton);
    if (isVisible(skip)) skip.click();

    if (video) {
      const src = video.currentSrc || video.src || '';
      if (src !== ad.lastSrc) {
        ad.lastSrc = src;
        ad.since = Date.now();
        ad.seeks = 0;
        ad.lastSeek = 0;
      }
      if (!video.muted) video.muted = true;
      if (video.playbackRate !== AD_RATE) {
        try { video.playbackRate = AD_RATE; } catch (_) { /* no permitido */ }
      }
      const now = Date.now();
      if (Number.isFinite(video.duration) && video.duration > 0 &&
          video.currentTime < video.duration - 0.5 &&
          ad.seeks < MAX_SEEKS && now - ad.lastSeek > SEEK_GAP_MS &&
          canSeekTo(video, video.duration)) {
        ad.seeks += 1;
        ad.lastSeek = now;
        video.currentTime = video.duration;
      }
    }

    if (settings.fallback && ad.fallbacks < MAX_FALLBACKS &&
        Date.now() - ad.since > FALLBACK_AFTER_MS) {
      ad.fallbacks += 1;
      ad.since = Date.now();
      nextThenBack();
    }
  }

  function tick() {
    const video = getVideo();
    if (!settings.enabled) {
      if (ad.active) endAd(video);
      applyVolume(video);
      return;
    }
    const showing = isAdShowing();
    if (!showing) applyVolume(video);
    if (showing && !ad.active) startAd(video);
    if (showing) handleAd(video);
    if (!showing && ad.active) endAd(video);
  }

  function applySettings(values) {
    if ('enabled' in values) settings.enabled = !!values.enabled;
    if ('fallback' in values) settings.fallback = !!values.fallback;
    document.documentElement.classList.toggle('ytm-ad-skipper-on', settings.enabled);
  }

  // ---- "Sonando ahora" para la barra de Pupitre ----
  let lastNow = '';
  function reportNow() {
    const video = getVideo();
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    const titleEl = document.querySelector(SELECTORS.title) || document.querySelector('ytd-watch-metadata h1');
    const bylineEl = document.querySelector(SELECTORS.byline) || document.querySelector('ytd-watch-metadata ytd-channel-name a');
    const artEl = document.querySelector(SELECTORS.art);
    let artwork = '';
    if (md && md.artwork && md.artwork.length) artwork = md.artwork[md.artwork.length - 1].src;
    else if (artEl && artEl.src) artwork = artEl.src;
    const data = {
      title: (md && md.title) || (titleEl && titleEl.textContent.trim()) || '',
      artist: (md && md.artist) || (bylineEl && bylineEl.textContent.split('•')[0].trim()) || '',
      artwork,
      playing: !!video && !video.paused && !ad.active,
      ad: ad.active,
      onMusic: isYtm(),
      // Durante un anuncio el silencio lo pone el saltador: no es tu volumen.
      volume: video && !ad.active && !isAdShowing() ? Math.round((video.muted ? 0 : video.volume) * 100) / 100 : null,
      position: video && Number.isFinite(video.currentTime) ? Math.floor(video.currentTime) : 0,
      duration: video && Number.isFinite(video.duration) ? Math.floor(video.duration) : 0,
    };
    const sig = JSON.stringify(data);
    if (sig !== lastNow) {
      lastNow = sig;
      ipcRenderer.sendToHost('ytm:now', data);
    }
  }

  // ---- Controles ----
  // Anterior / pausa / siguiente / volumen se ejecutan desde Pupitre dentro
  // de la página (music.js → PLAYER_JS), donde está la API del reproductor.
  // Aquí solo queda el reporte inmediato tras cada botón.
  const isYtm = () => location.hostname === 'music.youtube.com';
  function applyVolume() { /* el volumen lo maneja music.js */ }

  function control(cmd) {
    if (cmd === 'report') {
      setTimeout(reportNow, 150);
      setTimeout(reportNow, 600);
    }
  }

  ipcRenderer.on('ytm:settings', (_e, values) => {
    applySettings(values || {});
    tick();
  });
  ipcRenderer.on('ytm:control', (_e, cmd) => control(cmd));

  function boot() {
    // Oculta el aviso de "Obtén Music Premium" mientras el saltador está activo.
    const style = document.createElement('style');
    style.textContent = 'html.ytm-ad-skipper-on ytmusic-mealbar-promo-renderer{display:none!important}';
    (document.head || document.documentElement).appendChild(style);
    applySettings(settings);
    new MutationObserver(tick).observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    setInterval(tick, TICK_MS);
    setInterval(reportNow, 1000);
    tick();
    ipcRenderer.sendToHost('ytm:ready');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
