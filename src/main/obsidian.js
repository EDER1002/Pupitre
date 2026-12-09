'use strict';
/*
 * Conexión con Obsidian. Una bóveda de Obsidian es una carpeta de archivos
 * .md, así que no hace falta ningún plugin:
 *  - Cada tarea se escribe como nota en <bóveda>/Pupitre/Tareas con el formato
 *    "- [ ] tarea 📅 fecha" que entiende el plugin Tasks.
 *  - Si marcas o editas esa nota en Obsidian, el cambio vuelve a la app.
 *  - Se pueden buscar, leer y crear notas de toda la bóveda.
 */
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { shell } = require('electron');
const { debounce, fold } = require('./util');

const PRIORITY_EMOJI = { alta: '⏫', media: '', baja: '🔽' };
const TASK_META = /\s*(?:📅|⏳|🛫|✅|➕|⏫|🔼|🔽|🔺|⏬)\s*(?:\d{4}-\d{2}-\d{2})?/gu;
const MAX_NOTE_BYTES = 512 * 1024;
const MAX_FILES = 8000;

function safeName(title) {
  const s = String(title || 'Tarea sin título')
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return s || 'Tarea sin título';
}

function yamlStr(v) {
  return JSON.stringify(String(v));
}

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { fm: {}, body: text };
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-zÀ-ÿ_][\wÀ-ÿ-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^".*"$/.test(v)) {
      try { v = JSON.parse(v); } catch { v = v.slice(1, -1); }
    } else if (/^'.*'$/.test(v)) {
      v = v.slice(1, -1);
    }
    fm[kv[1]] = v;
  }
  return { fm, body: text.slice(m[0].length) };
}

