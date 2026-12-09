'use strict';
/*
 * Pupitre — proceso principal de Electron.
 * Autor: Eder Rosadas De Oliveira Barrera
 */
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const {
  app, BrowserWindow, ipcMain, protocol, net, session, shell, dialog, nativeTheme, Menu,
} = require('electron');

const { Store } = require('./store');
const { Secrets } = require('./secrets');
const { Obsidian } = require('./obsidian');
const { GoogleCalendar } = require('./calendar');
const { Assistant, MODELS, NVIDIA_MODELS } = require('./assistant');
const { fold, uid, timeZone } = require('./util');

const ROOT = path.join(__dirname, '..', '..');
const RENDERER = path.join(ROOT, 'src', 'renderer');
const SAMPLES = path.join(ROOT, 'assets', 'ejemplos');
const YTM_PRELOAD = path.join(ROOT, 'src', 'preload', 'ytm-preload.js');
const ICON = path.join(ROOT, 'assets', 'icon.png');

const CHROME_UA = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
// Google a veces bloquea el inicio de sesión en apps de escritorio; con este
// agente de usuario la página de login de Google lo trata como Firefox.
const FIREFOX_UA = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const YTM_HOSTS = /(^|\.)(youtube\.com|google\.com|google\.com\.co|googleusercontent\.com|gstatic\.com|ytimg\.com|youtube-nocookie\.com|googlevideo\.com)$/i;

/**
 * Si la URL es de YouTube normal (no de YouTube Music), devuelve la URL
 * equivalente en music.youtube.com. Deja pasar las páginas del inicio de
 * sesión, que necesitan youtube.com un instante.
 */
function toMusicUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!/^(www\.|m\.)?youtube\.com$/i.test(u.hostname)) return null;
  if (/^\/(signin|logout|accounts|ServiceLogin|embed|redirect|account|paid_memberships|premium|t\/|about|howyoutubeworks)/i.test(u.pathname)) return null;
  if (u.pathname === '/results') {
    const q = u.searchParams.get('search_query');
    return q ? `https://music.youtube.com/search?q=${encodeURIComponent(q)}` : 'https://music.youtube.com/';
  }
  if (/^\/(watch|playlist|channel|browse)/.test(u.pathname)) return `https://music.youtube.com${u.pathname}${u.search}`;
  return 'https://music.youtube.com/';
}

app.setName('Pupitre');
// Fechas, horas y corrector en español de Colombia.
app.commandLine.appendSwitch('lang', 'es-CO');
app.userAgentFallback = CHROME_UA;

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'pupitre', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

let win = null;
let store;
let secrets;
let obsidian;
let calendar;
let assistant;
const pendingCalendarDeletes = new Map();

// ---------------------------------------------------------------- utilidades

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function toast(message, kind = 'info') {
  send('toast', { message, kind });
}

let broadcastQueued = false;
function broadcast() {
  if (broadcastQueued) return;
  broadcastQueued = true;
  setImmediate(() => {
    broadcastQueued = false;
    send('state', store.getState());
  });
}

function columnByName(name) {
  const cols = store.state.columns;
  if (!name) return null;
  const f = fold(name);
  return cols.find((c) => fold(c.name) === f) || cols.find((c) => fold(c.name).includes(f) || f.includes(fold(c.name))) || null;
}

function localRange(fromIso, toIso) {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  return [new Date(y1, m1 - 1, d1, 0, 0, 0), new Date(y2, m2 - 1, d2, 23, 59, 59)];
}

// ------------------------------------------------- tareas ↔ Google Calendar

async function addTaskToCalendar(id) {
  const task = store.getTask(id);
  if (!task) throw new Error('La tarea ya no existe.');
  if (!task.due) throw new Error('Ponle una fecha a la tarea para mandarla al calendario.');
  const evt = {
    title: task.title,
    description: task.description,
    date: task.due,
    time: task.dueTime || undefined,
    taskId: task.id,
  };
  const res = task.calendarEventId
    ? await calendar.update(task.calendarEventId, evt).catch(async (err) => {
      if (err.code === 'not_found') return calendar.create(evt);
      throw err;
    })
    : await calendar.create(evt);
  return store.setCalendarEvent(id, res.id);
}

async function removeTaskFromCalendar(id) {
  const task = store.getTask(id);
  if (!task?.calendarEventId) return task;
  await calendar.remove(task.calendarEventId);
  return store.setCalendarEvent(id, null);
}

