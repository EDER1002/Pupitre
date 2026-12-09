'use strict';
/*
 * Google Calendar. Tu Android sincroniza Google Calendar, así que lo que se
 * crea aquí aparece en el teléfono con su notificación.
 *
 * Usa OAuth para "app de escritorio" con PKCE: se abre tu navegador, aceptas,
 * y Google devuelve un código a un servidor local (127.0.0.1) que la app
 * levanta solo durante el inicio de sesión.
 */
const http = require('http');
const crypto = require('crypto');
const { shell, net } = require('electron');
const { timeZone } = require('./util');

const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events'];
// Las variables PUPITRE_GOOGLE_* solo sirven para pruebas con un servidor falso.
const AUTH_URL = process.env.PUPITRE_GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = process.env.PUPITRE_GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const API = process.env.PUPITRE_GOOGLE_API || 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const REVOKE_URL = process.env.PUPITRE_GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';

function b64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeJwt(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString('utf8'));
  } catch {
    return {};
  }
}

class CalendarError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

const DONE_PAGE = (ok, msg) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>Pupitre</title>
<body style="font-family:system-ui,sans-serif;background:#111815;color:#e3ebe5;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center;max-width:420px;padding:24px">
<div style="font-size:42px">${ok ? '✓' : '✕'}</div>
<h1 style="font-size:22px">${ok ? 'Google Calendar conectado' : 'No se pudo conectar'}</h1>
<p style="color:#8c9c93">${msg}</p></div></body></html>`;

class GoogleCalendar {
  constructor(secrets, store) {
    this.secrets = secrets;
    this.store = store;
    this.access = null; // { token, exp }
    this.pending = null;
  }

  status() {
    const id = this.secrets.get('google.clientId');
    return {
      configured: !!(id && this.secrets.get('google.clientSecret')),
      clientIdHint: id ? `${id.slice(0, 10)}…` : '',
      connected: this.secrets.has('google.refreshToken'),
      email: this.secrets.get('google.email') || '',
    };
  }

  setClient(clientId, clientSecret) {
    const patch = {};
    if (clientId !== undefined) patch['google.clientId'] = String(clientId || '').trim();
    if (clientSecret !== undefined) patch['google.clientSecret'] = String(clientSecret || '').trim();
    this.secrets.setMany(patch);
    return this.status();
  }

  async connect() {
    const clientId = this.secrets.get('google.clientId');
    const clientSecret = this.secrets.get('google.clientSecret');
    if (!clientId || !clientSecret) {
      throw new CalendarError('Primero pega el ID de cliente y el secreto de Google en Ajustes.', 'not_configured');
    }
    if (this.pending) this.pending.cancel();

    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(16));

    const { code, redirectUri } = await new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname !== '/') {
          res.writeHead(404).end();
          return;
        }
        const err = url.searchParams.get('error');
        const gotCode = url.searchParams.get('code');
        const gotState = url.searchParams.get('state');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        if (err || !gotCode || gotState !== state) {
          res.end(DONE_PAGE(false, err === 'access_denied' ? 'Cancelaste el permiso. Puedes intentarlo otra vez desde Pupitre.' : 'Vuelve a Pupitre e inténtalo otra vez.'));
          finish(new CalendarError(err === 'access_denied' ? 'Cancelaste el permiso de Google.' : 'Google no devolvió el código de acceso.', 'denied'));
          return;
        }
        res.end(DONE_PAGE(true, 'Ya puedes cerrar esta pestaña y volver a Pupitre.'));
        finish(null, gotCode);
      });
      let timer = null;
      const finish = (error, gotCode) => {
        clearTimeout(timer);
        this.pending = null;
        setTimeout(() => server.close(), 500);
        if (error) reject(error);
        else resolve({ code: gotCode, redirectUri: `http://127.0.0.1:${server.address().port}` });
      };
      this.pending = { cancel: () => finish(new CalendarError('Inicio de sesión cancelado.', 'cancelled')) };
      server.on('error', (e) => finish(new CalendarError(`No pude abrir el puerto local: ${e.message}`, 'server')));
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        const params = new URLSearchParams({
          client_id: clientId,
          redirect_uri: `http://127.0.0.1:${port}`,
          response_type: 'code',
          scope: SCOPES.join(' '),
          code_challenge: challenge,
          code_challenge_method: 'S256',
          access_type: 'offline',
          prompt: 'consent',
          state,
        });
        shell.openExternal(`${AUTH_URL}?${params}`);
        timer = setTimeout(() => finish(new CalendarError('Se acabó el tiempo para iniciar sesión (5 min).', 'timeout')), 5 * 60 * 1000);
      });
    });

    const tok = await this._tokenRequest({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    });
    if (!tok.refresh_token) {
      throw new CalendarError('Google no entregó un token de actualización. Quita el acceso de Pupitre en tu cuenta de Google y vuelve a conectar.', 'no_refresh');
    }
    const email = decodeJwt(tok.id_token || '').email || '';
    this.secrets.setMany({ 'google.refreshToken': tok.refresh_token, 'google.email': email });
    this.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
    return this.status();
  }

  cancelConnect() {
    if (this.pending) this.pending.cancel();
  }

  async disconnect() {
    const refresh = this.secrets.get('google.refreshToken');
    this.secrets.setMany({ 'google.refreshToken': null, 'google.email': null });
    this.access = null;
    if (refresh) {
      try {
        await net.fetch(`${REVOKE_URL}?token=${encodeURIComponent(refresh)}`, { method: 'POST' });
      } catch { /* sin conexión: el token igual queda olvidado aquí */ }
    }
    return this.status();
  }

  async _tokenRequest(body) {
    let res;
    try {
      res = await net.fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(body).toString(),
      });
    } catch {
      throw new CalendarError('Sin conexión con Google. Revisa tu internet.', 'offline');
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (json.error === 'invalid_grant') {
        this.secrets.setMany({ 'google.refreshToken': null });
        throw new CalendarError('Google cerró la sesión (pasa cada 7 días si la app está en modo prueba). Vuelve a conectar en Ajustes.', 'expired');
      }
      if (json.error === 'invalid_client') {
        throw new CalendarError('El ID de cliente o el secreto de Google no son válidos. Revísalos en Ajustes.', 'invalid_client');
      }
      throw new CalendarError(`Google respondió: ${json.error_description || json.error || res.status}`, 'token');
    }
    return json;
  }

  async _token() {
    if (this.access && Date.now() < this.access.exp) return this.access.token;
    const refresh = this.secrets.get('google.refreshToken');
    if (!refresh) throw new CalendarError('Conecta tu Google Calendar en Ajustes.', 'not_connected');
    const tok = await this._tokenRequest({
      client_id: this.secrets.get('google.clientId'),
      client_secret: this.secrets.get('google.clientSecret'),
      refresh_token: refresh,
      grant_type: 'refresh_token',
    });
    this.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
    return this.access.token;
  }

  async _api(url, init = {}) {
    const token = await this._token();
    let res;
    try {
      res = await net.fetch(url, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
      });
    } catch {
      throw new CalendarError('Sin conexión con Google Calendar.', 'offline');
    }
    if (res.status === 204) return null;
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) {
      this.access = null;
      throw new CalendarError('La sesión de Google venció. Vuelve a intentarlo.', 'auth');
    }
    if (res.status === 403 && /has not been used|disabled/i.test(json.error?.message || '')) {
      throw new CalendarError('Falta activar la "Google Calendar API" en tu proyecto de Google Cloud.', 'api_disabled');
    }
    if (res.status === 404 || res.status === 410) throw new CalendarError('Ese evento ya no existe.', 'not_found');
    if (!res.ok) throw new CalendarError(json.error?.message || `Error ${res.status} de Google Calendar`, 'api');
    return json;
  }

  async list(timeMin, timeMax) {
    const params = new URLSearchParams({
      timeMin: new Date(timeMin).toISOString(),
      timeMax: new Date(timeMax).toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
    });
    const json = await this._api(`${API}?${params}`);
    return (json.items || []).map((e) => ({
      id: e.id,
      title: e.summary || '(Sin título)',
      description: e.description || '',
      allDay: !!e.start?.date,
      start: e.start?.dateTime || e.start?.date,
      end: e.end?.dateTime || e.end?.date,
      link: e.htmlLink,
      fromPupitre: !!e.extendedProperties?.private?.pupitre,
      reminders: e.reminders,
    }));
  }

  /**
   * evt: { title, description, date: 'YYYY-MM-DD', time?: 'HH:MM',
   *        minutes?: duración, allDay?, reminder?: minutos antes, taskId? }
   */
  _body(evt) {
    const tz = timeZone();
    const reminderMin = Number.isFinite(evt.reminder) ? evt.reminder : this.store.settings.reminderMinutes;
    const body = {
      summary: evt.title,
      description: [evt.description, 'Creado desde Pupitre'].filter(Boolean).join('\n\n'),
      extendedProperties: { private: { pupitre: '1', ...(evt.taskId ? { taskId: evt.taskId } : {}) } },
    };
    if (evt.allDay || !evt.time) {
      const [y, m, d] = evt.date.split('-').map(Number);
      const next = new Date(y, m - 1, d + 1);
      const end = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
      body.start = { date: evt.date };
      body.end = { date: end };
      // En eventos de todo el día el aviso se cuenta desde las 00:00:
      // 900 min antes = 9:00 a. m. del día anterior.
      body.reminders = { useDefault: false, overrides: [{ method: 'popup', minutes: evt.reminder ?? 900 }] };
    } else {
      const minutes = evt.minutes || this.store.settings.eventMinutes || 60;
      const [y, m, d] = evt.date.split('-').map(Number);
      const [hh, mm] = evt.time.split(':').map(Number);
      const endDate = new Date(y, m - 1, d, hh, mm + minutes);
      const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}T${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:00`;
      body.start = { dateTime: `${evt.date}T${evt.time}:00`, timeZone: tz };
      body.end = { dateTime: fmt(endDate), timeZone: tz };
      body.reminders = { useDefault: false, overrides: [{ method: 'popup', minutes: Math.max(0, reminderMin) }] };
    }
    return body;
  }

  async create(evt) {
    if (!evt?.title || !/^\d{4}-\d{2}-\d{2}$/.test(evt.date || '')) {
      throw new CalendarError('El evento necesita título y fecha.', 'invalid');
    }
    const json = await this._api(API, { method: 'POST', body: JSON.stringify(this._body(evt)) });
    return { id: json.id, link: json.htmlLink };
  }

  async update(id, evt) {
    const json = await this._api(`${API}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(this._body(evt)) });
    return { id: json.id, link: json.htmlLink };
  }

  async remove(id) {
    try {
      await this._api(`${API}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch (err) {
      if (err.code !== 'not_found') throw err;
    }
    return true;
  }
}

module.exports = { GoogleCalendar, CalendarError };
