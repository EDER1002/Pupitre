'use strict';
/*
 * Asistente con Claude. Llama a la API de Anthropic directamente desde la app
 * (sin procesos extra) y le da herramientas para actuar sobre tus tareas,
 * tu Google Calendar y tu bóveda de Obsidian.
 */
const Anthropic = require('@anthropic-ai/sdk');
const { chat: oaChat, listModels: oaListModels, toOpenAITools } = require('./openai-compat');
const { isoDate, timeZone } = require('./util');

const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (equilibrado)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (rápido y barato)' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (el más capaz)' },
];

// Llaves gratis de NVIDIA (build.nvidia.com, las que se usan con OpenCode).
// La lista de modelos cambia seguido: en Ajustes se puede cargar la de tu cuenta.
const NVIDIA = {
  baseUrl: process.env.PUPITRE_NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1',
  models: [
    { id: 'meta/llama-3.3-70b-instruct', label: 'Llama 3.3 70B (estable, usa herramientas)' },
    { id: 'nvidia/nemotron-3-ultra-550b-a55b', label: 'Nemotron 3 Ultra (el más capaz)' },
    { id: 'nvidia/nemotron-3.5-lightning-30b-a3b', label: 'Nemotron 3.5 Lightning (rápido)' },
    { id: 'moonshotai/kimi-k2.6', label: 'Kimi K2.6' },
    { id: 'deepseek-ai/deepseek-v3.1', label: 'DeepSeek V3.1' },
    { id: 'meta/llama-3.1-70b-instruct', label: 'Llama 3.1 70B' },
  ],
};


const TOOLS = [
  {
    name: 'listar_tareas',
    description: 'Lista las tareas del tablero con id, título, columna, prioridad, fecha y etiquetas. Úsala antes de mover o editar una tarea si no conoces su id.',
    input_schema: {
      type: 'object',
      properties: {
        columna: { type: 'string', description: 'Nombre de la columna para filtrar (opcional).' },
        texto: { type: 'string', description: 'Texto a buscar en título o descripción (opcional).' },
      },
    },
  },
  {
    name: 'crear_tarea',
    description: 'Crea una tarea en el tablero.',
    input_schema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        descripcion: { type: 'string' },
        columna: { type: 'string', description: 'Nombre de la columna. Por defecto la primera.' },
        prioridad: { type: 'string', enum: ['baja', 'media', 'alta'] },
        fecha: { type: 'string', description: 'Fecha límite YYYY-MM-DD.' },
        hora: { type: 'string', description: 'Hora HH:MM en formato 24 h.' },
        etiquetas: { type: 'array', items: { type: 'string' } },
        lista: { type: 'array', items: { type: 'string' }, description: 'Subtareas de la lista de chequeo.' },
        al_calendario: { type: 'boolean', description: 'true para crear también el evento en Google Calendar.' },
      },
      required: ['titulo'],
    },
  },
  {
    name: 'actualizar_tarea',
    description: 'Cambia una tarea existente: moverla de columna, marcarla hecha, cambiar fecha, prioridad, título o descripción.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        titulo: { type: 'string' },
        descripcion: { type: 'string' },
        columna: { type: 'string', description: 'Nombre de la columna destino.' },
        prioridad: { type: 'string', enum: ['baja', 'media', 'alta'] },
        fecha: { type: ['string', 'null'], description: 'YYYY-MM-DD, o null para quitarla.' },
        hora: { type: ['string', 'null'] },
        etiquetas: { type: 'array', items: { type: 'string' } },
      },
      required: ['id'],
    },
  },
  {
    name: 'crear_evento',
    description: 'Crea un evento o recordatorio en el Google Calendar del usuario (le llega notificación al teléfono Android).',
    input_schema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        fecha: { type: 'string', description: 'YYYY-MM-DD' },
        hora: { type: 'string', description: 'HH:MM 24 h. Omitir para todo el día.' },
        duracion_minutos: { type: 'integer' },
        recordatorio_minutos: { type: 'integer', description: 'Minutos antes para la notificación. 0 = a la hora exacta.' },
        descripcion: { type: 'string' },
      },
      required: ['titulo', 'fecha'],
    },
  },
  {
    name: 'buscar_notas',
    description: 'Busca en las notas de Obsidian del usuario. Devuelve títulos, carpetas y fragmentos.',
    input_schema: {
      type: 'object',
      properties: { consulta: { type: 'string' } },
      required: ['consulta'],
    },
  },
  {
    name: 'leer_nota',
    description: 'Lee el contenido completo de una nota de Obsidian por su ruta relativa (la que devuelve buscar_notas).',
    input_schema: {
      type: 'object',
      properties: { ruta: { type: 'string' } },
      required: ['ruta'],
    },
  },
  {
    name: 'crear_nota',
    description: 'Crea una nota nueva en la bóveda de Obsidian, en Markdown.',
    input_schema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        contenido: { type: 'string', description: 'Markdown.' },
        carpeta: { type: 'string', description: 'Carpeta relativa en la bóveda (opcional).' },
      },
      required: ['titulo', 'contenido'],
    },
  },
];