function onTaskSaved(task, prev, source) {
  if (source !== 'obsidian') obsidian.syncTask(store.getTask(task.id));
  // Si la tarea ya está en el calendario, el evento se mantiene al día.
  if (prev && task.calendarEventId) {
    const changed = ['title', 'due', 'dueTime', 'description'].some((k) => task[k] !== prev[k]);
    if (!changed) return;
    if (!task.due) {
      removeTaskFromCalendar(task.id).catch(() => {});
      return;
    }
    addTaskToCalendar(task.id).catch((err) => toast(`Calendario: ${err.message}`, 'error'));
  }
}

// ------------------------------------------------ herramientas del asistente

function taskForAI(t) {
  const col = store.state.columns.find((c) => c.id === t.column);
  return {
    id: t.id,
    titulo: t.title,
    columna: col?.name,
    prioridad: t.priority,
    fecha: t.due,
    hora: t.dueTime,
    etiquetas: t.tags,
    lista: t.checklist.length ? `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` : undefined,
    descripcion: t.description ? t.description.slice(0, 300) : undefined,
  };
}

const services = {
  status: () => ({ calendar: calendar.status().connected, obsidian: obsidian.enabled() }),
  confirmTool: async (name) => {
    if (!win || win.isDestroyed()) return false;
    const res = await dialog.showMessageBox(win, {
      type: 'warning', title: 'Permiso de asistente', message: '¿Autorizar esta acción de IA?',
      detail: `Herramienta: ${name}. Puede leer o modificar tareas y notas, o enviar un evento a Google si lo solicita. Los resultados locales pueden enviarse al proveedor de IA configurado.`,
      buttons: ['Cancelar', 'Autorizar una vez'], defaultId: 0, cancelId: 0,
    });
    return res.response === 1;
  },
  tools: {
    listar_tareas: ({ columna, texto }) => {
      let list = [...store.state.tasks];
      if (columna) {
        const col = columnByName(columna);
        if (col) list = list.filter((t) => t.column === col.id);
      }
      if (texto) {
        const f = fold(texto);
        list = list.filter((t) => fold(`${t.title} ${t.description} ${t.tags.join(' ')}`).includes(f));
      }
      return { tareas: list.slice(0, 80).map(taskForAI), resumen: `${list.length} tareas` };
    },
    crear_tarea: async (i) => {
      const col = columnByName(i.columna) || store.state.columns[0];
      const task = store.upsertTask({
        title: i.titulo,
        description: i.descripcion || '',
        column: col.id,
        priority: i.prioridad || 'media',
        due: i.fecha || null,
        dueTime: i.hora || null,
        tags: i.etiquetas || [],
        checklist: (i.lista || []).map((text) => ({ text, done: false })),
      }, { source: 'claude' });
      let enlace;
      let aviso;
      if (i.al_calendario && task.due) {
        try {
          await addTaskToCalendar(task.id);
          enlace = true;
        } catch (err) {
          aviso = "La tarea se creó, pero no se pudo agendar. Revisa Google Calendar.";
        }
      }
      return { tarea: taskForAI(store.getTask(task.id)), resumen: task.title, aviso, enlace };
    },
    actualizar_tarea: async (i) => {
      const t = store.getTask(i.id);
      if (!t) return { error: 'No encontré esa tarea. Usa listar_tareas para ver los ids.' };
      const patch = { id: t.id };
      if (i.titulo != null) patch.title = i.titulo;
      if (i.descripcion != null) patch.description = i.descripcion;
      if (i.prioridad) patch.priority = i.prioridad;
      if (i.fecha !== undefined) patch.due = i.fecha;
      if (i.hora !== undefined) patch.dueTime = i.hora;
      if (i.etiquetas) patch.tags = i.etiquetas;
      if (i.columna) {
        const col = columnByName(i.columna);
        if (!col) return { error: `No hay una columna llamada "${i.columna}".` };
        patch.column = col.id;
      }
      const saved = store.upsertTask(patch, { source: 'claude' });
      return { tarea: taskForAI(saved), resumen: saved.title };
    },
    crear_evento: async (i) => {
      await calendar.create({
        title: i.titulo,
        date: i.fecha,
        time: i.hora || undefined,
        minutes: i.duracion_minutos || undefined,
        reminder: Number.isFinite(i.recordatorio_minutos) ? i.recordatorio_minutos : undefined,
        description: i.descripcion || '',
      });
      return { resumen: `${i.titulo} · ${i.fecha}${i.hora ? ` ${i.hora}` : ''}` };
    },
    buscar_notas: async ({ consulta }) => {
      if (!obsidian.enabled()) return { error: 'No hay bóveda de Obsidian conectada.' };
      const res = await obsidian.search(consulta);
      return { notas: res.slice(0, 10).map((n) => ({ ruta: n.rel, titulo: n.name, carpeta: n.folder, fragmento: n.snippet })), resumen: `${res.length} notas` };
    },
    leer_nota: async ({ ruta }) => {
      const n = await obsidian.read(ruta);
      return { ruta: n.rel, titulo: n.name, contenido: n.content.slice(0, 20000), resumen: n.name };
    },
    crear_nota: async ({ titulo, contenido, carpeta }) => {
      const rel = await obsidian.create(titulo, contenido, carpeta);
      return { ruta: rel, resumen: titulo };
    },
  },
};

