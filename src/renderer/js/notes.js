// Notas de Obsidian: buscar, leer, seguir [[enlaces]] y crear notas.
import { app, on, emit, saveSettings } from './ctx.js';
import {
  $, $$, h, esc, fold, toast, debounce, errMsg, animate, motionOK, tagChip,
} from './ui.js';
import { icon } from './icons.js';
import { renderObsidian } from './md.js';
import { newTask } from './task-modal.js';

let root;
let query = '';
let results = [];
let current = null; // nota abierta
let seq = 0;
let renderedVault = null;

export function mount(el) {
  root = el;
  on('view', (v) => { if (v === 'notes') render(); });
  on('state', () => { if (app.view === 'notes') render(); });
  on('settings', () => { if (app.view === 'notes') render(); });
}

async function chooseVault() {
  const dir = await window.pupitre.vault.pick();
  if (!dir) return;
  await saveSettings({ vaultPath: dir });
  const st = await window.pupitre.vault.status();
  toast(st.isObsidian ? `Bóveda conectada: ${st.name}` : `Carpeta conectada: ${st.name} (no parece una bóveda de Obsidian, pero funciona igual)`, { kind: 'ok', timeout: 5000 });
  render(true);
}

function render(reset = false) {
  const vault = app.state.settings.vaultPath;
  if (!vault) {
    root.innerHTML = `<div class="empty"><div class="empty-inner">
      <div class="art">${icon('obsidian', 34)}</div>
      <h4>Conecta tu bóveda de Obsidian</h4>
      <p>Elige la carpeta de tu bóveda. Podrás buscar y leer tus notas aquí, y cada tarea del tablero se guardará como nota en <b>Pupitre/Tareas</b>.</p>
      <button class="btn btn-primary" id="nvPick">${icon('folder', 16)}Elegir carpeta</button>
    </div></div>`;
    $('#nvPick', root).addEventListener('click', chooseVault);
    return;
  }
  if (!reset && renderedVault === vault && $('.notes', root)) return;
  renderedVault = vault;
  current = null;
  root.innerHTML = `<div class="notes">
    <div class="notes-side">
      <div class="row">
        <label class="search" style="flex:1">${icon('search', 16)}<input id="nvSearch" type="search" placeholder="Buscar en tus notas" autocomplete="off" spellcheck="false"></label>
        <button class="icon-btn" id="nvNew" title="Nueva nota">${icon('plus', 18)}</button>
      </div>
      <div class="note-list" id="nvList"></div>
    </div>
    <div class="reader" id="nvReader"></div>
  </div>`;
  const input = $('#nvSearch', root);
  input.value = query;
  input.addEventListener('input', debounce(() => {
    query = input.value;
    search();
  }, 160));
  $('#nvNew', root).addEventListener('click', () => newNoteForm());
  $('#nvList', root).addEventListener('click', (e) => {
    const row = e.target.closest('.note-row');
    if (row) openNote(row.dataset.rel);
  });
  renderReaderEmpty();
  search();
}

function highlight(text, tokens) {
  if (!tokens.length) return esc(text);
  const f = fold(text);
  const marks = new Array(text.length).fill(false);
  for (const tk of tokens) {
    let i = f.indexOf(tk);
    while (i >= 0) {
      for (let k = i; k < i + tk.length && k < marks.length; k++) marks[k] = true;
      i = f.indexOf(tk, i + tk.length);
    }
  }
  let out = '';
  let open = false;
  for (let i = 0; i < text.length; i++) {
    if (marks[i] && !open) { out += '<mark>'; open = true; }
    if (!marks[i] && open) { out += '</mark>'; open = false; }
    out += esc(text[i]);
  }
  if (open) out += '</mark>';
  return out;
}

async function search() {
  const my = ++seq;
  const list = $('#nvList', root);
  if (!list) return;
  try {
    results = await window.pupitre.notes.search(query);
  } catch (err) {
    list.innerHTML = `<div class="col-empty">${esc(errMsg(err))}</div>`;
    return;
  }
  if (my !== seq) return;
  const tokens = fold(query).trim().split(/\s+/).filter(Boolean);
  if (!results.length) {
    list.innerHTML = `<div class="col-empty">${query ? 'Ninguna nota coincide.' : 'Tu bóveda no tiene notas todavía.'}</div>`;
    return;
  }
  list.innerHTML = (query ? '' : '<p class="section-label" style="margin:0 0 4px 4px">Editadas hace poco</p>') + results.map((n, i) => `
    <button class="note-row ${current?.rel === n.rel ? 'active' : ''}" data-rel="${esc(n.rel)}" style="animation-delay:${Math.min(i, 12) * 20}ms">
      <b>${highlight(n.name, tokens)}</b>
      ${n.folder ? `<span class="folder">${esc(n.folder)}</span>` : ''}
      ${n.snippet ? `<span class="snip">${highlight(n.snippet, tokens)}</span>` : ''}
    </button>`).join('');
}

function renderReaderEmpty() {
  const reader = $('#nvReader', root);
  reader.innerHTML = `<div class="empty"><div class="empty-inner">
    <div class="art">${icon('note', 32)}</div>
    <h4>Elige una nota</h4>
    <p>Busca por título o contenido (sin importar tildes). Los <b>[[enlaces]]</b> se pueden seguir desde aquí.</p>
  </div></div>`;
}