const TOOL_LABELS = {
  listar_tareas: 'Revisando tus tareas',
  crear_tarea: 'Creando tarea',
  actualizar_tarea: 'Actualizando tarea',
  crear_evento: 'Agendando en Google Calendar',
  buscar_notas: 'Buscando en Obsidian',
  leer_nota: 'Leyendo nota',
  crear_nota: 'Creando nota',
};

function friendlyError(err) {
  const status = err?.status;
  const msg = String(err?.error?.error?.message || err?.message || '');
  if (status === 401) return 'La llave de Claude no es válida. Revísala en Ajustes → Claude.';
  if (status === 403) return 'Tu llave de Claude no tiene permiso para este modelo.';
  if (/credit balance/i.test(msg)) return 'Tu cuenta de la API de Claude no tiene saldo. Recarga en console.anthropic.com → Billing.';
  if (status === 'empty') return 'El modelo de NVIDIA no respondió. En Ajustes → Asistente dale «Cargar modelos» y elige otro (por ejemplo uno que diga "llama-3.3-70b-instruct").';
  if (status === 404) return 'Ese modelo no está disponible para tu llave. Cambia el modelo en Ajustes → Claude.';
  if (status === 429) return 'Claude está limitando las solicitudes. Espera un momento y vuelve a intentarlo.';
  if (status === 529 || status === 503) return 'Claude está saturado en este momento. Intenta de nuevo en unos segundos.';
  if (err?.name === 'APIConnectionError' || /fetch failed|ENOTFOUND|ECONNREFUSED/i.test(msg)) return 'No hay conexión con Claude. Revisa tu internet.';
  return msg || 'Algo falló al hablar con Claude.';
}

function friendlyNvidiaError(err) {
  const status = err?.status;
  const msg = String(err?.message || '');
  if (status === 401 || status === 403) return 'La llave de NVIDIA no es válida o no tiene acceso a este modelo. Revísala en Ajustes → Asistente.';
  if (status === 402) return 'Se acabaron los créditos de tu llave de NVIDIA. Puedes pedir más en build.nvidia.com o usar un modelo más pequeño.';
  if (status === 404) return 'Ese modelo no existe en NVIDIA. En Ajustes → Asistente dale «Cargar modelos» y elige uno de la lista.';
  if (status === 429) return 'NVIDIA permite unas 40 solicitudes por minuto. Espera un momento y vuelve a intentarlo.';
  if (status >= 500) return 'El servidor de NVIDIA está ocupado. Intenta de nuevo en unos segundos.';
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(msg)) return 'No hay conexión con NVIDIA. Revisa tu internet.';
  return msg || 'Algo falló al hablar con NVIDIA.';
}

const isAbort = (err) => err?.name === 'APIUserAbortError' || err?.name === 'AbortError' || /abort/i.test(err?.message || '');

