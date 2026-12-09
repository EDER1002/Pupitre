// Tablero: columnas, tarjetas con imágenes, arrastrar y soltar animado.
import { app, on, emit, doneColumn } from './ctx.js';
import {
  $, $$, h, esc, fold, toast, measure, flip, motionOK, dueLabel, tagChip, imgURL, fileToImage, errMsg,
} from './ui.js';
import { icon } from './icons.js';
import { openTask, newTask } from './task-modal.js';

let root;
let boardEl;
let filter = '';
let drag = null;
let pendingRender = false;
const cardEls = new Map(); // id → elemento
const cardSig = new Map(); // id → firma de lo que muestra
const colEls = new Map(); // id → { el, list, count, empty }
let firstRender = true;

export function mount(el) {
  root = el;
  root.innerHTML = '<div class="board-wrap"><div class="banner-slot"></div><div class="board" id="board"></div></div>';
  boardEl = $('#board', root);
  on('state', () => render());
  on('filter', (q) => {
    filter = q;
    render();
  });
  setupPointerDrag();
  setupTilt();
  setupFileDrop();
  setupPaste();
  render();
}

// ------------------------------------------------------------ render

function matches(t) {
  if (!filter.trim()) return true;
  const hay = fold(`${t.title} ${t.description} ${t.tags.join(' ')} ${t.checklist.map((c) => c.text).join(' ')}`);
  return fold(filter).split(/\s+/).filter(Boolean).every((tk) => hay.includes(tk));
}

function tasksIn(colId) {
  return app.state.tasks.filter((t) => t.column === colId && matches(t)).sort((a, b) => a.order - b.order);
}

function signature(t, done) {
  const ck = t.checklist.length ? `${t.checklist.filter((c) => c.done).length}/${t.checklist.length}` : '';
  return JSON.stringify([t.title, t.description.slice(0, 200), t.tags, t.images[0], t.images.length, t.due, t.dueTime, t.priority, ck, !!t.calendarEventId, !!t.notePath, done, t.example]);
}

