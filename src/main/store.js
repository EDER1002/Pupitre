'use strict';
/*
 * Estado de Pupitre: columnas, tareas y ajustes.
 * Se guarda como JSON en ~/.config/Pupitre/datos.json (escritura atómica).
 * Las imágenes viven en ~/.config/Pupitre/imagenes/.
 */
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { uid, isoDate, addDays, debounce, clone } = require('./util');

const SCHEMA = 1;
const PRIORITIES = ['baja', 'media', 'alta'];

const DEFAULT_SETTINGS = {
  name: '',
  theme: 'system', // system | light | dark (solo en el estilo Clásico)
  skin: 'clasico', // clasico | cromo | codigo | ejecutivo
  effects3d: true,
  volume: null,
  reduceMotion: false,
  claudeModel: 'claude-sonnet-5-5',
  aiProvider: 'claude', // claude | nvidia
  nvidiaModel: 'meta/llama-3.3-70b-instruct',
  vaultPath: '',
  syncTasksToVault: true,
  tasksFolder: 'Pupitre/Tareas',
  attachmentsFolder: 'Pupitre/Adjuntos',
  notesFolder: 'Pupitre/Notas',
  musicOpen: true,
  musicWidth: 400,
  adSkip: true,
  adSkipFallback: true,
  adsSkipped: 0,
  reminderMinutes: 30,
  eventMinutes: 60,
  examplesBanner: true,
};

const DEFAULT_COLUMNS = [
  { id: 'todo', name: 'Por hacer', done: false },
  { id: 'doing', name: 'En curso', done: false },
  { id: 'done', name: 'Hecho', done: true },
];

function exampleTasks() {
  const today = isoDate();
  const now = Date.now();
  const base = (o, i) => ({
    id: uid('t'),
    description: '',
    priority: 'media',
    due: null,
    dueTime: null,
    tags: [],
    images: [],
    checklist: [],
    calendarEventId: null,
    notePath: null,
    example: true,
    createdAt: now - i * 60000,
    updatedAt: now - i * 60000,
    completedAt: null,
    ...o,
  });
  return [
    base({
      title: 'Diseñar la pantalla de inicio',
      column: 'doing',
      order: 0,
      priority: 'alta',
      due: addDays(today, 2),
      tags: ['Diseño'],
      images: ['ejemplo-boceto.png'],
      description: 'Boceto de la vista principal. Revisar contraste en modo oscuro.',
      checklist: [
        { id: uid('c'), text: 'Wireframe en papel', done: true },
        { id: uid('c'), text: 'Paleta de colores', done: false },
        { id: uid('c'), text: 'Prototipo navegable', done: false },
      ],
    }, 0),
    base({
      title: 'Estudiar mapas de Karnaugh para el parcial',
      column: 'todo',
      order: 0,
      priority: 'alta',
      due: addDays(today, 4),
      dueTime: '16:00',
      tags: ['Universidad'],
      description: 'Repasar simplificación con 3 y 4 variables y los casos con "no importa".',
    }, 1),
    base({
      title: 'Leer sobre redes neuronales',
      column: 'todo',
      order: 1,
      tags: ['Machine learning'],
      images: ['ejemplo-red.png'],
      description: 'Capas, pesos y función de activación. Hacer un resumen corto.',
    }, 2),
    base({
      title: 'Elegir mi bóveda de Obsidian',
      column: 'todo',
      order: 2,
      priority: 'baja',
      tags: ['Pupitre'],
      description: 'Ajustes → Obsidian → Elegir carpeta. Tus tareas aparecerán como notas en la carpeta Pupitre/Tareas.',
    }, 3),
    base({
      title: 'Conectar Google Calendar',
      column: 'todo',
      order: 3,
      tags: ['Pupitre'],
      description: 'Ajustes → Google Calendar. La guía paso a paso está en el README.',
    }, 4),
    base({
      title: 'Entregar informe de laboratorio',
      column: 'done',
      order: 0,
      due: addDays(today, -1),
      tags: ['Universidad'],
      completedAt: now - 3600000,
    }, 5),
  ];
}