class Assistant {
  constructor({ secrets, store, services }) {
    this.secrets = secrets;
    this.store = store;
    this.services = services;
    this.messages = []; // historial en formato Anthropic
    this.oaMessages = []; // historial en formato OpenAI (NVIDIA)
    this.current = null;
    this.controller = null;
  }

  provider() {
    return this.store.settings.aiProvider === 'nvidia' ? 'nvidia' : 'claude';
  }

  keyName(provider = this.provider()) {
    return provider === 'nvidia' ? 'nvidia.key' : 'claude.key';
  }

  hasKey(provider = this.provider()) {
    return this.secrets.has(this.keyName(provider));
  }

  setKey(key, provider = 'claude') {
    this.secrets.set(this.keyName(provider), String(key || '').trim());
    if (provider === 'claude') this.client = null;
  }

  status() {
    return { provider: this.provider(), claude: this.hasKey('claude'), nvidia: this.hasKey('nvidia'), ready: this.hasKey() };
  }

  nvidiaModel() {
    return this.store.settings.nvidiaModel || NVIDIA.models[0].id;
  }

  _client() {
    if (!this.client) {
      this.client = new Anthropic({ apiKey: this.secrets.get('claude.key'), maxRetries: 2 });
    }
    return this.client;
  }

  reset() {
    this.stop();
    this.messages = [];
    this.oaMessages = [];
  }

  stop() {
    if (this.current) {
      try { this.current.abort(); } catch { /* ya terminó */ }
    }
    if (this.controller) {
      try { this.controller.abort(); } catch { /* ya terminó */ }
    }
    this.current = null;
    this.controller = null;
  }

  async test(provider = this.provider()) {
    if (!this.hasKey(provider)) return { ok: false, error: 'Falta la llave.' };
    if (provider === 'nvidia') {
      try {
        const r = await oaChat({
          baseUrl: NVIDIA.baseUrl,
          key: this.secrets.get('nvidia.key'),
          stream: false,
          body: this._nvidiaBody({ messages: [{ role: 'user', content: 'Responde solo: listo' }], max_tokens: 32 }),
          signal: AbortSignal.timeout(60000),
        });
        return { ok: true, model: r.model || this.nvidiaModel() };
      } catch (err) {
        return { ok: false, error: friendlyNvidiaError(err) };
      }
    }
    try {
      const res = await this._client().messages.create({
        model: this.store.settings.claudeModel || MODELS[0].id,
        max_tokens: 16,
        messages: [{ role: 'user', content: 'Responde solo: listo' }],
      });
      return { ok: true, model: res.model };
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    }
  }

  async listNvidiaModels() {
    if (!this.hasKey('nvidia')) throw new Error('Primero guarda tu llave de NVIDIA.');
    try {
      const ids = await oaListModels({ baseUrl: NVIDIA.baseUrl, key: this.secrets.get('nvidia.key'), signal: AbortSignal.timeout(30000) });
      // Fuera los que no son de chat (embeddings, voz, reordenadores…).
      const skip = /embed|rerank|retriever|parakeet|whisper|canary|riva|tts|asr|clip|safety|guard|reward|nemoretriever|vila|paligemma|deplot|kosmos|neva|fuyu|cosmos|sdxl|flux|stable-diffusion|ocr|detector|segment/i;
      const chatIds = ids.filter((id) => !skip.test(id));
      const known = NVIDIA.models.map((m) => m.id);
      return [...known.filter((id) => chatIds.includes(id)), ...chatIds.filter((id) => !known.includes(id)).sort()];
    } catch (err) {
      throw new Error(friendlyNvidiaError(err));
    }
  }

