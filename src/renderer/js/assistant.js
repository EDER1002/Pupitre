// Asistente con Claude: chat con respuestas en vivo y acciones sobre tu Pupitre.
import { app, on, emit, refreshSecrets, saveSettings } from './ctx.js';
import { $, $$, h, esc, toast, errMsg, autosize } from './ui.js';
import { icon } from './icons.js';
import { renderMarkdown } from './md.js';
import { openTask } from './task-modal.js';
import { openNote } from './notes.js';

let root;
let scroller;
let inner;
let input;
let sendBtn;
let busy = false;
let current = null; // { el, segments: [{type:'text', text, el} | {type:'tools', el}] }
let renderQueued = false;

const DONE_LABELS = {
  listar_tareas: 'Revisé tus tareas',
  crear_tarea: 'Tarea creada',
  actualizar_tarea: 'Tarea actualizada',
  crear_evento: 'Agendado',
  ver_agenda: 'Revisé tu agenda',
  buscar_notas: 'Busqué en Obsidian',
  leer_nota: 'Leí la nota',
  crear_nota: 'Nota creada',
};

const SUGGESTIONS = [
  ['clock', '¿Qué tengo pendiente esta semana?'],
  ['board', 'Crea una tarea para estudiar el viernes a las 4 p. m. con prioridad alta'],
  ['bell', 'Recuérdame mañana a las 7 a. m. llevar el informe'],
  ['note', 'Busca en mis notas lo que tenga sobre compuertas lógicas y hazme un resumen'],
];

export function mount(el) {
  root = el;
  root.innerHTML = `<div class="chat">
    <div class="chat-scroll"><div class="chat-inner" id="chatInner"></div></div>
    <div class="composer-wrap">
      <form class="composer" id="composer">
        <textarea id="chatInput" rows="1" placeholder="Pídele al asistente crear tareas, agendar o buscar notas…"></textarea>
        <button class="btn btn-primary" id="chatSend" type="submit" title="Enviar (Enter)">${icon('send', 16)}</button>
      </form>
      <div class="composer-hint"><span><kbd>Enter</kbd> envía · <kbd>Shift Enter</kbd> nueva línea</span><span style="flex:1"></span><button class="btn btn-sm btn-ghost" id="chatReset">${icon('refresh', 14)}Nueva conversación</button></div>
    </div>
  </div>`;
  scroller = $('.chat-scroll', root);
  inner = $('#chatInner', root);
  input = $('#chatInput', root);
  sendBtn = $('#chatSend', root);
  autosize(input, 200);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  });
  $('#composer', root).addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) window.pupitre.claude.stop();
    else submit();
  });
  $('#chatReset', root).addEventListener('click', async () => {
    await window.pupitre.claude.reset();
    busy = false;
    current = null;
    setBusy(false);
    renderHello();
  });
  window.pupitre.claude.onEvent(onEvent);
  on('focus-composer', () => input.focus());
  on('secrets', () => { if (!inner.querySelector('.msg')) renderHello(); });
  renderHello();
}