function normalizeTask(t, columns) {
  const colIds = columns.map((c) => c.id);
  const out = {
    id: t.id || uid('t'),
    title: String(t.title ?? '').slice(0, 300),
    description: String(t.description ?? '').slice(0, 20000),
    column: colIds.includes(t.column) ? t.column : colIds[0],
    order: Number.isFinite(t.order) ? t.order : 0,
    priority: PRIORITIES.includes(t.priority) ? t.priority : 'media',
    due: /^\d{4}-\d{2}-\d{2}$/.test(t.due || '') ? t.due : null,
    dueTime: /^\d{2}:\d{2}$/.test(t.dueTime || '') ? t.dueTime : null,
    tags: Array.isArray(t.tags) ? [...new Set(t.tags.map((x) => String(x).trim()).filter(Boolean))].slice(0, 12) : [],
    images: Array.isArray(t.images) ? t.images.filter((x) => /^[\w.-]+$/.test(x)).slice(0, 24) : [],
    checklist: Array.isArray(t.checklist)
      ? t.checklist
          .filter((c) => c && String(c.text || '').trim())
          .map((c) => ({ id: c.id || uid('c'), text: String(c.text).slice(0, 500), done: !!c.done }))
      : [],
    calendarEventId: t.calendarEventId || null,
    notePath: t.notePath || null,
    example: !!t.example,
    createdAt: t.createdAt || Date.now(),
    updatedAt: t.updatedAt || Date.now(),
    completedAt: t.completedAt || null,
  };
  if (!out.due) out.dueTime = null;
  return out;
}

class Store extends EventEmitter {
  constructor(dir) {
    super();
    this.dir = dir;
    this.file = path.join(dir, 'datos.json');
    this.imagesDir = path.join(dir, 'imagenes');
    fs.mkdirSync(this.imagesDir, { recursive: true });
    this.state = null;
    this._save = debounce(() => this._write(), 250);
  }