const musicBounces = [];
/** Lleva el panel a YouTube Music, salvo que esté rebotando en bucle. */
function goMusic(wc, url) {
  const now = Date.now();
  while (musicBounces.length && now - musicBounces[0] > 20000) musicBounces.shift();
  if (musicBounces.length >= 4) {
    if (musicBounces.length === 4) {
      musicBounces.push(now);
      toast('YouTube Music te sigue enviando a YouTube. Prueba con Recargar en el panel o cierra sesión en Ajustes → YouTube Music y vuelve a entrar.', 'error');
    }
    return false;
  }
  musicBounces.push(now);
  setImmediate(() => { if (!wc.isDestroyed()) wc.loadURL(url); });
  return true;
}

// ---------------------------------------------------------------- ventana

function boundsFile() {
  return path.join(app.getPath('userData'), 'ventana.json');
}

function loadBounds() {
  try {
    return JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
  } catch {
    return { width: 1440, height: 900 };
  }
}

function saveBounds() {
  if (!win || win.isDestroyed()) return;
  try {
    fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  } catch { /* opcional */ }
}

function applyTheme() {
  const t = store.settings.theme;
  nativeTheme.themeSource = t === 'light' || t === 'dark' ? t : 'system';
}

function createWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width || 1440,
    height: b.height || 900,
    minWidth: 960,
    minHeight: 620,
    title: 'Pupitre',
    icon: ICON,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111815' : '#eef2ea',
    webPreferences: {
      preload: path.join(ROOT, 'src', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      backgroundThrottling: false,
      spellcheck: true,
    },
  });
  if (b.maximized) win.maximize();
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());
  win.on('close', saveBounds);
  win.on('closed', () => { win = null; });

  // Enlaces externos → navegador del sistema.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('pupitre://')) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });

  // Solo se permite el <webview> de YouTube Music, con su preload.
  win.webContents.on('will-attach-webview', (e, webPreferences, params) => {
    if (!/^https:\/\/music\.youtube\.com\//.test(params.src || '')) {
      e.preventDefault();
      return;
    }
    delete webPreferences.preloadURL;
    webPreferences.preload = YTM_PRELOAD;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    webPreferences.backgroundThrottling = false;
  });
  win.webContents.on('did-attach-webview', (_e, wc) => {
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (e) => {
      const url = e.url;
      let host = '';
      try { host = new URL(url).hostname; } catch { /* url rara */ }
      if (!YTM_HOSTS.test(host)) {
        e.preventDefault();
        if (/^https?:\/\//.test(url)) shell.openExternal(url);
        return;
      }
      const music = toMusicUrl(url);
      if (music && goMusic(wc, music)) e.preventDefault();
    });
    // Después de iniciar sesión, Google a veces deja la página en youtube.com:
    // cualquier llegada a YouTube normal se devuelve a YouTube Music.
    wc.on('will-redirect', (e) => {
      if (!e.isMainFrame) return;
      const music = toMusicUrl(e.url);
      if (music && goMusic(wc, music)) e.preventDefault();
    });
    wc.on('did-navigate', (_e, url) => {
      const music = toMusicUrl(url);
      if (music) goMusic(wc, music);
    });
    wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (!isMainFrame) return;
      const music = toMusicUrl(url);
      if (music) goMusic(wc, music);
    });
    wc.on('did-start-navigation', (details) => {
      if (!details.isMainFrame) return;
      let host = '';
      try { host = new URL(details.url).hostname; } catch { /* url rara */ }
      wc.setUserAgent(host === 'accounts.google.com' ? FIREFOX_UA : CHROME_UA);
    });
  });

  win.loadURL('pupitre://app/index.html');
}

function setupYtmSession() {
  const ytm = session.fromPartition('persist:ytm');
  ytm.setUserAgent(CHROME_UA);
  ytm.setPermissionRequestHandler((_wc, perm, cb) => cb(['fullscreen', 'clipboard-sanitized-write'].includes(perm)));
  ytm.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*'] }, (d, cb) => {
    const h = { ...d.requestHeaders, 'User-Agent': FIREFOX_UA };
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    cb({ requestHeaders: h });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(['clipboard-sanitized-write', 'fullscreen'].includes(perm)));
}

