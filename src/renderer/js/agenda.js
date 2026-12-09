// Agenda: mes con tus tareas con fecha y tus eventos de Google Calendar.
import { app, on, emit, doneColumn, columnName } from './ctx.js';
import {
  $, $$, h, esc, toast, todayISO, toISO, fromISO, MESES_LARGOS, DIAS_LARGOS, hour12, errMsg, twoStep, animate, motionOK,
} from './ui.js';
import { icon } from './icons.js';
import { openTask } from './task-modal.js';

let root;
let month; // Date del día 1
let selected = todayISO();
let events = [];
let eventsKey = '';
let loading = false;
let loadError = '';

export const selectedDate = () => selected;

export function mount(el) {
  root = el;
  const t = new Date();
  month = new Date(t.getFullYear(), t.getMonth(), 1);
  root.innerHTML = `<div class="agenda">
    <div class="cal">
      <div class="cal-head">
        <h3 id="agMonth"></h3>
        <button class="icon-btn sm" data-nav="-1" title="Mes anterior">${icon('chevL', 18)}</button>
        <button class="btn btn-sm btn-ghost" data-nav="0">Hoy</button>
        <button class="icon-btn sm" data-nav="1" title="Mes siguiente">${icon('chevR', 18)}</button>
        <button class="icon-btn sm" id="agRefresh" title="Actualizar eventos">${icon('refresh', 16)}</button>
      </div>
      <div class="cal-grid" id="agGrid"></div>
      <div class="cal-legend"><span><i></i>Evento de Google</span><span><i class="task"></i>Tarea con fecha</span></div>
    </div>
    <div class="daylist">
      <div class="daylist-head">
        <h3 id="agDay"></h3>
        <button class="btn btn-sm btn-primary" id="agNewEvent">${icon('calPlus', 15)}Evento o recordatorio</button>
      </div>
      <div id="agConnect"></div>
      <div class="items" id="agItems"></div>
    </div>
  </div>`;
  $('.cal-head', root).addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]')?.dataset.nav;
    if (nav == null) return;
    if (nav === '0') {
      const t2 = new Date();
      month = new Date(t2.getFullYear(), t2.getMonth(), 1);
      selected = todayISO();
    } else {
      month = new Date(month.getFullYear(), month.getMonth() + Number(nav), 1);
    }
    renderGrid(Number(nav) || 0);
    renderDay();
    load();
  });
  $('#agRefresh', root).addEventListener('click', () => load(true));
  $('#agNewEvent', root).addEventListener('click', () => openEventForm(selected));
  $('#agGrid', root).addEventListener('click', (e) => {
    const d = e.target.closest('.day')?.dataset.date;
    if (!d) return;
    selected = d;
    const sd = fromISO(d);
    if (sd.getMonth() !== month.getMonth()) {
      const dir = sd < month ? -1 : 1;
      month = new Date(sd.getFullYear(), sd.getMonth(), 1);
      renderGrid(dir);
      load();
    } else {
      for (const c of $$('.day.sel', root)) c.classList.remove('sel');
      e.target.closest('.day').classList.add('sel');
    }
    renderDay();
  });
  on('view', (v) => { if (v === 'agenda') { render(); load(); } });
  on('state', () => { if (app.view === 'agenda') render(); });
  on('secrets', () => { if (app.view === 'agenda') { render(); load(true); } });
  render();
}

function gridRange() {
  // Semanas de lunes a domingo.
  const first = new Date(month);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 41);
  return [start, end];
}

async function load(force = false) {
  if (!app.secrets?.google?.connected) {
    events = [];
    loadError = '';
    renderDay();
    return;
  }
  const [a, b] = gridRange();
  const key = `${toISO(a)}_${toISO(b)}`;
  if (!force && key === eventsKey) return;
  loading = true;
  renderDay();
  try {
    events = await window.pupitre.calendar.list(toISO(a), toISO(b));
    eventsKey = key;
    loadError = '';
  } catch (err) {
    loadError = errMsg(err);
  }
  loading = false;
  renderGrid();
  renderDay();
}

