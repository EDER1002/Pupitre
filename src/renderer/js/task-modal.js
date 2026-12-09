// Editor de tareas: se abre "creciendo" desde la tarjeta y guarda al cerrar.
import { app, on, emit, doneColumn, allTags } from './ctx.js';
import {
  $, $$, h, esc, toast, animate, motionOK, todayISO, toISO, fromISO, tagChip, imgURL, fileToImage, errMsg, twoStep, autosize, dueLabel,
} from './ui.js';
import { icon } from './icons.js';
import { openLightbox } from './lightbox.js';

const PRIOS = [['baja', 'Baja'], ['media', 'Media'], ['alta', 'Alta']];

export function newTask(preset = {}) {
  const firstOpen = (app.state.columns.find((c) => !c.done) || app.state.columns[0]).id;
  return openTask(null, null, {
    title: '',
    description: '',
    column: firstOpen,
    priority: 'media',
    due: null,
    dueTime: null,
    tags: [],
    images: [],
    checklist: [],
    ...preset,
  });
}

/** Abre una tarea existente (id) o un borrador nuevo (draft). */
export function openTask(id, originEl = null, draftInit = null) {
  const existing = id ? app.state.tasks.find((t) => t.id === id) : null;
  if (id && !existing) return;
  const draft = structuredClone(existing || draftInit);
  const isNew = !existing;
  let dirty = isNew && (draft.images.length > 0);
  let closed = false;
  let savedId = existing?.id || null;

  const overlay = h(`<div class="overlay" role="dialog" aria-modal="true" aria-label="Editar tarea">
    <div class="panel task-panel">
      <div class="panel-head">
        <span class="chip" id="tmCol"></span>
        <span class="chip ok" id="tmEx" ${draft.example ? '' : 'hidden'}>Ejemplo</span>
        <span style="flex:1"></span>
        <button class="icon-btn" data-close title="Cerrar (Esc)">${icon('x', 18)}</button>
      </div>
      <div class="panel-body">
        <div class="task-main">
          <textarea class="task-title" rows="1" placeholder="¿Qué hay que hacer?" maxlength="300"></textarea>
          <div class="field">
            <span>Descripción</span>
            <textarea class="textarea" id="tmDesc" placeholder="Detalles, enlaces, ideas…"></textarea>
          </div>
          <div class="field">
            <div class="row"><span class="label">Lista de pasos</span><span style="flex:1"></span><span class="chip" id="tmCkCount"></span></div>
            <div class="check-progress"><i id="tmCkBar"></i></div>
            <div class="checklist" id="tmChecklist"></div>
            <div class="check-item" style="animation:none">
              <span style="width:18px;display:grid;place-items:center;color:var(--faint)">${icon('plus', 16)}</span>
              <input type="text" id="tmCkNew" placeholder="Añadir un paso y presionar Enter">
            </div>
          </div>
          <div class="field">
            <span>Imágenes</span>
            <div class="dropzone" id="tmDrop">
              ${icon('image', 22)}
              <span class="grow">Arrastra imágenes aquí, pégalas con <kbd>Ctrl V</kbd> o</span>
              <button class="btn btn-sm" id="tmPick">${icon('upload', 15)}Elegir</button>
              <input type="file" id="tmFile" accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp" multiple hidden>
            </div>
            <div class="gallery" id="tmGallery"></div>
          </div>
        </div>
        <aside class="task-side">
          <div class="side-box">
            <span class="label">Columna</span>
            <div class="col-pills" id="tmCols"></div>
          </div>
          <div class="side-box">
            <span class="label">Prioridad</span>
            <div class="segmented" id="tmPrio"><span class="seg-thumb"></span></div>
          </div>
          <div class="side-box">
            <span class="label">Fecha límite</span>
            <div class="row">
              <input type="date" class="input" id="tmDate" style="flex:1">
              <input type="time" class="input" id="tmTime" style="width:104px">
            </div>
            <div class="row wrap" id="tmQuick">
              <button class="btn btn-sm btn-ghost" data-d="0">Hoy</button>
              <button class="btn btn-sm btn-ghost" data-d="1">Mañana</button>
              <button class="btn btn-sm btn-ghost" data-d="7">+1 semana</button>
              <button class="btn btn-sm btn-ghost" data-d="x">Quitar</button>
            </div>
          </div>
          <div class="side-box">
            <span class="label">Etiquetas</span>
            <div class="tag-input" id="tmTags"><input type="text" list="tmTagList" placeholder="Escribe y Enter"></div>
            <datalist id="tmTagList"></datalist>
          </div>
          <div class="side-box" id="tmIntegrations"></div>
        </aside>
      </div>
      <div class="panel-foot">
        <button class="btn btn-ghost btn-danger" id="tmDelete" ${isNew ? 'hidden' : ''}>${icon('trash', 16)}<span>Eliminar</span></button>
        <span class="grow help" id="tmInfo" style="font-size:12px;color:var(--faint)"></span>
        <button class="btn btn-primary" id="tmDone">${icon('check', 16)}Listo</button>
      </div>
    </div>
  </div>`);

  document.getElementById('modalRoot').append(overlay);
  const panel = $('.panel', overlay);
  const titleEl = $('.task-title', overlay);
  const descEl = $('#tmDesc', overlay);

  // ---------- grow-in desde la tarjeta
  if (motionOK()) {
    const to = panel.getBoundingClientRect();
    if (originEl?.isConnected) {
      const from = originEl.getBoundingClientRect();
      panel.style.transformOrigin = '0 0';
      animate(panel, [
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 0.4, borderRadius: '13px' },
        { transform: 'none', opacity: 1, borderRadius: '20px' },
      ], { duration: 460, easing: 'cubic-bezier(.2,.95,.25,1)', fill: 'none' });
    } else {
      animate(panel, [{ transform: 'translateY(24px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, fill: 'none' });
    }
  }

  // ---------- título y descripción
  titleEl.value = draft.title;
  autosize(titleEl);
  titleEl.addEventListener('input', () => {
    draft.title = titleEl.value.replace(/\n/g, ' ');
    dirty = true;
  });
  titleEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      descEl.focus();
    }
  });
  descEl.value = draft.description;
  autosize(descEl);
  descEl.addEventListener('input', () => {
    draft.description = descEl.value;
    dirty = true;
  });

  // ---------- columna
  const colsEl = $('#tmCols', overlay);
  function renderCols() {
    colsEl.innerHTML = app.state.columns.map((c) => `<button class="col-pill" data-col="${esc(c.id)}" aria-pressed="${c.id === draft.column}">${esc(c.name)}</button>`).join('');
    $('#tmCol', overlay).textContent = app.state.columns.find((c) => c.id === draft.column)?.name || '';
  }
  colsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.col-pill');
    if (!b) return;
    draft.column = b.dataset.col;
    dirty = true;
    renderCols();
  });
  renderCols();

  // ---------- prioridad (segmentado con pastilla animada)
  const prioEl = $('#tmPrio', overlay);
  prioEl.insertAdjacentHTML('beforeend', PRIOS.map(([v, l]) => `<button data-p="${v}">${l}</button>`).join(''));
  const thumb = $('.seg-thumb', prioEl);
  function renderPrio() {
    for (const b of $$('button', prioEl)) b.setAttribute('aria-pressed', b.dataset.p === draft.priority);
    const active = $(`button[data-p="${draft.priority}"]`, prioEl);
    requestAnimationFrame(() => {
      thumb.style.left = `${active.offsetLeft}px`;
      thumb.style.width = `${active.offsetWidth}px`;
    });
  }
  prioEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]');
    if (!b) return;
    draft.priority = b.dataset.p;
    dirty = true;
    renderPrio();
  });
  renderPrio();

  // ---------- fecha
  const dateEl = $('#tmDate', overlay);
  const timeEl = $('#tmTime', overlay);
  function renderDate() {
    dateEl.value = draft.due || '';
    timeEl.value = draft.dueTime || '';
    timeEl.disabled = !draft.due;
    renderIntegrations();
  }
  dateEl.addEventListener('change', () => {
    draft.due = dateEl.value || null;
    if (!draft.due) draft.dueTime = null;
    dirty = true;
    renderDate();
  });
  timeEl.addEventListener('change', () => {
    draft.dueTime = timeEl.value || null;
    dirty = true;
    renderIntegrations();
  });
  $('#tmQuick', overlay).addEventListener('click', (e) => {
    const d = e.target.closest('button')?.dataset.d;
    if (d == null) return;
    if (d === 'x') {
      draft.due = null;
      draft.dueTime = null;
    } else {
      const base = fromISO(todayISO());
      base.setDate(base.getDate() + Number(d));
      draft.due = toISO(base);
    }
    dirty = true;
    renderDate();
  });

  // ---------- etiquetas
  const tagsEl = $('#tmTags', overlay);
  const tagInput = $('input', tagsEl);
  $('#tmTagList', overlay).innerHTML = allTags().map((t) => `<option value="${esc(t)}">`).join('');
  function renderTags() {
    for (const el of $$('.tag', tagsEl)) el.remove();
    for (const t of draft.tags) {
      const chip = h(tagChip(t));
      chip.insertAdjacentHTML('beforeend', `<button class="tag-x" title="Quitar">${icon('x', 11)}</button>`);
      chip.querySelector('.tag-x').addEventListener('click', () => {
        draft.tags = draft.tags.filter((x) => x !== t);
        dirty = true;
        renderTags();
      });
      tagsEl.insertBefore(chip, tagInput);
    }
  }
  function addTag(v) {
    const t = v.trim().replace(/^#/, '').slice(0, 30);
    if (!t || draft.tags.some((x) => x.toLowerCase() === t.toLowerCase())) return;
    draft.tags.push(t);
    dirty = true;
    renderTags();
  }
  tagInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTag(tagInput.value);
      tagInput.value = '';
    } else if (e.key === 'Backspace' && !tagInput.value && draft.tags.length) {
      draft.tags.pop();
      dirty = true;
      renderTags();
    }
  });
  tagInput.addEventListener('change', () => {
    if (allTags().includes(tagInput.value)) {
      addTag(tagInput.value);
      tagInput.value = '';
    }
  });
  tagsEl.addEventListener('click', (e) => { if (e.target === tagsEl) tagInput.focus(); });
  renderTags();

  // ---------- lista de pasos
  const ckEl = $('#tmChecklist', overlay);
  const ckNew = $('#tmCkNew', overlay);
  function renderChecklist(focusLast = false) {
    ckEl.innerHTML = '';
    draft.checklist.forEach((c, i) => {
      const row = h(`<div class="check-item ${c.done ? 'done' : ''}">
        <input type="checkbox" class="checkbox" ${c.done ? 'checked' : ''} aria-label="Hecho">
        <input type="text" value="${esc(c.text)}">
        <button class="icon-btn sm" title="Quitar paso">${icon('x', 14)}</button>
      </div>`);
      row.style.animationDelay = `${Math.min(i, 8) * 25}ms`;
      const [cb, txt] = $$('input', row);
      cb.addEventListener('change', () => {
        c.done = cb.checked;
        row.classList.toggle('done', c.done);
        dirty = true;
        renderCkProgress();
      });
      txt.addEventListener('input', () => {
        c.text = txt.value;
        dirty = true;
      });
      txt.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          ckNew.focus();
        }
      });
      $('button', row).addEventListener('click', () => {
        draft.checklist.splice(i, 1);
        dirty = true;
        renderChecklist();
      });
      ckEl.append(row);
    });
    renderCkProgress();
    if (focusLast) ckNew.focus();
  }
  function renderCkProgress() {
    const n = draft.checklist.length;
    const d = draft.checklist.filter((c) => c.done).length;
    $('#tmCkCount', overlay).textContent = n ? `${d}/${n}` : 'vacía';
    $('#tmCkBar', overlay).style.width = n ? `${(d / n) * 100}%` : '0%';
    $('#tmCkBar', overlay).parentElement.classList.toggle('empty', !n);
  }
  ckNew.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && ckNew.value.trim()) {
      e.preventDefault();
      draft.checklist.push({ text: ckNew.value.trim(), done: false });
      ckNew.value = '';
      dirty = true;
      renderChecklist(true);
    }
  });
  renderChecklist();

  // ---------- imágenes
  const gallery = $('#tmGallery', overlay);
  const drop = $('#tmDrop', overlay);
  const fileInput = $('#tmFile', overlay);
  function renderGallery() {
    gallery.innerHTML = '';
    draft.images.forEach((name, i) => {
      const el = h(`<div class="thumb" tabindex="0">
        <img src="${imgURL(name)}" alt="Imagen ${i + 1}" draggable="false">
        ${i === 0 ? '<span class="cover-badge">Portada</span>' : ''}
        <div class="thumb-actions">
          ${i === 0 ? '' : `<button data-a="cover" title="Usar como portada">${icon('star', 14)}</button>`}
          <button data-a="del" title="Quitar imagen">${icon('trash', 14)}</button>
        </div>
      </div>`);
      el.addEventListener('click', (e) => {
        const a = e.target.closest('button')?.dataset.a;
        if (a === 'del') {
          draft.images.splice(i, 1);
          dirty = true;
          renderGallery();
        } else if (a === 'cover') {
          draft.images.unshift(...draft.images.splice(i, 1));
          dirty = true;
          renderGallery();
        } else {
          openLightbox(draft.images.map(imgURL), i, $('img', el));
        }
      });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') openLightbox(draft.images.map(imgURL), i, $('img', el)); });
      gallery.append(el);
    });
  }
  async function addFiles(files) {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    const spinner = h(`<div class="thumb uploading">${icon('refresh', 20)}</div>`);
    gallery.append(spinner);
    try {
      for (const f of imgs) draft.images.push(await fileToImage(f));
      dirty = true;
    } catch (err) {
      toast(errMsg(err), { kind: 'error' });
    }
    spinner.remove();
    renderGallery();
  }
  $('#tmPick', overlay).addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files);
    fileInput.value = '';
  });
  for (const ev of ['dragenter', 'dragover']) {
    panel.addEventListener(ev, (e) => {
      if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
      e.preventDefault();
      drop.classList.add('over');
    });
  }
  panel.addEventListener('dragleave', (e) => { if (!panel.contains(e.relatedTarget)) drop.classList.remove('over'); });
  panel.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    drop.classList.remove('over');
    addFiles(e.dataTransfer.files);
  });
  overlay.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    addFiles(files);
  });
  renderGallery();

  // ---------- Google Calendar y Obsidian
  const integ = $('#tmIntegrations', overlay);
  function renderIntegrations() {
    const live = savedId ? app.state.tasks.find((t) => t.id === savedId) : null;
    const g = app.secrets?.google;
    let cal;
    if (!g?.connected) {
      cal = `<div class="integration">${icon('calendar', 18)}<span class="grow">Google Calendar<small>Conéctalo en Ajustes para mandar tareas a tu teléfono.</small></span><button class="btn btn-sm" data-a="settings">Ajustes</button></div>`;
    } else if (live?.calendarEventId) {
      cal = `<div class="integration on">${icon('calendar', 18)}<span class="grow">En tu Google Calendar<small>${draft.dueTime ? `Aviso ${app.state.settings.reminderMinutes} min antes` : 'Aviso a las 9:00 a. m. del día anterior'}</small></span><button class="btn btn-sm btn-ghost" data-a="uncal">Quitar</button></div>`;
    } else if (!draft.due) {
      cal = `<div class="integration">${icon('calendar', 18)}<span class="grow">Google Calendar<small>Ponle fecha para enviarla a tu calendario.</small></span></div>`;
    } else {
      cal = `<div class="integration">${icon('calPlus', 18)}<span class="grow">Google Calendar<small>${esc(dueLabel(draft.due, draft.dueTime).text)}</small></span><button class="btn btn-sm btn-primary" data-a="cal">Agendar</button></div>`;
    }
    let obs;
    if (draft.example) obs = `<div class="integration">${icon('obsidian', 18)}<span class="grow">Obsidian<small>Las tareas de ejemplo no se guardan en tu bóveda.</small></span></div>`;
    else if (live?.notePath) obs = `<div class="integration on">${icon('obsidian', 18)}<span class="grow">Nota en Obsidian<small>${esc(live.notePath)}</small></span><button class="btn btn-sm btn-ghost" data-a="obs">Abrir</button></div>`;
    else if (!app.state.settings.vaultPath) obs = `<div class="integration">${icon('obsidian', 18)}<span class="grow">Obsidian<small>Elige tu bóveda en Ajustes y cada tarea será una nota.</small></span><button class="btn btn-sm" data-a="settings">Ajustes</button></div>`;
    else obs = `<div class="integration">${icon('obsidian', 18)}<span class="grow">Obsidian<small>Se guardará como nota al cerrar.</small></span></div>`;
    integ.innerHTML = `<span class="label">Conexiones</span>${cal}${obs}`;
  }
  integ.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    const a = btn?.dataset.a;
    if (!a) return;
    if (a === 'settings') {
      await close();
      emit('open-settings');
      return;
    }
    if (a === 'obs') {
      const live = app.state.tasks.find((t) => t.id === savedId);
      if (live?.notePath) window.pupitre.notes.open(live.notePath);
      return;
    }
    btn.classList.add('loading');
    btn.disabled = true;
    try {
      await save();
      if (a === 'cal') {
        await window.pupitre.taskCalendar(savedId, true);
        toast('Agendada en tu Google Calendar. Te llegará el aviso al teléfono.', { kind: 'ok' });
      } else if (a === 'uncal') {
        await window.pupitre.taskCalendar(savedId, false);
        toast('Quitada de tu calendario');
      }
    } catch (err) {
      toast(errMsg(err), { kind: 'error', timeout: 6000 });
    }
    renderIntegrations();
  });
  renderIntegrations();
  renderDate();

  // ---------- info
  if (existing) {
    const d = new Date(existing.createdAt);
    $('#tmInfo', overlay).textContent = `Creada el ${d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}`;
  } else {
    $('#tmInfo', overlay).innerHTML = '<kbd>Ctrl Enter</kbd> guarda y cierra';
  }

  // ---------- guardar / cerrar / eliminar
  function payload() {
    return {
      ...(savedId ? { id: savedId } : {}),
      title: draft.title.trim() || 'Sin título',
      description: draft.description,
      column: draft.column,
      priority: draft.priority,
      due: draft.due,
      dueTime: draft.dueTime,
      tags: draft.tags,
      images: draft.images,
      checklist: draft.checklist.filter((c) => c.text.trim()),
    };
  }
  function isEmptyNew() {
    return !savedId && !draft.title.trim() && !draft.description.trim() && !draft.images.length && !draft.checklist.length;
  }
  async function save() {
    if (isEmptyNew()) return null;
    if (!dirty && savedId) return savedId;
    const wasDone = existing && existing.column === doneColumn();
    const saved = await window.pupitre.saveTask(payload());
    savedId = saved.id;
    dirty = false;
    $('#tmDelete', overlay).hidden = false;
    if (!wasDone && saved.column === doneColumn() && existing) toast('¡Tarea terminada!', { kind: 'ok', timeout: 2200 });
    return savedId;
  }
  async function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    try {
      await save();
    } catch (err) {
      toast(errMsg(err), { kind: 'error' });
    }
    overlay.classList.add('closing');
    const target = savedId ? document.querySelector(`.card[data-id="${savedId}"]`) : null;
    if (motionOK()) {
      const from = panel.getBoundingClientRect();
      const visible = target && target.getBoundingClientRect().width > 0 && app.view === 'board';
      const frames = visible
        ? (() => {
          const to = target.getBoundingClientRect();
          panel.style.transformOrigin = '0 0';
          return [{ transform: 'none', opacity: 1 }, { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`, opacity: 0 }];
        })()
        : [{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px) scale(.97)', opacity: 0 }];
      await animate(panel, frames, { duration: visible ? 320 : 200, easing: 'cubic-bezier(.4,0,.2,1)' }).finished.catch(() => {});
    }
    overlay.remove();
    cleanup();
  }
  twoStep($('#tmDelete', overlay), {
    confirmText: '¿Eliminar?',
    onConfirm: async () => {
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      const removed = await window.pupitre.deleteTask(savedId);
      overlay.classList.add('closing');
      await animate(panel, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.9) rotate(-1.5deg)', opacity: 0 }], { duration: 220 }).finished.catch(() => {});
      overlay.remove();
      cleanup();
      if (removed) {
        toast(`Eliminada: ${removed.title}`, {
          timeout: 7000,
          action: { label: 'Deshacer', fn: () => window.pupitre.restoreTask(removed) },
        });
      }
    },
  });
  $('#tmDone', overlay).addEventListener('click', close);
  $('[data-close]', overlay).addEventListener('click', close);
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) close();
  });
  function onKey(e) {
    if (document.querySelector('.lightbox')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      close();
    }
  }
  document.addEventListener('keydown', onKey, true);

  // Si cambia el estado (otra fuente), refresca las conexiones.
  const offState = on('state', () => { if (!closed) renderIntegrations(); });
  const offSecrets = on('secrets', () => { if (!closed) renderIntegrations(); });
  const cleanup = () => { offState(); offSecrets(); };

  setTimeout(() => (isNew ? titleEl : null)?.focus(), 60);
  return { close };
}