function setupProtocol() {
  protocol.handle('pupitre', async (req) => {
    const url = new URL(req.url);
    let rel;
    try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, ''); } catch { return new Response('ruta inválida', { status: 400 }); }
    let file = null;
    if (url.host === 'app') {
      file = path.join(RENDERER, path.normalize(rel));
      if (!file.startsWith(RENDERER + path.sep)) file = null;
    } else if (url.host === 'img') {
      file = path.join(store.imagesDir, path.basename(rel));
    } else if (url.host === 'vault') {
      try { file = obsidian.abs(rel); } catch { file = null; }
    }
    if (!file || !fs.existsSync(file)) return new Response('no encontrado', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function setupMenu() {
  // Menú oculto, solo para que funcionen los atajos de edición y zoom.
  const template = [
    { label: 'Editar', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Ver', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ------------------------------------------------------------------- IPC

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!win || event.sender !== win.webContents) throw new Error('Origen no permitido');
    return fn(...args);
  });
}

function setupIpc() {
  handle('state:get', () => ({
    state: store.getState(),
    info: { version: app.getVersion(), models: MODELS, nvidiaModels: NVIDIA_MODELS, timeZone: timeZone(), dataDir: app.getPath('userData') },
  }));

  handle('task:save', (task) => store.upsertTask(task));
  handle('task:move', (id, column, index) => store.moveTask(id, column, index));
  handle('task:delete', (id) => {
    const removed = store.deleteTask(id);
    if (removed?.calendarEventId) {
      // Se espera unos segundos por si deshaces.
      const timer = setTimeout(() => {
        pendingCalendarDeletes.delete(id);
        calendar.remove(removed.calendarEventId).catch(() => {});
      }, 8000);
      pendingCalendarDeletes.set(id, timer);
    }
    return removed;
  });
  handle('task:restore', (task) => {
    const timer = pendingCalendarDeletes.get(task?.id);
    if (timer) {
      clearTimeout(timer);
      pendingCalendarDeletes.delete(task.id);
    }
    const restored = store.restoreTask(task);
    if (restored) obsidian.syncTask(store.getTask(restored.id));
    return restored;
  });
  handle('task:calendar', async (id, on) => (on ? addTaskToCalendar(id) : removeTaskFromCalendar(id)));
  handle('columns:save', (cols) => {
    const saved = store.saveColumns(cols);
    obsidian.fullSync();
    return saved;
  });
  handle('examples:delete', () => store.deleteExamples());

  handle('settings:save', async (patch) => {
    const before = { ...store.settings };
    if (patch.vaultPath !== undefined && patch.vaultPath !== before.vaultPath) obsidian.resetForNewVault();
    const saved = store.saveSettings(patch);
    if (patch.theme !== undefined) applyTheme();
    if ((patch.aiProvider !== undefined && patch.aiProvider !== before.aiProvider)
      || (patch.nvidiaModel !== undefined && patch.nvidiaModel !== before.nvidiaModel)) assistant.reset();
    const vaultKeys = ['vaultPath', 'syncTasksToVault', 'tasksFolder', 'attachmentsFolder'];
    if (vaultKeys.some((k) => patch[k] !== undefined && patch[k] !== before[k])) await obsidian.start();
    return saved;
  });

  handle('images:save', ({ type, bytes }) => {
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/bmp': 'bmp' }[type];
    if (!ext) throw new Error('Formato de imagen no soportado (usa PNG, JPG, GIF o WebP).');
    const buf = Buffer.from(bytes);
    if (buf.length > 25 * 1024 * 1024) throw new Error('La imagen pesa más de 25 MB.');
    const name = `${uid('img')}.${ext}`;
    fs.writeFileSync(path.join(store.imagesDir, name), buf);
    return name;
  });

  handle('secrets:status', () => ({
    claude: assistant.hasKey('claude'),
    ai: assistant.status(),
    google: calendar.status(),
    encrypted: secrets.status().encrypted,
  }));

  handle('claude:setKey', (key) => {
    assistant.setKey(key);
    return assistant.hasKey();
  });
  handle('claude:test', () => assistant.test());
  handle('ai:setKey', (provider, key) => {
    assistant.setKey(key, provider === 'nvidia' ? 'nvidia' : 'claude');
    return assistant.status();
  });
  handle('ai:test', (provider) => assistant.test(provider === 'nvidia' ? 'nvidia' : provider === 'claude' ? 'claude' : undefined));
  handle('ai:models', () => assistant.listNvidiaModels());
  handle('claude:send', async (text) => {
    if (!assistant.hasKey()) {
      await assistant.send(text, (evt) => send('claude:event', evt));
      return true;
    }
    if (!win || win.isDestroyed()) return false;
    const provider = assistant.provider();
    const res = await dialog.showMessageBox(win, {
      type: 'warning', title: 'Envío a proveedor de IA', message: '¿Enviar conversación al proveedor externo?',
      detail: `Proveedor: ${provider === 'nvidia' ? 'NVIDIA' : 'Anthropic'}. Se enviará el mensaje y el historial de esta conversación. No incluyas credenciales ni datos de Google Calendar. Puedes iniciar una conversación nueva para limpiar el historial local.`,
      buttons: ['Cancelar', 'Enviar'], defaultId: 0, cancelId: 0,
    });
    if (res.response !== 1 || assistant.provider() !== provider) {
      send('claude:event', { type: 'error', message: 'Envío cancelado.' });
      return false;
    }
    await assistant.send(text, (evt) => send('claude:event', evt));
    return true;
  });
  handle('claude:stop', () => assistant.stop());
  handle('claude:reset', () => assistant.reset());

  handle('google:setClient', (id, secret) => calendar.setClient(id, secret));
  handle('google:connect', () => calendar.connect());
  handle('google:cancel', () => calendar.cancelConnect());
  handle('google:disconnect', () => calendar.disconnect());
  handle('calendar:list', (from, to) => {
    const [a, b] = localRange(from, to);
    return calendar.list(a, b);
  });
  handle('calendar:create', (evt) => calendar.create(evt));
  handle('calendar:delete', (id) => calendar.remove(id));

  handle('vault:pick', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Elige la carpeta de tu bóveda de Obsidian',
      properties: ['openDirectory'],
      defaultPath: store.settings.vaultPath || app.getPath('home'),
    });
    return res.canceled ? null : res.filePaths[0];
  });
  handle('vault:status', () => obsidian.status());
  handle('vault:sync', async () => {
    await obsidian.reconcile();
    obsidian.fullSync();
    await obsidian.refreshIndex(true);
    return obsidian.status();
  });
  handle('notes:search', (q) => obsidian.search(q));
  handle('notes:read', (rel) => obsidian.read(rel));
  handle('notes:resolve', (target) => obsidian.resolve(target));
  handle('notes:create', (title, content) => obsidian.create(title, content));
  handle('notes:open', (rel) => obsidian.openInObsidian(rel));

  handle('open:external', (url) => {
    if (/^(https?:|obsidian:)/.test(url)) return shell.openExternal(url);
    return false;
  });
  handle('ytm:logout', async () => {
    await session.fromPartition('persist:ytm').clearStorageData();
    return true;
  });
}