  /**
   * Busca entre los modelos de la cuenta uno que responda de verdad.
   * NVIDIA retira modelos seguido y /models a veces lista algunos que dan 404.
   */
  async _pickWorkingNvidiaModel(exclude = []) {
    const key = this.secrets.get('nvidia.key');
    let ids = [];
    try { ids = await this.listNvidiaModels(); } catch { return null; }
    const prefer = [/llama-3\.3-70b-instruct/, /qwen.*instruct/, /deepseek-v[34]/, /kimi-k2/, /llama-3\.1-70b-instruct/, /nemotron.*(super|ultra)/, /mistral.*(large|medium)/, /gpt-oss/, /instruct/];
    const ranked = [];
    for (const re of prefer) for (const id of ids) if (re.test(id) && !ranked.includes(id)) ranked.push(id);
    for (const id of ids) if (!ranked.includes(id)) ranked.push(id);
    const prev = this.store.settings.nvidiaModel;
    for (const id of ranked.filter((x) => !exclude.includes(x)).slice(0, 8)) {
      try {
        this.store.settings.nvidiaModel = id;
        const r = await oaChat({
          baseUrl: NVIDIA.baseUrl, key, stream: false,
          body: this._nvidiaBody({ messages: [{ role: 'user', content: 'Responde solo: listo' }], max_tokens: 32 }),
          signal: AbortSignal.timeout(30000),
        });
        if ((r.text || '').trim()) {
          this.store.saveSettings({ nvidiaModel: id });
          return id;
        }
      } catch (err) {
        if (err?.status === 401 || err?.status === 402) break;
      }
    }
    this.store.settings.nvidiaModel = prev;
    return null;
  }

  _nvidiaBody(extra) {
    const model = this.nvidiaModel();
    const body = { model, temperature: 0.4, top_p: 0.95, max_tokens: 4096, ...extra };
    // Los Nemotron "piensan" en voz alta si no se les indica lo contrario.
    if (/nemotron/i.test(model)) body.chat_template_kwargs = { enable_thinking: false, force_nonempty_content: true };
    return body;
  }