export async function openNote(rel) {
  if (app.view !== 'notes') emit('navigate', 'notes');
  let note;
  try {
    note = await window.pupitre.notes.read(rel);
  } catch (err) {
    toast(errMsg(err), { kind: 'error' });
    return;
  }
  current = note;
  for (const r of $$('.note-row', root)) r.classList.toggle('active', r.dataset.rel === note.rel);
  const reader = $('#nvReader', root);
  const { meta, html } = renderObsidian(note.content);
  const folder = note.rel.includes('/') ? note.rel.slice(0, note.rel.lastIndexOf('/')) : '';
  const tags = meta.find(([k]) => k === 'tags' || k === 'etiquetas');
  reader.innerHTML = `
    <div class="reader-head">
      <h3 title="${esc(note.rel)}">${esc(note.name)}</h3>
      <button class="btn btn-sm btn-ghost" id="nvTask">${icon('board', 15)}Crear tarea</button>
      <button class="btn btn-sm" id="nvOpen">${icon('obsidian', 15)}Abrir en Obsidian</button>
    </div>
    <div class="reader-scroll">
      <div class="note-body">
        <p class="help" style="font:500 11.5px var(--f-mono);color:var(--faint);margin:0 0 6px">${esc(folder || 'raíz de la bóveda')} · editada ${new Date(note.mtime).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
        ${tags ? `<div class="frontmatter">${tags[1].replace(/[[\]"]/g, '').split(',').map((t) => t.trim()).filter(Boolean).map((t) => tagChip(t)).join('')}</div>` : ''}
        ${html || '<p style="color:var(--faint)">Nota vacía.</p>'}
      </div>
    </div>`;
  const body = $('.note-body', reader);
  if (motionOK()) animate(body, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, fill: 'none' });
  $('#nvOpen', reader).addEventListener('click', () => window.pupitre.notes.open(note.rel));
  $('#nvTask', reader).addEventListener('click', () => newTask({ title: note.name, description: `Nota: [[${note.name}]]` }));

  // Imágenes ![[...]] y rutas relativas
  for (const img of $$('img[data-embed]', body)) {
    window.pupitre.notes.resolve(img.dataset.embed).then((r) => {
      if (r) img.src = `pupitre://vault/${r.split('/').map(encodeURIComponent).join('/')}`;
      else img.replaceWith(h(`<span class="chip">${icon('image', 13)}${esc(img.dataset.embed)}</span>`));
    });
  }
  for (const img of $$('img:not([data-embed])', body)) {
    const src = img.getAttribute('src') || '';
    if (src && !/^[a-z]+:/i.test(src)) {
      const rel = decodeURIComponent(folder ? `${folder}/${src}` : src);
      img.src = `pupitre://vault/${rel.split('/').map(encodeURIComponent).join('/')}`;
    }
  }
  // Enlaces
  for (const a of $$('a.wikilink', body)) {
    window.pupitre.notes.resolve(a.dataset.target).then((r) => {
      if (r) a.dataset.rel = r;
      else a.classList.add('missing');
    });
  }
  body.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    if (a.classList.contains('wikilink')) {
      if (a.dataset.rel) openNote(a.dataset.rel);
      else toast(`La nota "${a.dataset.target}" no existe todavía.`);
      return;
    }
    const href = a.getAttribute('href') || '';
    if (/^(https?:|obsidian:)/.test(href)) window.pupitre.openExternal(href);
  });
  // Las casillas de la nota son solo de lectura aquí.
  for (const cb of $$('input[type="checkbox"]', body)) cb.disabled = true;
}

function newNoteForm() {
  const overlay = h(`<div class="overlay" role="dialog" aria-modal="true" aria-label="Nueva nota">
    <form class="panel md">
      <div class="panel-head"><h2>Nueva nota</h2><button type="button" class="icon-btn" data-close>${icon('x', 18)}</button></div>
      <div class="panel-body" style="display:flex;flex-direction:column;gap:14px">
        <label class="field"><span>Título</span><input class="input" id="nnTitle" required placeholder="Ej.: Resumen de compuertas lógicas"></label>
        <label class="field"><span>Contenido (Markdown)</span><textarea class="textarea" id="nnBody" style="min-height:220px;font-family:var(--f-mono);font-size:13px"></textarea></label>
      </div>
      <div class="panel-foot"><span class="grow help" style="font-size:12px;color:var(--faint)">Se guarda en ${esc(app.state.settings.notesFolder)}</span><button class="btn btn-primary" type="submit">${icon('check', 16)}Crear nota</button></div>
    </form>
  </div>`);
  document.getElementById('modalRoot').append(overlay);
  const form = $('form', overlay);
  animate(form, [{ transform: 'translateY(20px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, fill: 'none' });
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    overlay.classList.add('closing');
    setTimeout(() => overlay.remove(), motionOK() ? 200 : 0);
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  $('[data-close]', overlay).addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const rel = await window.pupitre.notes.create($('#nnTitle', overlay).value.trim(), $('#nnBody', overlay).value);
      close();
      toast('Nota creada en tu bóveda', { kind: 'ok' });
      await search();
      openNote(rel);
    } catch (err) {
      toast(errMsg(err), { kind: 'error' });
    }
  });
  setTimeout(() => $('#nnTitle', overlay).focus(), 50);
}
