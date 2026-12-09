'use strict';
/*
 * Cliente para APIs con formato OpenAI (chat/completions), como la de NVIDIA
 * (build.nvidia.com, llaves "nvapi-…"). Soporta respuestas en vivo y llamadas
 * a herramientas.
 */

class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function readError(res) {
  const text = await res.text().catch(() => '');
  let msg = text;
  try {
    const j = JSON.parse(text);
    msg = j.error?.message || j.detail || j.message || j.title || text;
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
  } catch { /* texto plano */ }
  return new ApiError(res.status, String(msg || `Error ${res.status}`).slice(0, 400), text);
}

/** Quita bloques <think>…</think> que algunos modelos mandan en el texto. */
function makeThinkFilter() {
  let inside = false;
  let carry = '';
  return (chunk) => {
    let s = carry + chunk;
    carry = '';
    let out = '';
    while (s.length) {
      if (inside) {
        const end = s.indexOf('</think>');
        if (end < 0) {
          // Puede venir "</thi" partido entre fragmentos.
          carry = s.slice(-8);
          return out;
        }
        s = s.slice(end + 8);
        inside = false;
      } else {
        const start = s.indexOf('<think>');
        if (start < 0) {
          const partial = s.lastIndexOf('<');
          if (partial >= 0 && s.length - partial < 7 && '<think>'.startsWith(s.slice(partial))) {
            out += s.slice(0, partial);
            carry = s.slice(partial);
          } else out += s;
          return out;
        }
        out += s.slice(0, start);
        s = s.slice(start + 7);
        inside = true;
      }
    }
    return out;
  };
}

function headers(key) {
  return {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

/**
 * Una vuelta de chat. Devuelve { text, toolCalls: [{id, name, arguments}], finishReason }.
 * onText recibe el texto a medida que llega (si stream es true).
 */
async function chat({ baseUrl, key, body, signal, onText, stream = true }) {
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { ...headers(key), Accept: stream ? 'text/event-stream' : 'application/json' },
    body: JSON.stringify({ ...body, stream }),
    signal,
  });
  if (!res.ok) throw await readError(res);
  const filter = makeThinkFilter();

  if (!stream || !(res.headers.get('content-type') || '').includes('event-stream')) {
    const j = await res.json();
    const choice = j.choices?.[0] || {};
    const m = choice.message || {};
    const text = filter(m.content || '');
    if (text && onText) onText(text);
    return {
      text,
      toolCalls: (m.tool_calls || []).map((tc, i) => ({ id: tc.id || `call_${i}`, name: tc.function?.name || '', arguments: tc.function?.arguments || '{}' })),
      finishReason: choice.finish_reason,
      model: j.model,
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let finishReason = null;
  let model = null;
  const calls = [];
  const handle = (j) => {
    model = model || j.model;
    const choice = j.choices?.[0];
    if (!choice) return;
    const d = choice.delta || {};
    if (d.content) {
      const piece = filter(d.content);
      if (piece) {
        text += piece;
        onText?.(piece);
      }
    }
    for (const tc of d.tool_calls || []) {
      const i = Number.isInteger(tc.index) ? tc.index : calls.length ? calls.length - 1 : 0;
      calls[i] = calls[i] || { id: '', name: '', arguments: '' };
      if (tc.id) calls[i].id = tc.id;
      if (tc.function?.name) calls[i].name += tc.function.name;
      if (tc.function?.arguments) calls[i].arguments += tc.function.arguments;
    }
    if (choice.finish_reason) finishReason = choice.finish_reason;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try { handle(JSON.parse(data)); } catch { /* fragmento raro */ }
    }
  }
  return {
    text,
    toolCalls: calls.filter(Boolean).map((c, i) => ({ id: c.id || `call_${i}`, name: c.name, arguments: c.arguments || '{}' })),
    finishReason,
    model,
  };
}

async function listModels({ baseUrl, key, signal }) {
  const res = await fetch(`${baseUrl}/models`, { headers: headers(key), signal });
  if (!res.ok) throw await readError(res);
  const j = await res.json();
  return (j.data || []).map((m) => m.id).filter(Boolean);
}

/** Convierte las herramientas (formato Anthropic) al formato OpenAI. */
function toOpenAITools(tools) {
  const clean = (schema) => {
    if (Array.isArray(schema)) return schema.map(clean);
    if (!schema || typeof schema !== 'object') return schema;
    const out = {};
    for (const [k, v] of Object.entries(schema)) {
      // Algunos servidores no aceptan "type": ["string", "null"].
      if (k === 'type' && Array.isArray(v)) out.type = v.find((t) => t !== 'null') || 'string';
      else out[k] = clean(v);
    }
    return out;
  };
  return tools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: clean(t.input_schema) },
  }));
}

module.exports = { chat, listModels, toOpenAITools, ApiError, makeThinkFilter };