// ------------------------------------------------------------------ arranque

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(async () => {
  const dir = app.getPath('userData');
  store = new Store(dir);
  store.load(SAMPLES);
  secrets = new Secrets(dir);
  secrets.load();
  obsidian = new Obsidian(store);
  calendar = new GoogleCalendar(secrets, store);
  assistant = new Assistant({ secrets, store, services });

  store.on('change', broadcast);
  store.on('task-saved', onTaskSaved);
  store.on('task-deleted', (t) => obsidian.trashTask(t));
  obsidian.on('external-change', (t) => toast(`Actualizada desde Obsidian: ${t.title}`));
  obsidian.on('external-new', (t) => toast(`Nueva tarea desde Obsidian: ${t.title}`));
  obsidian.on('external-delete', (t) => {
    store.deleteTask(t.id);
    toast(`Borrada en Obsidian: ${t.title}`);
  });
  obsidian.on('error', (msg) => toast(msg, 'error'));

  applyTheme();
  setupProtocol();
  setupYtmSession();
  setupMenu();
  setupIpc();
  createWindow();
  obsidian.start().catch((err) => toast(`Obsidian: ${err.message}`, 'error'));

  // Limpia imágenes huérfanas con más de un día.
  setTimeout(() => {
    for (const f of store.orphanImages()) {
      const p = path.join(store.imagesDir, f);
      try {
        if (Date.now() - fs.statSync(p).mtimeMs > 86400000) fs.unlinkSync(p);
      } catch { /* nada */ }
    }
  }, 15000);
});

app.on('before-quit', () => {
  saveBounds();
  if (store) store.flush();
  if (obsidian) obsidian.stop();
});

app.on('window-all-closed', () => app.quit());