  load(samplesDir) {
    let data = null;
    try {
      data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') {
        // Archivo dañado: se guarda una copia para no perder nada.
        try {
          fs.copyFileSync(this.file, `${this.file}.danado-${Date.now()}`);
        } catch { /* nada que copiar */ }
      }
    }
    if (!data) {
      data = { schema: SCHEMA, columns: DEFAULT_COLUMNS, tasks: exampleTasks(), settings: {} };
      // Copia las imágenes de ejemplo.
      if (samplesDir) {
        for (const f of ['ejemplo-boceto.png', 'ejemplo-red.png']) {
          try {
            fs.copyFileSync(path.join(samplesDir, f), path.join(this.imagesDir, f));
          } catch { /* sin imagen de ejemplo */ }
        }
      }
      this.state = this._normalize(data);
      this._write();
    } else {
      this.state = this._normalize(data);
      this._backupDaily();
    }
    return this.getState();
  }

  _normalize(data) {
    const columns = Array.isArray(data.columns) && data.columns.length
      ? data.columns.map((c) => ({ id: String(c.id), name: String(c.name || 'Columna').slice(0, 40), done: !!c.done }))
      : clone(DEFAULT_COLUMNS);
    if (!columns.some((c) => c.done)) columns[columns.length - 1].done = true;
    const tasks = (Array.isArray(data.tasks) ? data.tasks : []).map((t) => normalizeTask(t, columns));
    return {
      schema: SCHEMA,
      columns,
      tasks,
      settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    };
  }

  _write() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.file);
  }

  _backupDaily() {
    const backup = path.join(this.dir, `copia-${isoDate()}.json`);
    if (fs.existsSync(backup)) return;
    try {
      fs.copyFileSync(this.file, backup);
      // Conserva solo las últimas 7 copias.
      const copies = fs.readdirSync(this.dir).filter((f) => /^copia-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
      for (const old of copies.slice(0, -7)) fs.unlinkSync(path.join(this.dir, old));
    } catch { /* la copia es opcional */ }
  }

  flush() {
    this._save.flush();
  }

  getState() {
    return clone(this.state);
  }

  get settings() {
    return this.state.settings;
  }

  _changed(reason, extra = {}) {
    this._save();
    this.emit('change', { reason, ...extra });
  }

  doneColumnId() {
    return (this.state.columns.find((c) => c.done) || this.state.columns[this.state.columns.length - 1]).id;
  }

  getTask(id) {
    return this.state.tasks.find((t) => t.id === id) || null;
  }

  _columnTasks(column, excludeId) {
    return this.state.tasks
      .filter((t) => t.column === column && t.id !== excludeId)
      .sort((a, b) => a.order - b.order);
  }

  /** Crea o actualiza una tarea. Devuelve la tarea guardada. */
  upsertTask(input, { source = 'app' } = {}) {
    const prev = input.id ? this.getTask(input.id) : null;
    // Copia de cómo estaba antes: `prev` se modifica abajo.
    const before = prev ? clone(prev) : null;
    const merged = normalizeTask({ ...(prev || {}), ...input, updatedAt: Date.now() }, this.state.columns);
    if (!prev) {
      // Las tareas nuevas entran arriba de su columna.
      const first = this._columnTasks(merged.column)[0];
      merged.order = first ? first.order - 1 : 0;
      merged.createdAt = Date.now();
      this.state.tasks.push(merged);
    } else {
      if (prev.column !== merged.column) {
        const first = this._columnTasks(merged.column, merged.id)[0];
        merged.order = first ? first.order - 1 : 0;
      }
      Object.assign(prev, merged);
    }
    const saved = this.getTask(merged.id);
    this._completion(saved, before ? before.column : null);
    this._changed('task', { id: saved.id, source });
    this.emit('task-saved', clone(saved), before, source);
    return clone(saved);
  }

  _completion(task, prevColumn) {
    const done = this.doneColumnId();
    if (task.column === done && prevColumn !== done) task.completedAt = Date.now();
    if (task.column !== done) task.completedAt = null;
  }

  moveTask(id, column, index) {
    const task = this.getTask(id);
    if (!task || !this.state.columns.some((c) => c.id === column)) return null;
    const prevColumn = task.column;
    const prev = clone(task);
    const list = this._columnTasks(column, id);
    const i = Math.max(0, Math.min(index, list.length));
    list.splice(i, 0, task);
    task.column = column;
    list.forEach((t, n) => { t.order = n; });
    task.updatedAt = Date.now();
    this._completion(task, prevColumn);
    this._changed('move', { id });
    if (prevColumn !== column) this.emit('task-saved', clone(task), prev, 'app');
    return clone(task);
  }

  deleteTask(id) {
    const i = this.state.tasks.findIndex((t) => t.id === id);
    if (i < 0) return null;
    const [removed] = this.state.tasks.splice(i, 1);
    this._changed('delete', { id });
    this.emit('task-deleted', clone(removed));
    return clone(removed);
  }

  restoreTask(task) {
    if (!task || this.getTask(task.id)) return null;
    const t = normalizeTask(task, this.state.columns);
    this.state.tasks.push(t);
    this._changed('restore', { id: t.id });
    this.emit('task-restored', clone(t));
    return clone(t);
  }

  /** Cambios que llegan desde Obsidian: no se reenvían a la bóveda. */
  applyExternal(id, patch) {
    const task = this.getTask(id);
    if (!task) return null;
    const prevColumn = task.column;
    Object.assign(task, normalizeTask({ ...task, ...patch, updatedAt: Date.now() }, this.state.columns));
    if (prevColumn !== task.column) {
      const first = this._columnTasks(task.column, task.id)[0];
      task.order = first ? first.order - 1 : 0;
    }
    this._completion(task, prevColumn);
    this._changed('external', { id });
    return clone(task);
  }

  /** Guarda la ruta de la nota sin disparar sincronización. */
  setNotePath(id, notePath) {
    const task = this.getTask(id);
    if (!task || task.notePath === notePath) return;
    task.notePath = notePath;
    this._save();
  }

  setCalendarEvent(id, eventId) {
    const task = this.getTask(id);
    if (!task) return null;
    task.calendarEventId = eventId;
    task.updatedAt = Date.now();
    this._changed('task', { id });
    return clone(task);
  }

  deleteExamples() {
    const removed = this.state.tasks.filter((t) => t.example);
    this.state.tasks = this.state.tasks.filter((t) => !t.example);
    this.state.settings.examplesBanner = false;
    this._changed('examples');
    return removed.length;
  }

  saveColumns(columns) {
    const clean = columns
      .map((c) => ({ id: c.id || uid('col'), name: String(c.name || '').trim().slice(0, 40) || 'Columna', done: !!c.done }))
      .slice(0, 8);
    if (!clean.length) return this.getState().columns;
    if (!clean.some((c) => c.done)) clean[clean.length - 1].done = true;
    const ids = clean.map((c) => c.id);
    // Las tareas de columnas borradas pasan a la primera.
    for (const t of this.state.tasks) if (!ids.includes(t.column)) t.column = ids[0];
    this.state.columns = clean;
    this._changed('columns');
    return clone(clean);
  }

  saveSettings(patch) {
    const allowed = Object.keys(DEFAULT_SETTINGS);
    for (const [k, v] of Object.entries(patch || {})) {
      if (allowed.includes(k)) this.state.settings[k] = v;
    }
    this._changed('settings');
    return clone(this.state.settings);
  }

  /** Imágenes que ninguna tarea usa (para limpiar). */
  orphanImages() {
    const used = new Set(this.state.tasks.flatMap((t) => t.images));
    try {
      return fs.readdirSync(this.imagesDir).filter((f) => !used.has(f));
    } catch {
      return [];
    }
  }
}

module.exports = { Store, DEFAULT_SETTINGS };