function cardHTML(t, done) {
  const cover = t.images[0];
  const due = dueLabel(t.due, t.dueTime);
  const ckDone = t.checklist.filter((c) => c.done).length;
  const pct = t.checklist.length ? Math.round((ckDone / t.checklist.length) * 100) : 0;
  const meta = [];
  if (due) meta.push(`<span class="chip ${done ? '' : due.state}">${icon('clock', 13)}${esc(due.text)}</span>`);
  if (t.checklist.length) meta.push(`<span class="progress"><span class="progress-bar"><i style="width:${pct}%"></i></span>${ckDone}/${t.checklist.length}</span>`);
  if (t.priority === 'alta' && !done) meta.push(`<span class="prio prio-alta">${icon('flag', 13)}Alta</span>`);
  if (t.priority === 'baja' && !done) meta.push('<span class="prio prio-baja">Baja</span>');
  const icons = [];
  if (t.calendarEventId) icons.push(`<span class="on" title="En tu Google Calendar">${icon('calendar', 15)}</span>`);
  if (t.notePath) icons.push(`<span class="on" title="Guardada en Obsidian">${icon('obsidian', 15)}</span>`);
  if (t.example) icons.push('<span class="example-badge">Ejemplo</span>');
  const hasMeta = meta.length || icons.length;
  return `
    ${cover ? `<div class="card-cover"><img src="${imgURL(cover)}" alt="" loading="lazy" draggable="false">${t.images.length > 1 ? `<span class="count">${icon('image', 12)}${t.images.length}</span>` : ''}</div>` : ''}
    <div class="card-body">
      ${t.tags.length ? `<div class="card-tags">${t.tags.map((tg) => tagChip(tg)).join('')}</div>` : ''}
      <div class="card-title"><span>${esc(t.title || 'Sin título')}</span></div>
      ${t.description ? `<div class="card-desc">${esc(t.description.replace(/[#*_`>]/g, '').slice(0, 220))}</div>` : ''}
      ${hasMeta ? `<div class="card-meta">${meta.join('')}<span class="grow"></span><span class="card-icons">${icons.join('')}</span></div>` : ''}
    </div>`;
}

function createCard(t, done) {
  const el = document.createElement('article');
  el.className = 'card';
  el.tabIndex = 0;
  el.dataset.id = t.id;
  el.setAttribute('aria-label', t.title);
  el.innerHTML = cardHTML(t, done);
  el.classList.toggle('is-done', done);
  cardSig.set(t.id, signature(t, done));
  return el;
}

function updateCard(el, t, done) {
  const sig = signature(t, done);
  if (cardSig.get(t.id) === sig) return;
  const wasDone = el.classList.contains('is-done');
  el.innerHTML = cardHTML(t, done);
  el.setAttribute('aria-label', t.title);
  el.classList.toggle('is-done', done);
  if (done && !wasDone) markJustDone(el);
  cardSig.set(t.id, sig);
}

function markJustDone(el) {
  el.classList.remove('just-done');
  void el.offsetWidth;
  el.classList.add('just-done');
  setTimeout(() => el.classList.remove('just-done'), 900);
  requestAnimationFrame(() => {
    const r = el.getBoundingClientRect();
    if (r.width) emit('task-done', { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 60) });
  });
}

// Inclinación 3D de las tarjetas al pasar el mouse (con brillo que sigue el puntero).
function setupTilt() {
  let current = null;
  let raf = 0;
  let last = null;
  const reset = (card) => {
    if (!card) return;
    card.classList.remove('tilting');
    card.style.transform = '';
  };
  boardEl.addEventListener('pointermove', (e) => {
    if (drag || !document.documentElement.classList.contains('fx3d-on')) return;
    const card = e.target.closest('.card');
    if (card !== current) {
      reset(current);
      current = card;
    }
    if (!card) return;
    last = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!current || drag) return;
      const r = current.getBoundingClientRect();
      const x = (last.clientX - r.left) / r.width;
      const y = (last.clientY - r.top) / r.height;
      current.classList.add('tilting');
      current.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      current.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
      current.style.transform = `perspective(900px) rotateX(${((0.5 - y) * 9).toFixed(2)}deg) rotateY(${((x - 0.5) * 11).toFixed(2)}deg) translateY(-3px)`;
    });
  });
  boardEl.addEventListener('pointerleave', () => {
    reset(current);
    current = null;
  });
  boardEl.addEventListener('pointerdown', () => {
    reset(current);
    current = null;
  });
}

function columnShell(col) {
  const el = h(`<section class="column" data-col="${esc(col.id)}">
    <header class="col-head">
      <span class="col-name" title="Doble clic para renombrar"></span>
      <span class="col-count">0</span>
      <span class="grow"></span>
      <button class="icon-btn sm col-add" title="Nueva tarea en esta columna">${icon('plus', 16)}</button>
      <button class="icon-btn sm col-menu" title="Opciones de la columna">${icon('dots', 16)}</button>
    </header>
    <div class="cards"></div>
    <button class="col-new">${icon('plus', 15)}Añadir tarea</button>
  </section>`);
  const entry = { el, list: $('.cards', el), count: $('.col-count', el), name: $('.col-name', el), empty: null, n: -1 };
  $('.col-add', el).addEventListener('click', () => newTask({ column: col.id }));
  $('.col-new', el).addEventListener('click', () => newTask({ column: col.id }));
  $('.col-menu', el).addEventListener('click', (e) => columnMenu(col.id, e.currentTarget));
  entry.name.addEventListener('dblclick', () => renameColumn(col.id, entry.name));
  return entry;
}

function renameColumn(id, nameEl) {
  nameEl.contentEditable = 'true';
  nameEl.focus();
  document.getSelection().selectAllChildren(nameEl);
  const finish = async (save) => {
    nameEl.contentEditable = 'false';
    nameEl.removeEventListener('keydown', onKey);
    nameEl.removeEventListener('blur', onBlur);
    const name = nameEl.textContent.trim();
    const cols = app.state.columns.map((c) => (c.id === id ? { ...c, name: save && name ? name : c.name } : c));
    nameEl.textContent = cols.find((c) => c.id === id).name;
    if (save && name) await window.pupitre.saveColumns(cols);
  };
  const onKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  };
  const onBlur = () => finish(true);
  nameEl.addEventListener('keydown', onKey);
  nameEl.addEventListener('blur', onBlur);
}

function columnMenu(id, anchor) {
  document.querySelector('.popover')?.remove();
  const cols = app.state.columns;
  const col = cols.find((c) => c.id === id);
  const count = app.state.tasks.filter((t) => t.column === id).length;
  const pop = h(`<div class="popover" role="menu">
    <button data-a="rename">${icon('edit', 15)}Renombrar</button>
    <button data-a="add">${icon('plus', 15)}Añadir columna a la derecha</button>
    ${col.done ? '' : `<button data-a="done">${icon('check', 15)}Usar como columna de terminadas</button>`}
    <button data-a="delete" ${count || cols.length <= 1 ? 'disabled' : ''} class="danger">${icon('trash', 15)}Borrar columna${count ? ' (tiene tareas)' : ''}</button>
  </div>`);
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.top = `${r.bottom + 6}px`;
  pop.style.left = `${Math.min(r.right - pop.offsetWidth, window.innerWidth - pop.offsetWidth - 12)}px`;
  const close = () => {
    pop.remove();
    window.removeEventListener('pointerdown', outside, true);
  };
  const outside = (e) => { if (!pop.contains(e.target)) close(); };
  setTimeout(() => window.addEventListener('pointerdown', outside, true));
  pop.addEventListener('click', async (e) => {
    const a = e.target.closest('button')?.dataset.a;
    if (!a) return;
    close();
    if (a === 'rename') renameColumn(id, colEls.get(id).name);
    if (a === 'add') {
      const i = cols.findIndex((c) => c.id === id);
      const next = [...cols];
      next.splice(i + 1, 0, { name: 'Nueva columna', done: false });
      await window.pupitre.saveColumns(next);
      const added = app.state.columns[i + 1];
      if (added) setTimeout(() => renameColumn(added.id, colEls.get(added.id)?.name), 80);
    }
    if (a === 'done') await window.pupitre.saveColumns(cols.map((c) => ({ ...c, done: c.id === id })));
    if (a === 'delete') await window.pupitre.saveColumns(cols.filter((c) => c.id !== id));
  });
}

function renderBanner() {
  const slot = $('.banner-slot', root);
  const show = app.state.settings.examplesBanner && app.state.tasks.some((t) => t.example);
  if (!show) {
    slot.innerHTML = '';
    return;
  }
  if (slot.firstChild) return;
  slot.innerHTML = `<div class="banner">
    ${icon('spark', 18)}
    <span class="grow">Estas tarjetas son <span class="mark">ejemplos</span> para que veas cómo funciona. Arrástralas, ábrelas o bórralas cuando quieras.</span>
    <button class="btn btn-sm" data-a="keep">Mantener</button>
    <button class="btn btn-sm btn-primary" data-a="del">Borrar ejemplos</button>
  </div>`;
  slot.querySelector('[data-a="keep"]').addEventListener('click', () => window.pupitre.saveSettings({ examplesBanner: false }));
  slot.querySelector('[data-a="del"]').addEventListener('click', async () => {
    const n = await window.pupitre.deleteExamples();
    toast(`${n} tareas de ejemplo borradas`, { kind: 'ok' });
  });
}

function render() {
  if (!boardEl) return;
  if (drag) {
    pendingRender = true;
    return;
  }
  renderBanner();
  const s = app.state;
  const done = doneColumn();
  const before = measure([...cardEls.values()].filter((el) => el.isConnected));

  // Columnas
  const wanted = new Set(s.columns.map((c) => c.id));
  for (const [id, entry] of colEls) {
    if (!wanted.has(id)) {
      entry.el.remove();
      colEls.delete(id);
    }
  }
  let addCol = $('.add-column', boardEl);
  if (!addCol) {
    addCol = h(`<button class="add-column">${icon('plus', 18)}<span>Añadir columna</span></button>`);
    addCol.addEventListener('click', async () => {
      await window.pupitre.saveColumns([...app.state.columns, { name: 'Nueva columna', done: false }]);
      const last = app.state.columns[app.state.columns.length - 1];
      setTimeout(() => renameColumn(last.id, colEls.get(last.id)?.name), 80);
    });
    boardEl.append(addCol);
  }
  s.columns.forEach((col, i) => {
    let entry = colEls.get(col.id);
    if (!entry) {
      entry = columnShell(col);
      colEls.set(col.id, entry);
    }
    if (boardEl.children[i] !== entry.el) boardEl.insertBefore(entry.el, boardEl.children[i] || addCol);
    if (entry.name.contentEditable !== 'true') entry.name.textContent = col.name;
    entry.el.classList.toggle('col-done', !!col.done);
  });
  addCol.hidden = s.columns.length >= 8;

  // Tarjetas
  const present = new Set();
  const entered = [];
  for (const col of s.columns) {
    const entry = colEls.get(col.id);
    const list = tasksIn(col.id);
    const isDone = col.id === done;
    list.forEach((t, i) => {
      present.add(t.id);
      let el = cardEls.get(t.id);
      if (!el) {
        el = createCard(t, isDone);
        cardEls.set(t.id, el);
        entered.push(el);
      } else {
        updateCard(el, t, isDone);
      }
      const cards = [...entry.list.children].filter((c) => c.classList.contains('card'));
      if (cards[i] !== el) entry.list.insertBefore(el, cards[i] || null);
    });
    // Estado vacío
    if (!list.length) {
      if (!entry.empty) {
        entry.empty = h(`<div class="col-empty">${filter ? 'Nada coincide con el filtro.' : isDone ? 'Arrastra aquí lo que termines.' : 'Sin tareas. Suelta aquí una imagen para crear una.'}</div>`);
        entry.list.append(entry.empty);
      }
    } else if (entry.empty) {
      entry.empty.remove();
      entry.empty = null;
    }
    const total = list.length;
    if (entry.n !== total) {
      entry.count.textContent = total;
      if (entry.n >= 0 && motionOK()) {
        entry.count.classList.remove('bump');
        void entry.count.offsetWidth;
        entry.count.classList.add('bump');
      }
      entry.n = total;
    }
  }

  // Tarjetas que ya no están: se encogen y desaparecen.
  for (const [id, el] of cardEls) {
    if (present.has(id)) continue;
    cardEls.delete(id);
    cardSig.delete(id);
    collapseOut(el);
  }

  flip(before);
  entered.forEach((el, i) => {
    el.classList.add('enter');
    if (firstRender) el.style.animationDelay = `${120 + i * 45}ms`;
    el.addEventListener('animationend', () => {
      el.classList.remove('enter');
      el.style.animationDelay = '';
    }, { once: true });
  });
  firstRender = false;
}

function collapseOut(el) {
  if (!el.isConnected || !motionOK()) {
    el.remove();
    return;
  }
  const hgt = el.offsetHeight;
  el.style.pointerEvents = 'none';
  el.animate(
    [
      { height: `${hgt}px`, opacity: 1, transform: 'scale(1)' },
      { height: `${hgt}px`, opacity: 0, transform: 'scale(.92)', offset: 0.55 },
      { height: '0px', opacity: 0, transform: 'scale(.92)', marginBottom: '-10px' },
    ],
    { duration: 380, easing: 'cubic-bezier(.4,0,.2,1)' },
  ).finished.then(() => el.remove(), () => el.remove());
}

// ------------------------------------------------- arrastrar y soltar

function setupPointerDrag() {
  boardEl.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.card');
    if (!card || e.button !== 0 || drag) return;
    if (e.target.closest('button, a, input, textarea')) return;
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const onMove = (ev) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 6) {
        moved = true;
        beginDrag(card, ev, start);
      }
      if (moved) moveDrag(ev);
    };
    const onUp = (ev) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
      if (moved) endDrag(ev);
      else openTask(card.dataset.id, card);
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape' && drag) {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('keydown', onKey);
        cancelDrag();
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
  });
  boardEl.addEventListener('keydown', (e) => {
    const card = e.target.closest('.card');
    if (card && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openTask(card.dataset.id, card);
    }
  });
}

function beginDrag(card, ev, start) {
  const rect = card.getBoundingClientRect();
  const ghost = card.cloneNode(true);
  ghost.classList.add('drag-ghost');
  ghost.classList.remove('enter', 'just-done');
  Object.assign(ghost.style, { width: `${rect.width}px`, height: `${rect.height}px`, left: `${rect.left}px`, top: `${rect.top}px` });
  document.body.append(ghost);
  const ph = document.createElement('div');
  ph.className = 'placeholder';
  ph.style.height = `${rect.height}px`;
  const origin = { parent: card.parentNode, next: card.nextSibling };
  card.replaceWith(ph);
  drag = {
    card, ghost, ph, rect, origin,
    offX: start.x - rect.left,
    offY: start.y - rect.top,
    lastX: ev.clientX,
    tilt: 0,
    scrollTimer: null,
    pointer: { x: ev.clientX, y: ev.clientY },
  };
  document.body.classList.add('dragging');
  if (motionOK()) ghost.animate([{ boxShadow: 'var(--shadow-1)' }, { boxShadow: 'var(--shadow-3)' }], { duration: 200, fill: 'forwards' });
  drag.scrollTimer = setInterval(autoScroll, 16);
}

function ghostTransform(x, y, tilt, scale) {
  return `translate(${x - drag.rect.left}px, ${y - drag.rect.top}px) rotate(${tilt}deg) scale(${scale})`;
}

function moveDrag(ev) {
  if (!drag) return;
  drag.pointer = { x: ev.clientX, y: ev.clientY };
  const vx = ev.clientX - drag.lastX;
  drag.lastX = ev.clientX;
  drag.tilt = Math.max(-9, Math.min(9, drag.tilt * 0.8 + vx * 0.35));
  const x = ev.clientX - drag.offX;
  const y = ev.clientY - drag.offY;
  drag.ghost.style.transform = ghostTransform(x, y, motionOK() ? 2 + drag.tilt : 0, motionOK() ? 1.03 : 1);
  placePlaceholder(ev.clientX, ev.clientY);
}

function placePlaceholder(x, y) {
  const under = document.elementFromPoint(x, y);
  const col = under?.closest('.column');
  for (const c of $$('.column.drop-target', boardEl)) if (c !== col) c.classList.remove('drop-target');
  if (!col) return;
  col.classList.add('drop-target');
  const list = $('.cards', col);
  const cards = [...list.children].filter((c) => c.classList.contains('card'));
  let ref = null;
  for (const c of cards) {
    const r = c.getBoundingClientRect();
    if (y < r.top + r.height / 2) {
      ref = c;
      break;
    }
  }
  const { ph } = drag;
  let nextCard = ph.nextElementSibling;
  while (nextCard && !nextCard.classList.contains('card')) nextCard = nextCard.nextElementSibling;
  if (ph.parentNode === list && nextCard === ref) return;
  const affected = [...$$('.card', boardEl)].filter((c) => c !== drag.ghost);
  const before = measure(affected);
  list.insertBefore(ph, ref);
  flip(before, { duration: 240 });
}

function autoScroll() {
  if (!drag) return;
  const { x, y } = drag.pointer;
  const b = boardEl.getBoundingClientRect();
  const edge = 70;
  if (x > b.right - edge) boardEl.scrollLeft += Math.ceil((x - (b.right - edge)) / 5);
  else if (x < b.left + edge) boardEl.scrollLeft -= Math.ceil(((b.left + edge) - x) / 5);
  const list = drag.ph.parentNode;
  if (list?.classList.contains('cards')) {
    const r = list.getBoundingClientRect();
    if (y > r.bottom - 50) list.scrollTop += Math.ceil((y - (r.bottom - 50)) / 4);
    else if (y < r.top + 50) list.scrollTop -= Math.ceil(((r.top + 50) - y) / 4);
  }
}

function finishDrag() {
  clearInterval(drag.scrollTimer);
  document.body.classList.remove('dragging');
  for (const c of $$('.column.drop-target', boardEl)) c.classList.remove('drop-target');
}

async function endDrag() {
  const d = drag;
  const list = d.ph.parentNode;
  const colEl = list.closest('.column');
  const colId = colEl.dataset.col;
  const id = d.card.dataset.id;
  // Posición real en la columna completa (aunque haya filtro).
  let next = d.ph.nextElementSibling;
  while (next && !next.classList.contains('card')) next = next.nextElementSibling;
  const full = app.state.tasks.filter((t) => t.column === colId && t.id !== id).sort((a, b) => a.order - b.order);
  const index = next ? Math.max(0, full.findIndex((t) => t.id === next.dataset.id)) : full.length;

  const target = d.ph.getBoundingClientRect();
  finishDrag();
  if (motionOK()) {
    await d.ghost.animate(
      [{ transform: d.ghost.style.transform }, { transform: ghostTransform(target.left, target.top, 0, 1) }],
      { duration: 230, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'forwards' },
    ).finished.catch(() => {});
  }
  d.ph.replaceWith(d.card);
  d.ghost.remove();

  // Actualización local inmediata (el proceso principal confirma después).
  const task = app.state.tasks.find((t) => t.id === id);
  const prevCol = task?.column;
  if (task) {
    full.splice(index, 0, task);
    task.column = colId;
    full.forEach((t, n) => { t.order = n; });
  }
  const done = doneColumn();
  if (colId === done && prevCol !== done) {
    d.card.classList.add('is-done');
    markJustDone(d.card);
  }
  drag = null;
  if (pendingRender) {
    pendingRender = false;
  }
  render();
  try {
    await window.pupitre.moveTask(id, colId, index);
    if (colId === done && prevCol !== done) toast('¡Tarea terminada!', { kind: 'ok', timeout: 2200 });
  } catch (err) {
    toast(errMsg(err), { kind: 'error' });
  }
}

function cancelDrag() {
  const d = drag;
  finishDrag();
  const back = () => {
    d.ph.remove();
    d.origin.parent.insertBefore(d.card, d.origin.next && d.origin.next.parentNode === d.origin.parent ? d.origin.next : null);
    d.ghost.remove();
    drag = null;
    render();
  };
  if (!motionOK()) return back();
  d.ghost.animate(
    [{ transform: d.ghost.style.transform }, { transform: ghostTransform(d.rect.left, d.rect.top, 0, 1) }],
    { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'forwards' },
  ).finished.then(back, back);
}

// --------------------------------------------- soltar imágenes del sistema

function hasFiles(e) {
  return [...(e.dataTransfer?.types || [])].includes('Files');
}

function setupFileDrop() {
  let last = null;
  const clear = () => {
    for (const el of $$('.file-over', boardEl)) el.classList.remove('file-over');
    last = null;
  };
  boardEl.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const target = e.target.closest('.card') || e.target.closest('.column');
    if (target !== last) {
      clear();
      if (target) target.classList.add('file-over');
      last = target;
    }
  });
  boardEl.addEventListener('dragleave', (e) => {
    if (!boardEl.contains(e.relatedTarget)) clear();
  });
  boardEl.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const card = e.target.closest('.card');
    const col = e.target.closest('.column');
    clear();
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      toast('Solo se pueden soltar imágenes.', { kind: 'error' });
      return;
    }
    try {
      const names = [];
      for (const f of files) names.push(await fileToImage(f));
      if (card) {
        const t = app.state.tasks.find((x) => x.id === card.dataset.id);
        await window.pupitre.saveTask({ id: t.id, images: [...t.images, ...names] });
        toast(`${names.length === 1 ? 'Imagen añadida' : `${names.length} imágenes añadidas`} a "${t.title}"`, { kind: 'ok' });
      } else {
        const title = files[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imagen';
        const saved = await window.pupitre.saveTask({ title: title.charAt(0).toUpperCase() + title.slice(1), column: col?.dataset.col, images: names });
        toast('Tarea creada con tu imagen', { kind: 'ok', action: { label: 'Abrir', fn: () => openTask(saved.id) } });
      }
    } catch (err) {
      toast(errMsg(err), { kind: 'error' });
    }
  });
}

function setupPaste() {
  window.addEventListener('paste', async (e) => {
    if (app.view !== 'board' || document.querySelector('.overlay')) return;
    if (e.target.closest?.('input, textarea, [contenteditable="true"]')) return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    try {
      const names = [];
      for (const f of files) names.push(await fileToImage(f));
      newTask({ images: names, title: '' });
    } catch (err) {
      toast(errMsg(err), { kind: 'error' });
    }
  });
}

export function cardElement(id) {
  return cardEls.get(id) || null;
}
