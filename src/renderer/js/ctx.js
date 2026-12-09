// Estado compartido de la interfaz y un bus de eventos sencillo.
export const app = {
  state: null, // { columns, tasks, settings }
  info: null, // { version, models, timeZone, dataDir }
  secrets: null, // { claude, google: {...}, encrypted }
  view: 'board',
};

const bus = new EventTarget();
export function on(name, fn) {
  const h = (e) => fn(e.detail);
  bus.addEventListener(name, h);
  return () => bus.removeEventListener(name, h);
}
export function emit(name, detail) {
  bus.dispatchEvent(new CustomEvent(name, { detail }));
}

export const doneColumn = () => {
  const cols = app.state.columns;
  return (cols.find((c) => c.done) || cols[cols.length - 1]).id;
};
export const columnName = (id) => app.state.columns.find((c) => c.id === id)?.name || '';
export const getTask = (id) => app.state.tasks.find((t) => t.id === id) || null;
export const allTags = () => [...new Set(app.state.tasks.flatMap((t) => t.tags))].sort((a, b) => a.localeCompare(b, 'es'));

export async function refreshSecrets() {
  app.secrets = await window.pupitre.secretsStatus();
  emit('secrets', app.secrets);
  return app.secrets;
}

export async function saveSettings(patch) {
  const saved = await window.pupitre.saveSettings(patch);
  app.state.settings = saved;
  emit('settings', saved);
  return saved;
}