function renderHello() {
  const hasKey = !!app.secrets?.ai?.ready;
  const name = app.state.settings.name;
  const who = app.state.settings.aiProvider === 'nvidia' ? 'El asistente' : 'Claude';
  inner.innerHTML = `<div class="chat-hello">
    <h2>${name ? `Hola, ${esc(name)}. ` : ''}¿Qué <span>organizamos</span> hoy?</h2>
    <p>${who} puede crear y mover tareas, agendar eventos y buscar o crear notas con tu autorización. Tus mensajes, historial y resultados locales autorizados pueden enviarse al proveedor de IA. Consulta tu agenda directamente en el calendario de Pupitre.</p>
    ${hasKey ? `<div class="suggestions">${SUGGESTIONS.map(([ic, t]) => `<button class="suggestion" data-s="${esc(t)}">${icon(ic, 17)}<span>${esc(t)}</span></button>`).join('')}</div>` : `
    <div class="connect-card key-card">
      <h4>Pega tu llave de Claude o de NVIDIA</h4>
      <p>Sirve cualquiera de las dos: una de Claude (<b>console.anthropic.com → API Keys</b>, empieza por <code>sk-ant-</code>, se paga aparte de Claude Pro) o una gratis de NVIDIA (<b>build.nvidia.com → API Keys</b>, empieza por <code>nvapi-</code>, la misma de OpenCode). Pupitre reconoce cuál es. Se guarda cifrada en tu computador.</p>
      <div class="row" style="width:100%">
        <input class="input" id="keyInput" type="password" placeholder="sk-ant-…  o  nvapi-…" autocomplete="off" spellcheck="false" style="flex:1;font-family:var(--f-mono)">
        <button class="btn btn-primary" id="keySave">${icon('key', 15)}Guardar</button>
      </div>
      <div class="row wrap">
        <button class="btn btn-sm btn-ghost" id="keyLinkNv">${icon('external', 14)}Abrir build.nvidia.com</button>
        <button class="btn btn-sm btn-ghost" id="keyLink">${icon('external', 14)}Abrir console.anthropic.com</button>
      </div>
    </div>`}
  </div>`;
  for (const b of $$('.suggestion', inner)) b.addEventListener('click', () => submit(b.dataset.s));
  if (!hasKey) {
    $('#keyLink', inner).addEventListener('click', () => window.pupitre.openExternal('https://console.anthropic.com/settings/keys'));
    $('#keyLinkNv', inner).addEventListener('click', () => window.pupitre.openExternal('https://build.nvidia.com/settings/api-keys'));
    const save = async () => {
      const v = $('#keyInput', inner).value.trim();
      if (!v) return;
      // Reconoce el proveedor por el comienzo de la llave.
      const provider = v.startsWith('nvapi-') ? 'nvidia' : v.startsWith('sk-ant-') ? 'claude' : null;
      if (!provider) {
        toast('No reconozco esa llave. Las de Claude empiezan por sk-ant- y las de NVIDIA por nvapi-.', { kind: 'error', timeout: 7000 });
        return;
      }
      const btn = $('#keySave', inner);
      btn.classList.add('loading');
      await window.pupitre.ai.setKey(provider, v);
      await saveSettings({ aiProvider: provider });
      const test = await window.pupitre.ai.test(provider);
      btn.classList.remove('loading');
      if (!test.ok) {
        toast(test.error, { kind: 'error', timeout: 8000 });
        return;
      }
      toast(provider === 'nvidia' ? 'Llave de NVIDIA guardada. ¡El asistente está listo!' : 'Llave guardada. ¡Claude está listo!', { kind: 'ok' });
      await refreshSecrets();
    };
    $('#keySave', inner).addEventListener('click', save);
    $('#keyInput', inner).addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
  }
}

function scrollDown(force = false) {
  const near = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160;
  if (force || near) scroller.scrollTo({ top: scroller.scrollHeight, behavior: force ? 'smooth' : 'auto' });
}

function setBusy(v) {
  busy = v;
  sendBtn.innerHTML = icon(v ? 'stop' : 'send', 16);
  sendBtn.title = v ? 'Detener' : 'Enviar (Enter)';
  sendBtn.classList.toggle('btn-danger', v);
}

function addUser(text) {
  const initial = (app.state.settings.name || 'Tú').trim().charAt(0).toUpperCase();
  const el = h(`<div class="msg msg-user"><div class="avatar">${esc(initial)}</div><div class="msg-body"></div></div>`);
  el.querySelector('.msg-body').textContent = text;
  inner.append(el);
}

function addAI() {
  const el = h(`<div class="msg msg-ai"><div class="avatar">${icon('spark', 17)}</div><div class="msg-body"><span class="typing"><i></i><i></i><i></i></span></div></div>`);
  inner.append(el);
  current = { el, body: el.querySelector('.msg-body'), segments: [], started: false };
}