  _system() {
    const now = new Date();
    const tz = timeZone();
    const fecha = now.toLocaleDateString('es-CO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: tz });
    const hora = now.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz });
    return [
      'Eres el asistente de Pupitre. Responde siempre en español, claro y breve.',
      `Hoy es ${fecha} (${isoDate(now)}), son las ${hora}, zona horaria ${tz}.`,
      'Solo usa herramientas a petición del usuario. Cada acción requiere confirmación local. Si se rechaza, no la repitas. La lectura de Google Calendar desde IA está deshabilitada; el usuario puede consultar su agenda en el calendario de Pupitre. No inventes eventos ni datos de notas.',
      'Puedes usar Markdown sencillo (listas, negrita). En expresiones de álgebra booleana escribe las negaciones con rayita arriba (Ā, B̄), no con apóstrofo.',
    ].join('\n\n');
  }

  async _runTool(name, input) {
    if (!TOOLS.some((tool) => tool.name === name) || !Object.hasOwn(this.services.tools, name)) {
      return { error: 'Herramienta no disponible.' };
    }
    try {
      if (typeof this.services.confirmTool !== 'function' || !await this.services.confirmTool(name)) {
        return { error: 'Acción no autorizada por el usuario.' };
      }
      return await this.services.tools[name](input || {});
    } catch {
      return { error: 'La acción no pudo completarse. Revisa la integración desde Pupitre.' };
    }
  }

  /**
   * Envía un mensaje. `emit` recibe eventos para la interfaz:
   * {type:'delta', text} · {type:'tool', id, name, label, state, summary} · {type:'done'} · {type:'error', message}
   */
  async send(text, emit) {
    if (!this.hasKey()) {
      emit({ type: 'error', message: this.provider() === 'nvidia' ? 'Pega tu llave de NVIDIA en Ajustes → Asistente.' : 'Pega tu llave de Claude o de NVIDIA en Ajustes → Asistente para usar el asistente.' });
      return;
    }
    if (this.provider() === 'nvidia') return this._sendNvidia(text, emit);
    this.stop();
    this.messages.push({ role: 'user', content: String(text) });
    // Recorta conversaciones largas (deja los últimos turnos).
    if (this.messages.length > 40) this.messages = this.messages.slice(-40);
    while (this.messages.length && (this.messages[0].role !== 'user' || typeof this.messages[0].content !== 'string')) this.messages.shift();

    const model = this.store.settings.claudeModel || MODELS[0].id;
    try {
      for (let round = 0; round < 8; round++) {
        const stream = this._client().messages.stream({
          model,
          max_tokens: 4096,
          system: this._system(),
          tools: TOOLS,
          messages: this.messages,
        });
        this.current = stream;
        stream.on('text', (delta) => emit({ type: 'delta', text: delta }));
        const msg = await stream.finalMessage();
        this.current = null;
        this.messages.push({ role: 'assistant', content: msg.content });
        if (msg.stop_reason !== 'tool_use') break;

        const results = [];
        for (const block of msg.content) {
          if (block.type !== 'tool_use') continue;
          emit({ type: 'tool', id: block.id, name: block.name, label: TOOL_LABELS[block.name] || block.name, state: 'running' });
          const result = await this._runTool(block.name, block.input);
          const ok = !result?.error;
          emit({
            type: 'tool',
            id: block.id,
            name: block.name,
            label: TOOL_LABELS[block.name] || block.name,
            state: ok ? 'ok' : 'error',
            summary: ok ? result?.resumen || '' : result.error,
            taskId: result?.tarea?.id,
            link: result?.enlace,
            notePath: result?.ruta,
          });
          results.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: JSON.stringify(result).slice(0, 60000),
            is_error: !ok,
          });
        }
        this.messages.push({ role: 'user', content: results });
        emit({ type: 'break' });
      }
      emit({ type: 'done' });
    } catch (err) {
      this.current = null;
      if (err?.name === 'APIUserAbortError' || /abort/i.test(err?.message || '')) {
        // Deja la conversación consistente: quita el turno sin respuesta.
        this._trimDangling();
        emit({ type: 'done', stopped: true });
        return;
      }
      this._trimDangling();
      emit({ type: 'error', message: friendlyError(err) });
    }
  }

  /** Ejecuta las herramientas pedidas y avisa a la interfaz. */
  async _runCalls(calls, emit) {
    const out = [];
    for (const c of calls) {
      emit({ type: 'tool', id: c.id, name: c.name, label: TOOL_LABELS[c.name] || c.name, state: 'running' });
      const result = c.badArgs ? { error: 'Los argumentos no eran JSON válido. Vuelve a intentarlo.' } : await this._runTool(c.name, c.input);
      const ok = !result?.error;
      emit({
        type: 'tool',
        id: c.id,
        name: c.name,
        label: TOOL_LABELS[c.name] || c.name,
        state: ok ? 'ok' : 'error',
        summary: ok ? result?.resumen || '' : result.error,
        taskId: result?.tarea?.id,
        link: result?.enlace,
        notePath: result?.ruta,
      });
      out.push({ id: c.id, ok, content: JSON.stringify(result).slice(0, 60000) });
    }
    return out;
  }

  async _sendNvidia(text, emit) {
    this.stop();
    const key = this.secrets.get('nvidia.key');
    this.oaMessages.push({ role: 'user', content: String(text) });
    if (this.oaMessages.length > 40) this.oaMessages = this.oaMessages.slice(-40);
    while (this.oaMessages.length && this.oaMessages[0].role !== 'user') this.oaMessages.shift();
    let tools = toOpenAITools(TOOLS);
    let warned = false;
    let switched = false;
    let emptyRetry = false;
    const tried = [];
    const switchModel = async (why) => {
      tried.push(this.nvidiaModel());
      emit({ type: 'tool', id: 'nvidia-switch', name: 'aviso', label: 'Buscando modelo', state: 'ok', summary: `${why}; probando otro modelo de tu cuenta…` });
      const id = await this._pickWorkingNvidiaModel(tried);
      if (!id) return false;
      switched = true;
      emit({ type: 'tool', id: 'nvidia-switched', name: 'aviso', label: 'Modelo cambiado', state: 'ok', summary: `ahora uso ${id} (puedes cambiarlo en Ajustes → Asistente)` });
      return true;
    };
    try {
      for (let round = 0; round < 8; round++) {
        this.controller = new AbortController();
        const base = this._nvidiaBody({
          messages: [{ role: 'system', content: this._system() }, ...this.oaMessages],
          ...(tools ? { tools, tool_choice: 'auto' } : {}),
        });
        let r;
        try {
          r = await oaChat({ baseUrl: NVIDIA.baseUrl, key, body: base, signal: this.controller.signal, onText: (t) => emit({ type: 'delta', text: t }) });
        } catch (err) {
          if (err?.status === 400 && tools && /tool|function/i.test(err.message)) {
            // Este modelo no sabe usar herramientas: se sigue solo conversando.
            tools = null;
            if (!warned) {
              warned = true;
              emit({ type: 'tool', id: 'nvidia-notools', name: 'aviso', label: 'Aviso', state: 'error', summary: 'este modelo no puede usar herramientas; para crear tareas o eventos elige otro en Ajustes → Asistente' });
            }
            round--;
            continue;
          }
          if ((err?.status === 404 || err?.status === 410) && !switched && round === 0 && (await switchModel('el modelo elegido ya no está disponible'))) {
            round--;
            continue;
          }
          if (err?.status === 400 && /stream/i.test(err.message)) {
            r = await oaChat({ baseUrl: NVIDIA.baseUrl, key, body: base, signal: this.controller.signal, stream: false, onText: (t) => emit({ type: 'delta', text: t }) });
          } else throw err;
        }
        this.controller = null;
        const calls = (r.toolCalls || []).filter((c) => c.name).map((c) => {
          let input = {};
          let badArgs = false;
          try { input = c.arguments ? JSON.parse(c.arguments) : {}; } catch { badArgs = true; }
          return { ...c, input, badArgs };
        });
        if (!calls.length && !(r.text || '').trim()) {
          // Respuesta vacía: se reintenta sin herramientas y, si sigue vacía, con otro modelo.
          if (!emptyRetry) {
            emptyRetry = true;
            if (tools) tools = null;
            round--;
            continue;
          }
          if (!switched && (await switchModel('el modelo respondió vacío'))) {
            tools = toOpenAITools(TOOLS);
            round--;
            continue;
          }
          throw Object.assign(new Error('vacío'), { status: 'empty' });
        }
        if (!calls.length) {
          this.oaMessages.push({ role: 'assistant', content: r.text || '' });
          break;
        }
        this.oaMessages.push({
          role: 'assistant',
          content: r.text || null,
          tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments || '{}' } })),
        });
        const results = await this._runCalls(calls, emit);
        for (const res of results) this.oaMessages.push({ role: 'tool', tool_call_id: res.id, content: res.content });
        emit({ type: 'break' });
      }
      emit({ type: 'done' });
    } catch (err) {
      this.controller = null;
      this._trimDanglingOA();
      if (isAbort(err)) {
        emit({ type: 'done', stopped: true });
        return;
      }
      emit({ type: 'error', message: friendlyNvidiaError(err) });
    }
  }

  _trimDanglingOA() {
    while (this.oaMessages.length) {
      const last = this.oaMessages[this.oaMessages.length - 1];
      if (last.role === 'user' || last.role === 'tool' || (last.role === 'assistant' && last.tool_calls)) {
        this.oaMessages.pop();
        continue;
      }
      break;
    }
  }

  _trimDangling() {
    // La API exige que tras tool_use venga tool_result; si se cortó a mitad, se recorta.
    while (this.messages.length) {
      const last = this.messages[this.messages.length - 1];
      if (last.role === 'user') {
        this.messages.pop();
        continue;
      }
      if (Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_use')) {
        this.messages.pop();
        continue;
      }
      break;
    }
  }
}

module.exports = { Assistant, MODELS, NVIDIA_MODELS: NVIDIA.models };
