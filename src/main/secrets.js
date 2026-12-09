'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Secrets {
  constructor(dir, storage = require('electron').safeStorage) {
    this.file = path.join(dir, 'secretos.json');
    this.storage = storage;
    this.data = Object.create(null);
    this.locked = false;
  }
  _canEncrypt() {
    try {
      if (!this.storage.isEncryptionAvailable()) return false;
      if (process.platform === 'linux') {
        const backend = this.storage.getSelectedStorageBackend?.();
        return !!backend && !['basic_text', 'unknown'].includes(backend);
      }
      return true;
    } catch { return false; }
  }
  load() {
    this.data = Object.create(null);
    this.locked = false;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!this._canEncrypt() || raw.v !== 1 || typeof raw.data !== 'string' || typeof raw.enc !== 'boolean') throw new Error('Secretos bloqueados');
      const bytes = Buffer.from(raw.data, 'base64');
      const parsed = JSON.parse(raw.enc ? this.storage.decryptString(bytes) : bytes.toString('utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Formato inválido');
      const data = Object.assign(Object.create(null), parsed);
      if (!raw.enc) this._write(data); // migrate legacy plaintext only with real encryption
      this.data = data;
    } catch (err) {
      if (err.code !== 'ENOENT') this.locked = true;
    }
  }
  _write(data) {
    if (!this._canEncrypt() || this.locked) throw new Error('Llavero no disponible o secretos bloqueados. Configura el llavero y reinicia Pupitre.');
    const encrypted = this.storage.encryptString(JSON.stringify(data)).toString('base64');
    const tmp = `${this.file}.${crypto.randomBytes(8).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, enc: true, data: encrypted }), { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, this.file);
    } finally { try { fs.unlinkSync(tmp); } catch {} }
  }
  get(key) { return this.data[key] ?? null; }
  has(key) { return this.get(key) != null && this.get(key) !== ''; }
  set(key, value) { this.setMany({ [key]: value }); }
  setMany(obj) {
    const next = Object.assign(Object.create(null), this.data);
    for (const [key, value] of Object.entries(obj)) {
      if (value == null || value === '') delete next[key];
      else next[key] = value;
    }
    this._write(next);
    this.data = next;
  }
  status() { return { encrypted: this._canEncrypt() && !this.locked, locked: this.locked }; }
}
module.exports = { Secrets };