function segment(type) {
  const last = current.segments[current.segments.length - 1];
  if (last && last.type === type) return last;
  if (!current.started) {
    current.body.innerHTML = '';
    current.started = true;
  }
  const seg = type === 'text'
    ? { type, text: '', el: h('<div class="seg-text"></div>') }
    : { type, el: h('<div class="tools"></div>'), chips: new Map() };
  current.body.append(seg.el);
  current.segments.push(seg);
  return seg;
}

function renderText() {
  renderQueued = false;
  if (!current) return;
  for (const s of current.segments) {
    if (s.type === 'text' && s.dirty) {
      s.el.innerHTML = renderMarkdown(s.text) + (s.live ? '<span class="caret"></span>' : '');
      s.dirty = false;
    }
  }
  scrollDown();
}

function onEvent(evt) {
  if (!current) return;
  if (evt.type === 'delta') {
    const seg = segment('text');
    seg.text += evt.text;
    seg.dirty = true;
    seg.live = true;
    if (!renderQueued) {
      renderQueued = true;
      requestAnimationFrame(renderText);
    }
  } else if (evt.type === 'tool') {
    for (const s of current.segments) if (s.type === 'text' && s.live) { s.live = false; s.dirty = true; }
    renderText();
    const seg = segment('tools');
    let chip = seg.chips.get(evt.id);
    if (!chip) {
      chip = h('<span class="tool"></span>');
      seg.chips.set(evt.id, chip);
      seg.el.append(chip);
    }
    chip.className = `tool ${evt.state}`;
    const ic = evt.state === 'running' ? 'refresh' : evt.state === 'ok' ? 'check' : 'x';
    const done = DONE_LABELS[evt.name] || evt.label;
    const label = evt.state === 'ok' ? (evt.summary ? `${done}: ${evt.summary}` : done) : evt.state === 'error' ? `${evt.label}: ${evt.summary}` : `${evt.label}…`;
    chip.innerHTML = `${icon(ic, 14)}<span>${esc(label)}</span>`;
    if (evt.taskId) {
      chip.dataset.task = evt.taskId;
      chip.title = 'Abrir tarea';
      chip.onclick = () => openTask(evt.taskId, chip);
    }
    if (evt.notePath) {
      chip.dataset.note = evt.notePath;
      chip.title = 'Abrir nota';
      chip.onclick = () => openNote(evt.notePath);
    }
    if (evt.name === 'crear_evento' && evt.state === 'ok') emit('secrets', app.secrets);
    scrollDown();
  } else if (evt.type === 'break') {
    // La siguiente parte de texto va después de las herramientas.
    current.segments.push({ type: 'sep' });
  } else if (evt.type === 'done' || evt.type === 'error') {
    for (const s of current.segments) if (s.type === 'text') { s.live = false; s.dirty = true; }
    renderText();
    if (evt.type === 'error') {
      if (!current.started) current.body.innerHTML = '';
      current.body.classList.add('err');
      current.body.insertAdjacentHTML('beforeend', `<p>${esc(evt.message)}</p>`);
    } else if (!current.started) {
      current.body.innerHTML = `<p style="color:var(--muted)">${evt.stopped ? 'Detenido.' : '(sin respuesta)'}</p>`;
    } else if (evt.stopped) {
      current.body.insertAdjacentHTML('beforeend', '<p style="color:var(--muted);font-size:12.5px">Detenido.</p>');
    }
    current = null;
    setBusy(false);
    scrollDown();
  }
}

async function submit(text) {
  const value = (text ?? input.value).trim();
  if (!value || busy) return;
  if (!app.secrets?.ai?.ready) {
    toast('Primero guarda tu llave de Claude o de NVIDIA.', { kind: 'error' });
    return;
  }
  if (!inner.querySelector('.msg')) inner.innerHTML = '';
  input.value = '';
  input.dispatchEvent(new Event('input'));
  addUser(value);
  addAI();
  setBusy(true);
  scrollDown(true);
  try {
    await window.pupitre.claude.send(value);
  } catch (err) {
    onEvent({ type: 'error', message: errMsg(err) });
  }
}
