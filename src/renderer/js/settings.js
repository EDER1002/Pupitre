// Ajustes: Claude, Google Calendar, Obsidian, YouTube Music y apariencia.
import { app, on, emit, refreshSecrets, saveSettings } from './ctx.js';
import { $, $$, h, esc, toast, errMsg, animate, motionOK, twoStep } from './ui.js';
import { icon } from './icons.js';
import { logout as ytmLogout } from './music.js';

let openOverlay = null;
const SKINS = [
  { id: 'clasico', name: 'Clásico', desc: 'Papel de ingeniería o tablero de salón.' },
  { id: 'cromo', name: 'Cromo Y2K', desc: 'Aluminio, holográfico y un deck con pantalla CRT.' },
  { id: 'codigo', name: 'Código', desc: 'Verde fósforo, terminal y lluvia de caracteres.' },
  { id: 'ejecutivo', name: 'Ejecutivo', desc: 'Tarjeta color hueso, negro y una gota carmesí.' },
];
on('open-settings', (section) => openSettings(section));

const state = (on2, text) => `<span class="chip state ${on2 ? 'ok' : ''}">${on2 ? icon('check', 13) : ''}${esc(text)}</span>`;

export function openSettings(section) {
  if (openOverlay) return;
  const s = app.state.settings;
  const sec = app.secrets;
  const prov = s.aiProvider === 'nvidia' ? 'nvidia' : 'claude';
  const overlay = h(`<div class="overlay" role="dialog" aria-modal="true" aria-label="Ajustes">
    <div class="panel settings-panel md">
      <div class="panel-head"><h2>Ajustes</h2><button class="icon-btn" data-close title="Cerrar (Esc)">${icon('x', 18)}</button></div>
      <div class="panel-body">

        <section class="set-section" id="sec-look">
          <h3>${icon('edit', 18)}Estilo</h3>
          <p class="help">Cambia toda la apariencia. Cada estilo trae su propio reproductor en la esquina de la música y su escena 3D de fondo.</p>
          <div class="skin-grid" id="stSkin">
            ${SKINS.map((k) => `<button class="skin-pick" data-skin="${k.id}" aria-pressed="${(s.skin || 'clasico') === k.id}">
              <span class="sp-art sp-${k.id}" aria-hidden="true"><i class="sp-rail"></i><i class="sp-col"><i></i><i></i></i><i class="sp-col"><i></i></i><i class="sp-deck"><i></i></i></span>
              <b>${esc(k.name)}</b><small>${esc(k.desc)}</small>
            </button>`).join('')}
          </div>
          <div class="row wrap">
            <div class="segmented" id="stTheme" ${(s.skin || 'clasico') === 'clasico' ? '' : 'hidden'}><span class="seg-thumb"></span>
              <button data-t="system">Sistema</button><button data-t="light">Papel</button><button data-t="dark">Tablero</button>
            </div>
            <span style="flex:1"></span>
            <label class="set-row" title="Fondo animado en 3D, confeti al terminar tareas y tarjetas que se inclinan"><span class="switch"><input type="checkbox" id="stFx3d" ${s.effects3d !== false ? 'checked' : ''}><span></span></span><span>Efectos 3D</span></label>
            <label class="set-row"><span class="switch"><input type="checkbox" id="stMotion" ${s.reduceMotion ? 'checked' : ''}><span></span></span><span>Menos animaciones</span></label>
          </div>
        </section>

        <section class="set-section" id="sec-claude">
          <h3>${icon('spark', 18)}Asistente de IA ${state(sec.ai.ready, sec.ai.ready ? (prov === 'nvidia' ? 'NVIDIA lista' : 'Claude listo') : 'Sin llave')}</h3>
          <p class="help">Elige con qué IA trabaja el asistente. Tus mensajes e historial se envían al proveedor elegido tras confirmar. Las herramientas requieren autorización local. La consulta de la agenda de Google desde IA está deshabilitada; el calendario normal sigue disponible.</p>
          <div class="segmented" id="stProv"><span class="seg-thumb"></span>
            <button data-p="claude">Claude</button><button data-p="nvidia">NVIDIA (gratis)</button>
          </div>

          <div class="ai-pane" data-pane="claude" ${prov === 'claude' ? '' : 'hidden'}>
            <p class="help">Usa la API de Anthropic con tu propia llave (se paga aparte de Claude Pro). Créala en <code>console.anthropic.com → API Keys</code>.</p>
            <div class="row">
              <input class="input" id="stKey" type="password" placeholder="${sec.ai.claude ? 'Llave guardada · pega otra para cambiarla' : 'sk-ant-…'}" autocomplete="off" spellcheck="false" style="flex:1;font-family:var(--f-mono)">
              <button class="btn" id="stKeySave">${icon('key', 15)}Guardar</button>
              <button class="btn btn-ghost" id="stKeyTest" ${sec.ai.claude ? '' : 'disabled'}>Probar</button>
            </div>
            <label class="field"><span>Modelo de Claude</span>
              <select class="select" id="stModel">${app.info.models.map((m) => `<option value="${esc(m.id)}" ${m.id === s.claudeModel ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
            </label>
            ${sec.ai.claude ? '<div class="row"><button class="btn btn-sm btn-ghost btn-danger" id="stKeyDel">Quitar llave de Claude</button></div>' : ''}
          </div>

          <div class="ai-pane" data-pane="nvidia" ${prov === 'nvidia' ? '' : 'hidden'}>
            <p class="help">Las llaves gratis de NVIDIA (las mismas que usas con OpenCode). Créala en <code>build.nvidia.com</code> → tu perfil → <b>API Keys</b>; empieza por <code>nvapi-</code>. Trae créditos gratis y un límite de unas 40 solicitudes por minuto.</p>
            <div class="row">
              <input class="input" id="stNvKey" type="password" placeholder="${sec.ai.nvidia ? 'Llave guardada · pega otra para cambiarla' : 'nvapi-…'}" autocomplete="off" spellcheck="false" style="flex:1;font-family:var(--f-mono)">
              <button class="btn" id="stNvSave">${icon('key', 15)}Guardar</button>
              <button class="btn btn-ghost" id="stNvTest" ${sec.ai.nvidia ? '' : 'disabled'}>Probar</button>
            </div>
            <label class="field"><span>Modelo de NVIDIA</span>
              <div class="row">
                <input class="input" id="stNvModel" list="stNvModels" value="${esc(s.nvidiaModel || '')}" spellcheck="false" style="flex:1;font-family:var(--f-mono);font-size:12.5px">
                <button class="btn btn-sm" id="stNvLoad" ${sec.ai.nvidia ? '' : 'disabled'} title="Trae la lista de modelos disponibles para tu llave">${icon('refresh', 14)}Cargar modelos</button>
              </div>
              <datalist id="stNvModels">${(app.info.nvidiaModels || []).map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('')}</datalist>
            </label>
            <p class="help" style="margin-top:-4px">Sugeridos: ${(app.info.nvidiaModels || []).slice(0, 3).map((m) => `<button class="link-btn" data-nvm="${esc(m.id)}">${esc(m.label.replace(/ \(.*\)/, ''))}</button>`).join(' · ')}. Si un modelo no puede usar herramientas, el asistente te avisa y solo conversa.</p>
            ${sec.ai.nvidia ? '<div class="row"><button class="btn btn-sm btn-ghost btn-danger" id="stNvDel">Quitar llave de NVIDIA</button></div>' : ''}
          </div>

          <label class="field"><span>Tu nombre (para saludarte)</span><input class="input" id="stName" value="${esc(s.name)}" placeholder="Opcional"></label>
        </section>

        <section class="set-section" id="sec-google">
          <h3>${icon('calendar', 18)}Google Calendar ${state(sec.google.connected, sec.google.connected ? sec.google.email || 'Conectado' : sec.google.configured ? 'Falta conectar' : 'Sin configurar')}</h3>
          <p class="help">Tu Android ya sincroniza Google Calendar: lo que agendes desde Pupitre te llega al teléfono con su aviso. Google exige un "ID de cliente" propio (gratis, 5 minutos).</p>
          <details class="guide" ${sec.google.configured ? '' : 'open'}>
            <summary>Cómo conseguir el ID de cliente ${icon('chevD', 15)}</summary>
            <ol class="steps">
              <li>Entra a <code>console.cloud.google.com</code> y crea un proyecto (ej. "Pupitre").</li>
              <li>En <b>APIs y servicios → Biblioteca</b>, busca <b>Google Calendar API</b> y dale <b>Habilitar</b>.</li>
              <li>En <b>Pantalla de consentimiento de OAuth</b>: tipo <b>Externo</b>, ponle nombre, tu correo, y en <b>Usuarios de prueba</b> agrega tu Gmail.</li>
              <li>En <b>Credenciales → Crear credenciales → ID de cliente de OAuth</b>, elige <b>App de escritorio</b>.</li>
              <li>Copia el <b>ID de cliente</b> y el <b>Secreto del cliente</b> aquí abajo y dale <b>Conectar con Google</b>.</li>
              <li>Opcional: en la pantalla de consentimiento, <b>Publicar app</b> evita que Google te pida volver a entrar cada 7 días (verás un aviso de "app no verificada": es tu propia app, puedes continuar).</li>
            </ol>
          </details>
          <div class="set-grid">
            <label class="field"><span>ID de cliente</span><input class="input" id="stGid" placeholder="${sec.google.configured ? esc(sec.google.clientIdHint) : '…apps.googleusercontent.com'}" autocomplete="off" spellcheck="false"></label>
            <label class="field"><span>Secreto del cliente</span><input class="input" id="stGsecret" type="password" placeholder="${sec.google.configured ? 'Guardado' : 'GOCSPX-…'}" autocomplete="off" spellcheck="false"></label>
          </div>
          <div class="row wrap">
            <button class="btn btn-primary" id="stGconnect" ${sec.google.connected ? 'hidden' : ''}>${icon('google', 16)}<span>Conectar con Google</span></button>
            <button class="btn" id="stGcancel" hidden>Cancelar</button>
            <button class="btn btn-ghost btn-danger" id="stGdisconnect" ${sec.google.connected ? '' : 'hidden'}>Desconectar</button>
            <button class="btn btn-ghost" id="stGlink">${icon('external', 14)}Abrir Google Cloud</button>
          </div>
          <div class="set-grid">
            <label class="field"><span>Aviso por defecto</span>
              <select class="select" id="stRem">${[[0, 'A la hora exacta'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes'], [60, '1 hora antes'], [1440, '1 día antes']].map(([v, l]) => `<option value="${v}" ${v === s.reminderMinutes ? 'selected' : ''}>${l}</option>`).join('')}</select>
            </label>
            <label class="field"><span>Duración de eventos</span>
              <select class="select" id="stDur">${[[15, '15 min'], [30, '30 min'], [60, '1 hora'], [90, '1 h 30'], [120, '2 horas']].map(([v, l]) => `<option value="${v}" ${v === s.eventMinutes ? 'selected' : ''}>${l}</option>`).join('')}</select>
            </label>
          </div>
        </section>

        <section class="set-section" id="sec-obsidian">
          <h3>${icon('obsidian', 18)}Obsidian <span class="state" id="stVaultState"></span></h3>
          <p class="help">Elige la carpeta de tu bóveda. Cada tarea se guarda como nota con el formato <code>- [ ] tarea 📅 fecha</code> (compatible con el plugin Tasks). Si la marcas en Obsidian, se marca aquí.</p>
          <div class="row"><span class="path" id="stVault">${esc(s.vaultPath || 'Sin bóveda')}</span><button class="btn" id="stVaultPick">${icon('folder', 15)}Elegir carpeta</button>${s.vaultPath ? `<button class="icon-btn" id="stVaultClear" title="Desconectar bóveda">${icon('x', 16)}</button>` : ''}</div>
          <label class="set-row"><span class="switch"><input type="checkbox" id="stSync" ${s.syncTasksToVault ? 'checked' : ''}><span></span></span><span class="grow">Guardar mis tareas como notas<small>Las de ejemplo no se guardan.</small></span><button class="btn btn-sm" id="stSyncNow">${icon('refresh', 14)}Sincronizar ahora</button></label>
          <div class="set-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
            <label class="field"><span>Carpeta de tareas</span><input class="input" id="stTF" value="${esc(s.tasksFolder)}"></label>
            <label class="field"><span>Carpeta de imágenes</span><input class="input" id="stAF" value="${esc(s.attachmentsFolder)}"></label>
            <label class="field"><span>Notas nuevas</span><input class="input" id="stNF" value="${esc(s.notesFolder)}"></label>
          </div>
        </section>

        <section class="set-section" id="sec-music">
          <h3>${icon('music', 18)}YouTube Music</h3>
          <p class="help">Corre dentro de Pupitre con su propia sesión, sin abrir el navegador. Inicia sesión una vez en el panel y queda guardada.</p>
          <label class="set-row"><span class="switch"><input type="checkbox" id="stAd" ${s.adSkip !== false ? 'checked' : ''}><span></span></span><span class="grow">Saltar anuncios (tu ytm-ad-skipper)<small>Silencia el anuncio, lo acelera x16 y lo adelanta al final. Lleva ${s.adsSkipped || 0} saltados.</small></span></label>
          <label class="set-row"><span class="switch"><input type="checkbox" id="stAdB" ${s.adSkipFallback !== false ? 'checked' : ''}><span></span></span><span class="grow">Plan B si se atasca<small>Pasa a la siguiente canción y vuelve a la anterior.</small></span></label>
          <div class="row"><button class="btn btn-sm btn-ghost btn-danger" id="stYtmOut">Cerrar sesión de YouTube Music</button></div>
        </section>

        <section class="set-section">
          <h3>${icon('folder', 18)}Tus datos</h3>
          <p class="help">Todo se guarda en tu computador, en <code>${esc(app.info.dataDir)}</code>. Hay una copia automática por día (se guardan 7). ${sec.encrypted ? 'Llavero del sistema disponible para cifrar llaves y tokens.' : 'Llaves y tokens bloqueados: configura GNOME Keyring o KWallet y reinicia Pupitre.'}</p>
          <div class="row wrap">
            ${app.state.tasks.some((t) => t.example) ? '<button class="btn btn-sm" id="stEx">Borrar tareas de ejemplo</button>' : ''}
            <span style="flex:1"></span>
            <span class="help" style="font:500 11.5px var(--f-mono);color:var(--faint)">Pupitre ${esc(app.info.version)} · Eder Rosadas</span>
          </div>
        </section>
      </div>
    </div>
  </div>`);
  document.getElementById('modalRoot').append(overlay);
  openOverlay = overlay;
  const panel = $('.panel', overlay);
  animate(panel, [{ transform: 'translateY(24px) scale(.97)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, fill: 'none' });
  if (section) setTimeout(() => $(`#sec-${section}`, overlay)?.scrollIntoView({ behavior: motionOK() ? 'smooth' : 'auto', block: 'start' }), 120);

  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    overlay.classList.add('closing');
    animate(panel, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px) scale(.97)', opacity: 0 }], { duration: 200 });
    setTimeout(() => {
      overlay.remove();
      openOverlay = null;
    }, motionOK() ? 200 : 0);
    if (googlePending) window.pupitre.google.cancel();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) close(); });
  $('[data-close]', overlay).addEventListener('click', close);
  const reopen = async (sec2) => {
    await refreshSecrets();
    overlay.remove();
    openOverlay = null;
    document.removeEventListener('keydown', onKey, true);
    openSettings(sec2);
    const p = $('.overlay .panel');
    if (p) p.getAnimations().forEach((a) => a.finish());
  };
  const busy = (btn, on2) => {
    btn.classList.toggle('loading', on2);
    btn.disabled = on2;
  };

  // ---- Asistente de IA
  const provEl = $('#stProv', overlay);
  const provThumb = $('.seg-thumb', provEl);
  const paintProv = (p) => {
    for (const b of $$('button', provEl)) b.setAttribute('aria-pressed', b.dataset.p === p);
    for (const pane of $$('.ai-pane', overlay)) pane.hidden = pane.dataset.pane !== p;
    const a = $(`button[data-p="${p}"]`, provEl);
    requestAnimationFrame(() => { provThumb.style.left = `${a.offsetLeft}px`; provThumb.style.width = `${a.offsetWidth}px`; });
  };
  paintProv(prov);
  provEl.addEventListener('click', async (e) => {
    const p = e.target.closest('button[data-p]')?.dataset.p;
    if (!p) return;
    paintProv(p);
    await saveSettings({ aiProvider: p });
    await refreshSecrets();
  });

  const saveKey = async (provider, input, btn, label) => {
    const v = input.value.trim();
    if (!v) return;
    if (provider === 'claude' && v.startsWith('nvapi-')) {
      toast('Esa es una llave de NVIDIA: pégala en la pestaña NVIDIA.', { kind: 'error' });
      return;
    }
    if (provider === 'nvidia' && v.startsWith('sk-ant-')) {
      toast('Esa es una llave de Claude: pégala en la pestaña Claude.', { kind: 'error' });
      return;
    }
    busy(btn, true);
    await window.pupitre.ai.setKey(provider, v);
    await saveSettings({ aiProvider: provider });
    const res = await window.pupitre.ai.test(provider);
    busy(btn, false);
    if (res.ok) {
      toast(`Llave de ${label} guardada y probada`, { kind: 'ok' });
      reopen('claude');
    } else {
      toast(res.error, { kind: 'error', timeout: 8000 });
      await refreshSecrets();
    }
  };
  const testKey = async (provider, btn, label) => {
    busy(btn, true);
    const res = await window.pupitre.ai.test(provider);
    busy(btn, false);
    toast(res.ok ? `${label} responde bien (${res.model})` : res.error, { kind: res.ok ? 'ok' : 'error', timeout: 7000 });
  };
  $('#stKeySave', overlay).addEventListener('click', (e) => saveKey('claude', $('#stKey', overlay), e.currentTarget, 'Claude'));
  $('#stKeyTest', overlay).addEventListener('click', (e) => testKey('claude', e.currentTarget, 'Claude'));
  $('#stNvSave', overlay).addEventListener('click', (e) => saveKey('nvidia', $('#stNvKey', overlay), e.currentTarget, 'NVIDIA'));
  $('#stNvTest', overlay).addEventListener('click', (e) => testKey('nvidia', e.currentTarget, 'NVIDIA'));
  const del = $('#stKeyDel', overlay);
  if (del) twoStep(del, { confirmText: '¿Quitar la llave?', onConfirm: async () => { await window.pupitre.ai.setKey('claude', ''); toast('Llave de Claude quitada'); reopen('claude'); } });
  const nvDel = $('#stNvDel', overlay);
  if (nvDel) twoStep(nvDel, { confirmText: '¿Quitar la llave?', onConfirm: async () => { await window.pupitre.ai.setKey('nvidia', ''); toast('Llave de NVIDIA quitada'); reopen('claude'); } });
  $('#stModel', overlay).addEventListener('change', (e) => saveSettings({ claudeModel: e.target.value }));
  const nvModel = $('#stNvModel', overlay);
  nvModel.addEventListener('change', () => {
    const v = nvModel.value.trim();
    if (v) saveSettings({ nvidiaModel: v }).then(() => toast(`Modelo de NVIDIA: ${v}`, { kind: 'ok', timeout: 2500 }));
  });
  for (const b of $$('[data-nvm]', overlay)) {
    b.addEventListener('click', () => {
      nvModel.value = b.dataset.nvm;
      nvModel.dispatchEvent(new Event('change'));
    });
  }
  $('#stNvLoad', overlay).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true);
    try {
      const ids = await window.pupitre.ai.models();
      const known = new Map((app.info.nvidiaModels || []).map((m) => [m.id, m.label]));
      $('#stNvModels', overlay).innerHTML = ids.map((id) => `<option value="${esc(id)}">${esc(known.get(id) || '')}</option>`).join('');
      toast(`${ids.length} modelos disponibles: haz clic en el campo y elige uno`, { kind: 'ok', timeout: 5000 });
      nvModel.focus();
    } catch (err) {
      toast(errMsg(err), { kind: 'error', timeout: 7000 });
    }
    busy(btn, false);
  });
  $('#stName', overlay).addEventListener('change', (e) => saveSettings({ name: e.target.value.trim() }));

  // ---- Google
  let googlePending = false;
  const saveClient = async () => {
    const id = $('#stGid', overlay).value.trim();
    const secret = $('#stGsecret', overlay).value.trim();
    if (id || secret) {
      await window.pupitre.google.setClient(id || undefined, secret || undefined);
      $('#stGid', overlay).value = '';
      $('#stGsecret', overlay).value = '';
    }
  };
  $('#stGconnect', overlay).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    await saveClient();
    const st = await refreshSecrets();
    if (!st.google.configured) {
      toast('Pega primero el ID de cliente y el secreto.', { kind: 'error' });
      return;
    }
    googlePending = true;
    busy(btn, true);
    btn.querySelector('span').textContent = 'Acepta en tu navegador…';
    $('#stGcancel', overlay).hidden = false;
    try {
      const res = await window.pupitre.google.connect();
      toast(`Google Calendar conectado${res.email ? ` (${res.email})` : ''}`, { kind: 'ok' });
      googlePending = false;
      reopen('google');
    } catch (err) {
      googlePending = false;
      busy(btn, false);
      btn.querySelector('span').textContent = 'Conectar con Google';
      $('#stGcancel', overlay).hidden = true;
      toast(errMsg(err), { kind: 'error', timeout: 7000 });
    }
  });
  $('#stGcancel', overlay).addEventListener('click', () => window.pupitre.google.cancel());
  twoStep($('#stGdisconnect', overlay), { confirmText: '¿Desconectar?', onConfirm: async () => { await window.pupitre.google.disconnect(); toast('Google Calendar desconectado'); reopen('google'); } });
  $('#stGlink', overlay).addEventListener('click', () => window.pupitre.openExternal('https://console.cloud.google.com/apis/credentials'));
  for (const id of ['stGid', 'stGsecret']) $(`#${id}`, overlay).addEventListener('change', async () => { await saveClient(); await refreshSecrets(); toast('Datos de Google guardados', { kind: 'ok', timeout: 2000 }); });
  $('#stRem', overlay).addEventListener('change', (e) => saveSettings({ reminderMinutes: Number(e.target.value) }));
  $('#stDur', overlay).addEventListener('change', (e) => saveSettings({ eventMinutes: Number(e.target.value) }));

  // ---- Obsidian
  const vaultState = async () => {
    const st = await window.pupitre.vault.status();
    const el = $('#stVaultState', overlay);
    if (!st.vaultPath) el.innerHTML = state(false, 'Sin bóveda');
    else if (!st.exists) el.innerHTML = '<span class="chip late">La carpeta no existe</span>';
    else el.innerHTML = state(true, st.isObsidian ? `${st.name} · ${st.notes} notas` : `${st.name} (sin .obsidian)`);
  };
  vaultState();
  $('#stVaultPick', overlay).addEventListener('click', async () => {
    const dir = await window.pupitre.vault.pick();
    if (!dir) return;
    await saveSettings({ vaultPath: dir });
    toast('Bóveda conectada', { kind: 'ok' });
    reopen('obsidian');
  });
  $('#stVaultClear', overlay)?.addEventListener('click', async () => {
    await saveSettings({ vaultPath: '' });
    reopen('obsidian');
  });
  $('#stSync', overlay).addEventListener('change', (e) => saveSettings({ syncTasksToVault: e.target.checked }));
  $('#stSyncNow', overlay).addEventListener('click', async (e) => {
    busy(e.currentTarget, true);
    try {
      await window.pupitre.vault.sync();
      toast('Bóveda sincronizada', { kind: 'ok' });
      vaultState();
    } catch (err) {
      toast(errMsg(err), { kind: 'error' });
    }
    busy(e.currentTarget, false);
  });
  const folder = (v) => v.trim().replace(/^\/+|\/+$/g, '').replace(/\.\.+/g, '') || null;
  $('#stTF', overlay).addEventListener('change', (e) => { const v = folder(e.target.value); if (v) saveSettings({ tasksFolder: v }); });
  $('#stAF', overlay).addEventListener('change', (e) => { const v = folder(e.target.value); if (v) saveSettings({ attachmentsFolder: v }); });
  $('#stNF', overlay).addEventListener('change', (e) => { const v = folder(e.target.value); if (v) saveSettings({ notesFolder: v }); });

  // ---- YouTube Music
  $('#stAd', overlay).addEventListener('change', (e) => saveSettings({ adSkip: e.target.checked }));
  $('#stAdB', overlay).addEventListener('change', (e) => saveSettings({ adSkipFallback: e.target.checked }));
  twoStep($('#stYtmOut', overlay), { confirmText: '¿Cerrar sesión?', onConfirm: async () => { await ytmLogout(); toast('Sesión de YouTube Music cerrada'); } });

  // ---- Apariencia
  const themeEl = $('#stTheme', overlay);
  const thumb = $('.seg-thumb', themeEl);
  const paintTheme = () => {
    const cur = app.state.settings.theme || 'system';
    for (const b of $$('button', themeEl)) b.setAttribute('aria-pressed', b.dataset.t === cur);
    const a = $(`button[data-t="${cur}"]`, themeEl);
    requestAnimationFrame(() => { thumb.style.left = `${a.offsetLeft}px`; thumb.style.width = `${a.offsetWidth}px`; });
  };
  paintTheme();
  const skinEl = $('#stSkin', overlay);
  skinEl.addEventListener('click', (e) => {
    const k = e.target.closest('.skin-pick')?.dataset.skin;
    if (!k || k === (app.state.settings.skin || 'clasico')) return;
    for (const b of $$('.skin-pick', skinEl)) b.setAttribute('aria-pressed', b.dataset.skin === k);
    themeEl.hidden = k !== 'clasico';
    const apply = () => saveSettings({ skin: k }).then(() => { if (k === 'clasico') paintTheme(); });
    if (document.startViewTransition && motionOK()) {
      document.documentElement.classList.add('vt-theme');
      const vt = document.startViewTransition(apply);
      vt.ready.catch(() => {});
      vt.finished.catch(() => {}).finally(() => document.documentElement.classList.remove('vt-theme'));
    } else apply();
  });
  themeEl.addEventListener('click', async (e) => {
    const t = e.target.closest('button[data-t]')?.dataset.t;
    if (!t) return;
    const apply = () => saveSettings({ theme: t }).then(paintTheme);
    if (document.startViewTransition && motionOK()) {
      document.documentElement.classList.add('vt-theme');
      const vt = document.startViewTransition(apply);
      vt.ready.catch(() => {});
      vt.finished.catch(() => {}).finally(() => document.documentElement.classList.remove('vt-theme'));
    } else apply();
  });
  $('#stMotion', overlay).addEventListener('change', (e) => saveSettings({ reduceMotion: e.target.checked }));
  $('#stFx3d', overlay).addEventListener('change', (e) => saveSettings({ effects3d: e.target.checked }));
  $('#stEx', overlay)?.addEventListener('click', async (e) => {
    const n = await window.pupitre.deleteExamples();
    e.currentTarget.remove();
    toast(`${n} tareas de ejemplo borradas`, { kind: 'ok' });
  });
}