/** Lee una nota de tarea y devuelve sus partes. */
function parseTaskNote(text) {
  const { fm, body } = parseFrontmatter(text);
  const lines = body.split(/\r?\n/);
  let main = null;
  let mainIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    const mm = /^\s*[-*] \[( |x|X)\] (.*)$/.exec(lines[i]);
    if (mm) {
      main = { done: mm[1] !== ' ', raw: mm[2] };
      mainIdx = i;
      break;
    }
  }
  let title = null;
  let due;
  if (main) {
    const dueMatch = /📅\s*(\d{4}-\d{2}-\d{2})/u.exec(main.raw);
    due = dueMatch ? dueMatch[1] : null;
    title = main.raw.replace(TASK_META, '').trim();
  }
  // Descripción: lo que va entre la línea principal y el primer "## ".
  const descLines = [];
  let i = mainIdx + 1;
  for (; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    descLines.push(lines[i]);
  }
  const description = mainIdx >= 0 ? descLines.join('\n').trim() : null;
  // Sección "## Lista".
  let checklist = null;
  const listIdx = lines.findIndex((l) => /^##\s+Lista\s*$/i.test(l));
  if (listIdx >= 0) {
    checklist = [];
    for (let j = listIdx + 1; j < lines.length; j++) {
      if (/^##\s/.test(lines[j])) break;
      const cm = /^\s*[-*] \[( |x|X)\] (.+)$/.exec(lines[j]);
      if (cm) checklist.push({ text: cm[2].trim(), done: cm[1] !== ' ' });
    }
  }
  return { fm, main, title, due, description, checklist };
}

class Obsidian extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.written = new Map(); // ruta absoluta → contenido que escribió la app
    this.knownNotes = new Set(); // notas de tareas vistas en esta sesión
    this.recentWrites = new Map(); // id de tarea → momento de la última escritura
    this.watcher = null;
    this.files = new Map(); // ruta relativa → { mtime, size, text? }
    this.indexedAt = 0;
    this._reconcileSoon = debounce(() => this.reconcile().catch(() => {}), 700);
  }

  get vault() {
    return this.store.settings.vaultPath || '';
  }

  get syncOn() {
    return !!this.store.settings.syncTasksToVault;
  }

  enabled() {
    try {
      return !!this.vault && fs.statSync(this.vault).isDirectory();
    } catch {
      return false;
    }
  }

  status() {
    const ok = this.enabled();
    return {
      vaultPath: this.vault,
      name: this.vault ? path.basename(this.vault) : '',
      exists: ok,
      isObsidian: ok && fs.existsSync(path.join(this.vault, '.obsidian')),
      syncing: ok && this.syncOn,
      notes: [...this.files.keys()].filter((r) => r.endsWith('.md')).length,
    };
  }

  abs(rel) {
    if (!this.enabled()) throw new Error('Bóveda no configurada');
    const root = path.resolve(this.vault);
    const p = path.resolve(root, rel);
    if (p !== root && !p.startsWith(root + path.sep)) throw new Error('Ruta fuera de la bóveda');
    // Refuse symlinks below the vault root, including existing parent directories.
    let current = root;
    for (const part of path.relative(root, p).split(path.sep).filter(Boolean)) {
      current = path.join(current, part);
      try {
        if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Enlace simbólico no permitido');
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    return p;
  }

  rel(abs) {
    return path.relative(path.resolve(this.vault), abs).split(path.sep).join('/');
  }

  tasksDir() {
    return this.abs(this.store.settings.tasksFolder || 'Pupitre/Tareas');
  }

  attachDir() {
    return this.abs(this.store.settings.attachmentsFolder || 'Pupitre/Adjuntos');
  }

  // ---------- ciclo de vida ----------

  async start() {
    this.stop();
    if (!this.enabled()) return;
    this.indexedAt = 0;
    if (this.syncOn) {
      fs.mkdirSync(this.tasksDir(), { recursive: true });
      await this.reconcile({ startup: true });
      this.fullSync();
      try {
        this.watcher = fs.watch(this.tasksDir(), () => this._reconcileSoon());
        this.watcher.on('error', () => {});
      } catch { /* sin vigilancia de cambios */ }
    }
    this.refreshIndex(true).catch(() => {});
  }

  stop() {
    if (this.watcher) {
      try { this.watcher.close(); } catch { /* ya cerrado */ }
    }
    this.watcher = null;
  }

  /** Al cambiar de bóveda las rutas viejas ya no valen. */
  resetForNewVault() {
    this.stop();
    this.written.clear();
    this.knownNotes.clear();
    this.files.clear();
    for (const t of this.store.state.tasks) this.store.setNotePath(t.id, null);
  }

  // ---------- tareas → notas ----------

  renderNote(task) {
    const s = this.store.state;
    const col = s.columns.find((c) => c.id === task.column);
    const done = !!col?.done;
    const tags = ['pupitre', ...task.tags.map((t) => fold(t).replace(/[^\w/-]+/g, '-').replace(/^-|-$/g, ''))].filter(Boolean);
    const fm = [
      '---',
      `id: ${yamlStr(task.id)}`,
      `estado: ${yamlStr(col ? col.name : '')}`,
      `prioridad: ${yamlStr(task.priority)}`,
    ];
    if (task.due) fm.push(`fecha: ${task.due}`);
    if (task.dueTime) fm.push(`hora: ${yamlStr(task.dueTime)}`);
    if (task.tags.length) fm.push(`etiquetas: [${task.tags.map(yamlStr).join(', ')}]`);
    fm.push(`tags: [${[...new Set(tags)].map(yamlStr).join(', ')}]`);
    fm.push(`creada: ${new Date(task.createdAt).toISOString()}`);
    fm.push('origen: "Pupitre"');
    fm.push('---');

    let main = `- [${done ? 'x' : ' '}] ${task.title.replace(/\r?\n/g, ' ') || 'Tarea sin título'}`;
    if (PRIORITY_EMOJI[task.priority]) main += ` ${PRIORITY_EMOJI[task.priority]}`;
    if (task.due) main += ` 📅 ${task.due}`;
    if (done && task.completedAt) {
      const d = new Date(task.completedAt);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      main += ` ✅ ${iso}`;
    }

    const out = [...fm, '', main, ''];
    if (task.description.trim()) out.push(task.description.trim(), '');
    if (task.checklist.length) {
      out.push('## Lista');
      for (const c of task.checklist) out.push(`- [${c.done ? 'x' : ' '}] ${c.text}`);
      out.push('');
    }
    if (task.images.length) {
      out.push('## Imágenes');
      for (const img of task.images) out.push(`![[${img}]]`);
      out.push('');
    }
    return out.join('\n');
  }

  _readId(abs) {
    try {
      const head = fs.readFileSync(abs, 'utf8').slice(0, 600);
      return parseFrontmatter(head).fm.id || null;
    } catch {
      return null;
    }
  }

  _targetPath(task) {
    const dir = this.tasksDir();
    const base = safeName(task.title);
    for (let n = 1; n < 50; n++) {
      const name = n === 1 ? `${base}.md` : `${base} (${n}).md`;
      const abs = path.join(dir, name);
      if (!fs.existsSync(abs)) return abs;
      const owner = this._readId(abs);
      if (!owner || owner === task.id) return abs;
    }
    return path.join(dir, `${base} ${task.id}.md`);
  }

  _write(abs, content) {
    this.written.set(abs, content);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }

  syncTask(task) {
    if (!this.enabled() || !this.syncOn || !task || task.example) return;
    try {
      const desired = this._targetPath(task);
      const current = task.notePath ? this.abs(task.notePath) : null;
      if (current && current !== desired && fs.existsSync(current)) {
        fs.mkdirSync(path.dirname(desired), { recursive: true });
        fs.renameSync(current, desired);
      }
      const content = this.renderNote(task);
      let existing = null;
      try { existing = fs.readFileSync(desired, 'utf8'); } catch { /* nota nueva */ }
      if (existing !== content) this._write(desired, content);
      else this.written.set(desired, content);
      const rel = this.rel(desired);
      this.knownNotes.add(rel);
      this.recentWrites.set(task.id, Date.now());
      this.store.setNotePath(task.id, rel);
      this._copyImages(task);
    } catch (err) {
      this.emit('error', `No pude escribir la nota de "${task.title}": ${err.message}`);
    }
  }

  _copyImages(task) {
    if (!task.images.length) return;
    const dir = this.attachDir();
    fs.mkdirSync(dir, { recursive: true });
    for (const img of task.images) {
      const src = path.join(this.store.imagesDir, img);
      const dst = path.join(dir, img);
      if (!fs.existsSync(dst) && fs.existsSync(src)) {
        try { fs.copyFileSync(src, dst); } catch { /* imagen no copiada */ }
      }
    }
  }

  fullSync() {
    if (!this.enabled() || !this.syncOn) return;
    for (const t of this.store.state.tasks) if (!t.example) this.syncTask(t);
  }

  /** Mueve la nota a la papelera de Obsidian (.trash) en vez de borrarla. */
  trashTask(task) {
    if (!this.enabled() || !task?.notePath) return;
    try {
      const abs = this.abs(task.notePath);
      if (!fs.existsSync(abs)) return;
      const trash = this.abs('.trash');
      fs.mkdirSync(trash, { recursive: true });
      let dst = path.join(trash, path.basename(abs));
      if (fs.existsSync(dst)) dst = path.join(trash, `${path.basename(abs, '.md')} ${Date.now()}.md`);
      fs.renameSync(abs, dst);
      this.written.delete(abs);
      this.knownNotes.delete(task.notePath);
    } catch { /* la nota ya no estaba */ }
  }

  // ---------- notas → tareas ----------

  async reconcile({ startup = false } = {}) {
    if (!this.enabled() || !this.syncOn) return;
    const dir = this.tasksDir();
    let names = [];
    try {
      names = fs.readdirSync(dir).filter((n) => n.endsWith('.md'));
    } catch {
      return;
    }
    const s = this.store.state;
    const doneId = this.store.doneColumnId();
    const firstOpen = (s.columns.find((c) => !c.done) || s.columns[0]).id;
    const seenIds = new Set();

    for (const name of names) {
      const abs = path.join(dir, name);
      let content;
      let mtime;
      try {
        content = fs.readFileSync(abs, 'utf8');
        mtime = fs.statSync(abs).mtimeMs;
      } catch {
        continue;
      }
      const rel = this.rel(abs);
      const parsed = parseTaskNote(content);
      const id = parsed.fm.id;
      if (id) seenIds.add(id);
      this.knownNotes.add(rel);
      if (this.written.get(abs) === content) continue; // la escribió la app

      const task = id ? this.store.getTask(id) : null;
      if (task) {
        if (startup && mtime <= task.updatedAt + 1000) continue; // la app es más nueva
        const patch = {};
        if (parsed.title && parsed.title !== task.title) patch.title = parsed.title;
        if (parsed.description != null && parsed.description !== task.description.trim()) patch.description = parsed.description;
        if (parsed.due !== undefined && parsed.due !== task.due) patch.due = parsed.due;
        if (parsed.checklist) {
          const oldSig = JSON.stringify(task.checklist.map((c) => [c.text, c.done]));
          const newSig = JSON.stringify(parsed.checklist.map((c) => [c.text, c.done]));
          if (oldSig !== newSig) {
            patch.checklist = parsed.checklist.map((c) => {
              const prev = task.checklist.find((p) => p.text === c.text);
              return { id: prev?.id, text: c.text, done: c.done };
            });
          }
        }
        if (parsed.main) {
          const wasDone = task.column === doneId;
          const estCol = s.columns.find((c) => fold(c.name) === fold(parsed.fm.estado));
          let column = task.column;
          if (parsed.main.done !== wasDone) {
            column = parsed.main.done ? doneId : (estCol && !estCol.done ? estCol.id : firstOpen);
          } else if (estCol && estCol.id !== task.column) {
            column = estCol.id;
          }
          if (column !== task.column) patch.column = column;
        }
        if (task.notePath !== rel) this.store.setNotePath(task.id, rel);
        if (Object.keys(patch).length) {
          const updated = this.store.applyExternal(task.id, patch);
          this.emit('external-change', updated);
          // Reescribe con el formato de la app (sin volver a disparar cambios).
          this.syncTask(updated);
        }
      } else if (!id || !this.store.getTask(id)) {
        // Nota nueva creada a mano en la carpeta de tareas: se adopta.
        if (!parsed.main && !content.trim()) continue;
        const title = parsed.title || path.basename(name, '.md');
        const created = this.store.upsertTask({
          title,
          description: parsed.description || (parsed.main ? '' : content.trim().slice(0, 4000)),
          due: parsed.due || null,
          column: parsed.main?.done ? doneId : firstOpen,
          checklist: parsed.checklist || [],
        }, { source: 'obsidian' });
        this.store.setNotePath(created.id, rel);
        this.emit('external-new', created);
        this.syncTask(this.store.getTask(created.id));
      }
    }

    // Notas de tareas borradas en Obsidian → la tarea también se borra.
    if (!startup) {
      for (const t of [...s.tasks]) {
        if (!t.notePath || t.example || seenIds.has(t.id)) continue;
        if (!this.knownNotes.has(t.notePath)) continue;
        if (Date.now() - (this.recentWrites.get(t.id) || 0) < 4000) continue;
        let exists = false;
        try { exists = fs.existsSync(this.abs(t.notePath)); } catch { /* ruta inválida */ }
        if (!exists) {
          this.knownNotes.delete(t.notePath);
          this.emit('external-delete', t);
        }
      }
    }
  }

  // ---------- índice y búsqueda de notas ----------

  async refreshIndex(force = false) {
    if (!this.enabled()) return;
    if (!force && Date.now() - this.indexedAt < 5000) return;
    this.indexedAt = Date.now();
    const root = path.resolve(this.vault);
    const seen = new Set();
    const stack = [root];
    let count = 0;
    while (stack.length && count < MAX_FILES) {
      const dir = stack.pop();
      let entries;
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (e.name.startsWith('.') || e.name === 'node_modules') continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) {
          stack.push(abs);
          continue;
        }
        if (!e.isFile()) continue;
        count++;
        const rel = this.rel(abs);
        seen.add(rel);
        if (!rel.endsWith('.md')) {
          if (!this.files.has(rel)) this.files.set(rel, { mtime: 0, size: 0 });
          continue;
        }
        let st;
        try { st = await fs.promises.stat(abs); } catch { continue; }
        const prev = this.files.get(rel);
        if (prev && prev.mtime === st.mtimeMs && prev.text != null) continue;
        let text = '';
        if (st.size <= MAX_NOTE_BYTES) {
          try { text = (await fs.promises.readFile(abs, 'utf8')).normalize('NFC'); } catch { /* sin texto */ }
        }
        this.files.set(rel, { mtime: st.mtimeMs, size: st.size, text, folded: fold(text) });
      }
    }
    for (const rel of [...this.files.keys()]) if (!seen.has(rel)) this.files.delete(rel);
  }

  _noteSummary(rel, info) {
    const name = path.posix.basename(rel, '.md');
    const folder = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
    return { rel, name, folder, mtime: info.mtime };
  }

  _snippet(text, folded, tokens) {
    const body = parseFrontmatter(text).body;
    const offset = text.length - body.length;
    let at = -1;
    for (const tk of tokens) {
      const i = folded.indexOf(tk, offset);
      if (i >= 0 && (at < 0 || i < at)) at = i;
    }
    const start = Math.max(offset, at < 0 ? offset : at - 70);
    return text.slice(start, start + 220).replace(/[#>*_`]+/g, '').replace(/\s+/g, ' ').trim();
  }

  async search(query) {
    await this.refreshIndex();
    const q = fold(query).trim();
    const notes = [...this.files.entries()].filter(([rel]) => rel.endsWith('.md'));
    if (!q) {
      return notes
        .sort((a, b) => b[1].mtime - a[1].mtime)
        .slice(0, 40)
        .map(([rel, info]) => ({ ...this._noteSummary(rel, info), snippet: this._snippet(info.text || '', info.folded || '', []) }));
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const results = [];
    for (const [rel, info] of notes) {
      const fname = fold(path.posix.basename(rel, '.md'));
      const ftext = info.folded || '';
      let score = 0;
      let ok = true;
      for (const tk of tokens) {
        const inName = fname.includes(tk);
        let hits = 0;
        let i = ftext.indexOf(tk);
        while (i >= 0 && hits < 10) {
          hits++;
          i = ftext.indexOf(tk, i + tk.length);
        }
        if (!inName && !hits) { ok = false; break; }
        score += (inName ? 25 : 0) + hits;
      }
      if (!ok) continue;
      score += Math.max(0, 5 - (Date.now() - info.mtime) / 8.64e7 / 30);
      results.push({ score, ...this._noteSummary(rel, info), snippet: this._snippet(info.text || '', ftext, tokens) });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, 60);
  }

  async read(rel) {
    if (!this.enabled()) throw new Error('No hay bóveda configurada');
    const abs = this.abs(rel);
    const content = await fs.promises.readFile(abs, 'utf8');
    const st = await fs.promises.stat(abs);
    return { rel: this.rel(abs), name: path.basename(abs, '.md'), content, mtime: st.mtimeMs };
  }

  /** Resuelve [[enlace]] o ![[imagen.png]] a una ruta relativa. */
  async resolve(target) {
    await this.refreshIndex();
    const clean = String(target).split('|')[0].split('#')[0].trim();
    if (!clean) return null;
    const want = fold(clean.endsWith('.md') || /\.[a-z0-9]{2,5}$/i.test(clean) ? clean : `${clean}.md`);
    let best = null;
    for (const rel of this.files.keys()) {
      const f = fold(rel);
      if (f === want) return rel;
      if (f.endsWith('/' + want) || fold(path.posix.basename(rel)) === want) {
        if (!best || rel.length < best.length) best = rel;
      }
    }
    return best;
  }

  async create(title, content, folder) {
    if (!this.enabled()) throw new Error('Primero elige tu bóveda de Obsidian en Ajustes');
    const dir = this.abs(folder || this.store.settings.notesFolder || 'Pupitre/Notas');
    await fs.promises.mkdir(dir, { recursive: true });
    const base = safeName(title || 'Nota nueva');
    let abs = path.join(dir, `${base}.md`);
    for (let n = 2; fs.existsSync(abs) && n < 100; n++) abs = path.join(dir, `${base} (${n}).md`);
    await fs.promises.writeFile(abs, String(content || ''));
    this.indexedAt = 0;
    return this.rel(abs);
  }

  openInObsidian(rel) {
    const abs = this.abs(rel);
    return shell.openExternal(`obsidian://open?path=${encodeURIComponent(abs)}`);
  }
}

module.exports = { Obsidian, parseTaskNote, parseFrontmatter };
