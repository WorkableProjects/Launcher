// Store access for S2 (DOM-free, takes the preload api as an argument so tests can fake it).
// settings.json is written from one place only: updateSettings() reads, merges and writes in a
// queue, so Home and Settings can never overwrite each other's fields.
import { mergeSettings, normalizeSettings, buildProfile, cleanName } from './logic.js';

let queue = Promise.resolve();

export async function readSettings(api) {
  const file = await api.store.read('settings.json').catch(() => null);
  return normalizeSettings(file);
}

export function updateSettings(api, patch) {
  const run = async () => {
    const current = await api.store.read('settings.json').catch(() => null);
    const next = mergeSettings(current, patch);
    await api.store.write('settings.json', next);
    return normalizeSettings(next);
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

export async function readProfile(api) {
  const file = await api.store.read('profile.json').catch(() => null);
  const name = file && typeof file.name === 'string' ? cleanName(file.name) : '';
  return { name, createdAt: (file && file.createdAt) || null };
}

export async function saveProfile(api, name) {
  const current = await api.store.read('profile.json').catch(() => null);
  const next = buildProfile(current, name);
  await api.store.write('profile.json', next);
  return next;
}