function eventDate(e) {
  return e.allDay ? e.start.slice(0, 10) : toISO(new Date(e.start));
}

function tasksOn(iso) {
  const done = doneColumn();
  return app.state.tasks.filter((t) => t.due === iso && t.column !== done);
}

function render() {
  renderGrid();
  renderDay();
}

function renderGrid(dir = 0) {
  $('#agMonth', root).textContent = `${MESES_LARGOS[month.getMonth()]} ${month.getFullYear()}`;
  const grid = $('#agGrid', root);
  const [start] = gridRange();
  const today = todayISO();
  const byDay = new Map();
  for (const e of events) {
    const k = eventDate(e);
    byDay.set(k, (byDay.get(k) || 0) + 1);
  }
  let html = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((d) => `<span class="cal-dow">${d}</span>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = toISO(d);
    const nEv = byDay.get(iso) || 0;
    const tasks = tasksOn(iso);
    const dots = [];
    for (let k = 0; k < Math.min(nEv, 3); k++) dots.push('<i></i>');
    for (let k = 0; k < Math.min(tasks.length, 3); k++) dots.push(`<i class="task ${iso < today ? 'late' : ''}"></i>`);
    const extra = nEv + tasks.length - dots.length;
    const cls = ['day', d.getMonth() !== month.getMonth() ? 'out' : '', iso === today ? 'today' : '', iso === selected ? 'sel' : ''].join(' ');
    html += `<button class="${cls}" data-date="${iso}" aria-label="${d.getDate()} de ${MESES_LARGOS[d.getMonth()]}"><span class="num">${d.getDate()}</span><span class="dots">${dots.join('')}${extra > 0 ? `<span class="more">+${extra}</span>` : ''}</span></button>`;
  }
  grid.innerHTML = html;
  if (dir && motionOK()) animate(grid, [{ opacity: 0, transform: `translateX(${dir * 24}px)` }, { opacity: 1, transform: 'none' }], { duration: 320, fill: 'none' });
}

function timeOf(e) {
  if (e.allDay) return '<time>Todo<small>el día</small></time>';
  const s = new Date(e.start);
  const en = new Date(e.end);
  const f = (d) => hour12(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  const mins = Math.round((en - s) / 60000);
  const [hm, ...suf] = f(s).split(' ');
  return `<time>${hm}<small>${suf.join(' ')} · ${mins >= 60 && mins % 60 === 0 ? `${mins / 60} h` : `${mins} min`}</small></time>`;
}

function itemsFor(iso) {
  const evs = events.filter((e) => eventDate(e) === iso).map((e) => ({ kind: 'event', sort: e.allDay ? '00:00' : new Date(e.start).toTimeString().slice(0, 5), e }));
  const tks = tasksOn(iso).map((t) => ({ kind: 'task', sort: t.dueTime || '00:00', t }));
  return [...evs, ...tks].sort((a, b) => a.sort.localeCompare(b.sort));
}

function itemHTML(it, i) {
  const delay = `style="animation-delay:${Math.min(i, 10) * 35}ms"`;
  if (it.kind === 'task') {
    const t = it.t;
    return `<button class="item kind-task" data-task="${esc(t.id)}" ${delay}>
      <time>${t.dueTime ? `${hour12(t.dueTime).split(' ')[0]}<small>${hour12(t.dueTime).split(' ').slice(1).join(' ')}</small>` : 'Sin<small>hora</small>'}</time>
      <span style="min-width:0"><div class="item-title"><span class="kind"></span>${esc(t.title)}</div><div class="item-sub">Tarea · ${esc(columnName(t.column))}${t.calendarEventId ? ' · en tu calendario' : ''}</div></span>
      <span class="chip">${icon('board', 13)}Abrir</span>
    </button>`;
  }
  const e = it.e;
  return `<div class="item" data-event="${esc(e.id)}" ${delay}>
    ${timeOf(e)}
    <span style="min-width:0"><div class="item-title"><span class="kind"></span>${esc(e.title)}</div><div class="item-sub">${esc(e.description ? e.description.replace(/\s+/g, ' ').slice(0, 90) : e.fromPupitre ? 'Creado desde Pupitre' : 'Google Calendar')}</div></span>
    <span class="row">
      ${e.link ? `<button class="icon-btn sm" data-open="${esc(e.link)}" title="Abrir en Google Calendar">${icon('external', 15)}</button>` : ''}
      <button class="icon-btn sm" data-del="${esc(e.id)}" title="Borrar evento">${icon('trash', 15)}</button>
    </span>
  </div>`;
}

function renderDay() {
  const d = fromISO(selected);
  const today = todayISO();
  const label = selected === today ? `Hoy, ${d.getDate()} de ${MESES_LARGOS[d.getMonth()]}` : `${DIAS_LARGOS[d.getDay()]} ${d.getDate()} de ${MESES_LARGOS[d.getMonth()]}`;
  $('#agDay', root).textContent = label;

  const conn = $('#agConnect', root);
  const g = app.secrets?.google;
  if (!g?.connected) {
    conn.innerHTML = `<div class="connect-card">
      <h4>Conecta tu Google Calendar</h4>
      <p>Lo que agendes aquí aparecerá en tu Android con su notificación. Mientras tanto ves tus tareas con fecha.</p>
      <button class="btn btn-sm btn-primary" data-a="settings">${icon('google', 15)}Conectar en Ajustes</button>
    </div>`;
    conn.querySelector('[data-a="settings"]').addEventListener('click', () => emit('open-settings', 'google'));
  } else if (loadError) {
    conn.innerHTML = `<div class="connect-card"><h4>No pude leer tu calendario</h4><p>${esc(loadError)}</p><button class="btn btn-sm" data-a="retry">${icon('refresh', 15)}Reintentar</button></div>`;
    conn.querySelector('[data-a="retry"]').addEventListener('click', () => load(true));
  } else {
    conn.innerHTML = '';
  }

  const items = $('#agItems', root);
  const list = itemsFor(selected);
  let html = '';
  if (loading && !events.length) html += '<div class="item" style="opacity:.6"><time>…</time><span class="item-sub">Cargando tu agenda…</span><span></span></div>';
  if (list.length) html += list.map(itemHTML).join('');
  else if (!loading) html += `<div class="col-empty">Nada para este día. ${g?.connected ? 'Crea un evento o recordatorio con el botón de arriba.' : ''}</div>`;

  // Lo que viene en los próximos 14 días.
  const upcoming = [];
  for (let k = 1; k <= 14; k++) {
    const dd = fromISO(today);
    dd.setDate(dd.getDate() + k);
    const iso = toISO(dd);
    if (iso === selected) continue;
    for (const it of itemsFor(iso)) upcoming.push({ ...it, iso });
  }
  if (upcoming.length) {
    html += '<p class="section-label">Próximos 14 días</p>';
    let lastIso = '';
    upcoming.slice(0, 18).forEach((it, i) => {
      if (it.iso !== lastIso) {
        const dd = fromISO(it.iso);
        html += `<p class="help" style="margin:4px 0 0;font-size:12px;color:var(--muted)">${DIAS_LARGOS[dd.getDay()]} ${dd.getDate()}</p>`;
        lastIso = it.iso;
      }
      html += itemHTML(it, i + list.length);
    });
  }
  items.innerHTML = html;

  for (const b of $$('[data-task]', items)) b.addEventListener('click', () => openTask(b.dataset.task, b));
  for (const b of $$('[data-open]', items)) b.addEventListener('click', () => window.pupitre.openExternal(b.dataset.open));
  for (const b of $$('[data-del]', items)) {
    twoStep(b, {
      confirmText: '',
      onConfirm: async () => {
        try {
          await window.pupitre.calendar.remove(b.dataset.del);
          events = events.filter((e) => e.id !== b.dataset.del);
          toast('Evento borrado de tu calendario');
          renderGrid();
          renderDay();
        } catch (err) {
          toast(errMsg(err), { kind: 'error' });
        }
      },
    });
  }
}

// ----------------------------------------------------- nuevo evento

export function openEventForm(dateIso = todayISO()) {
  const g = app.secrets?.google;
  if (!g?.connected) {
    toast('Primero conecta tu Google Calendar en Ajustes.', { kind: 'error' });
    emit('open-settings', 'google');
    return;
  }
  const s = app.state.settings;
  const overlay = h(`<div class="overlay" role="dialog" aria-modal="true" aria-label="Nuevo evento">
    <form class="panel sm">
      <div class="panel-head"><h2>Evento o recordatorio</h2><button type="button" class="icon-btn" data-close>${icon('x', 18)}</button></div>
      <div class="panel-body" style="display:flex;flex-direction:column;gap:14px">
        <label class="field"><span>Título</span><input class="input" id="evTitle" required placeholder="Ej.: Llevar el informe"></label>
        <div class="row">
          <label class="field" style="flex:1"><span>Fecha</span><input type="date" class="input" id="evDate" required value="${dateIso}"></label>
          <label class="field" style="width:130px"><span>Hora</span><input type="time" class="input" id="evTime" value="08:00"></label>
        </div>
        <label class="set-row"><span class="switch"><input type="checkbox" id="evAllDay"><span></span></span><span class="grow">Todo el día</span></label>
        <div class="row">
          <label class="field" style="flex:1"><span>Duración</span>
            <select class="select" id="evDur">
              ${[[15, '15 min'], [30, '30 min'], [60, '1 hora'], [90, '1 h 30'], [120, '2 horas'], [180, '3 horas']].map(([v, l]) => `<option value="${v}" ${v === s.eventMinutes ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
          <label class="field" style="flex:1"><span>Aviso en el teléfono</span>
            <select class="select" id="evRem">
              ${[[0, 'A la hora exacta'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes'], [60, '1 hora antes'], [1440, '1 día antes']].map(([v, l]) => `<option value="${v}" ${v === s.reminderMinutes ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
        </div>
        <label class="field"><span>Notas</span><textarea class="textarea" id="evDesc" style="min-height:64px" placeholder="Opcional"></textarea></label>
      </div>
      <div class="panel-foot"><span class="grow help" style="font-size:12px;color:var(--faint)">Se guarda en tu Google Calendar principal.</span><button type="submit" class="btn btn-primary" id="evSave">${icon('calPlus', 16)}Agendar</button></div>
    </form>
  </div>`);
  document.getElementById('modalRoot').append(overlay);
  const form = overlay.querySelector('form');
  animate(form, [{ transform: 'translateY(20px) scale(.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 360, fill: 'none' });
  const allDay = $('#evAllDay', overlay);
  allDay.addEventListener('change', () => {
    $('#evTime', overlay).disabled = allDay.checked;
    $('#evDur', overlay).disabled = allDay.checked;
  });
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    overlay.classList.add('closing');
    setTimeout(() => overlay.remove(), motionOK() ? 200 : 0);
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) close(); });
  $('[data-close]', overlay).addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#evSave', overlay);
    btn.classList.add('loading');
    try {
      const evt = {
        title: $('#evTitle', overlay).value.trim(),
        date: $('#evDate', overlay).value,
        time: allDay.checked ? undefined : $('#evTime', overlay).value || undefined,
        allDay: allDay.checked,
        minutes: Number($('#evDur', overlay).value),
        reminder: allDay.checked ? undefined : Number($('#evRem', overlay).value),
        description: $('#evDesc', overlay).value.trim(),
      };
      await window.pupitre.calendar.create(evt);
      toast(`Agendado: ${evt.title}. Te llegará el aviso al teléfono.`, { kind: 'ok' });
      close();
      selected = evt.date;
      const sd = fromISO(evt.date);
      month = new Date(sd.getFullYear(), sd.getMonth(), 1);
      await load(true);
      renderGrid();
      renderDay();
    } catch (err) {
      btn.classList.remove('loading');
      toast(errMsg(err), { kind: 'error', timeout: 6000 });
    }
  });
  setTimeout(() => $('#evTitle', overlay).focus(), 50);
}
