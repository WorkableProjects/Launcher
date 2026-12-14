// Settings view (S2): appearance, intro, app icon, profile, GitHub token, about.
import { initTheme, setMode, getTheme, autoNote, onThemeChange } from '/renderer/home/theme.js';
import { readSettings, updateSettings, readProfile, saveProfile } from '/renderer/home/storage.js';
import { updateLine } from '/renderer/settings/updates-line.js';
import { cleanName, isNotImplemented, NAME_MAX } from '/renderer/home/logic.js';

const TOKEN_NAME = 'github-token';
const VAULT_LINE = 'Saving a token needs the vault, which is not built yet.';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/settings/settings.css';
  document.head.append(link);
  return new Promise((resolve) => {
    link.addEventListener('load', resolve);
    link.addEventListener('error', resolve);
  });
}

// Segmented control, radio semantics, arrow keys move and select (like the frontend).
function segmented(label, options, value, onPick) {
  const box = el('div', 'segmented');
  box.setAttribute('role', 'radiogroup');
  box.setAttribute('aria-label', label);
  const buttons = options.map(([val, text]) => {
    const b = el('button', null, text);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.value = val;
    b.addEventListener('click', () => {
      set(val);
      onPick(val);
    });
    return b;
  });
  function set(v) {
    for (const b of buttons) {
      const on = b.dataset.value === v;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }
  box.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown';
    const i = buttons.indexOf(document.activeElement);
    const n = buttons[(i + (fwd ? 1 : buttons.length - 1) + buttons.length) % buttons.length];
    n.focus();
    n.click();
  });
  box.append(...buttons);
  set(value);
  return { box, set };
}

function group(title, id) {
  const s = el('section', 'group');
  s.setAttribute('aria-labelledby', id);
  const h = el('h2', 'h2', title);
  h.id = id;
  s.append(h);
  return s;
}

export async function mount(ctx) {
  const { api, bus, slot } = ctx;
  // Subscribe before the first await so an early view:shown is not missed.
  let onShown = null;
  bus.on('view:shown', (v) => {
    if (v.view === 'settings' && onShown) onShown();
  });
  slot.classList.add('settings-pending');
  await Promise.all([initTheme(ctx), loadCss()]);
  const [settings, profile] = await Promise.all([readSettings(api), readProfile(api)]);

  const inner = el('div', 'settings-inner');
  inner.append(el('h1', 'display', 'Settings'));

  /* Appearance */
  const appearance = group('Appearance', 'set-appearance');
  const themeCtl = segmented(
    'Theme',
    [['auto', 'Auto'], ['system', 'System'], ['light', 'Light'], ['dark', 'Dark'], ['cyan', 'Cyan'], ['pink', 'Pink']],
    getTheme().mode,
    (mode) => {
      setMode(mode).catch(() => bus.emit('toast', { text: 'Could not save the theme.' }));
      updateNote();
    },
  );
  const note = el('p', 'note');
  function updateNote() {
    const m = getTheme().mode;
    note.textContent = m === 'auto' ? autoNote() : '';
  }
  updateNote();
  onThemeChange(() => {
    themeCtl.set(getTheme().mode);
    updateNote();
  });
  appearance.append(themeCtl.box, note);

  /* Intro */
  const introGroup = group('Intro', 'set-intro');
  const introCtl = segmented('Intro', [['full', 'Full'], ['short', 'Short'], ['off', 'Off']], settings.intro, (v) => {
    updateSettings(api, { intro: v }).catch(() => bus.emit('toast', { text: 'Could not save the intro setting.' }));
  });
  const previewIntroBtn = el('button', 'btn btn-secondary btn-sm', 'Preview intro');
  previewIntroBtn.type = 'button';
  previewIntroBtn.style.marginTop = '8px';
  previewIntroBtn.addEventListener('click', () => bus.emit('intro:preview', {}));
  introGroup.append(introCtl.box, previewIntroBtn);

  /* Sidebar layout */
  const layoutGroup = group('Sidebar', 'set-sidebar');
  const resetSidebarBtn = el('button', 'btn btn-secondary btn-sm', 'Reset sidebar layout');
  resetSidebarBtn.type = 'button';
  resetSidebarBtn.addEventListener('click', () => bus.emit('sidebar:reset', {}));
  layoutGroup.append(resetSidebarBtn);

  /* App icon */
  const iconGroup = group('App icon', 'set-icon');
  const iconCtl = segmented('App icon', [['auto', 'Auto'], ['mono', 'Mono']], settings.iconVariant, async (v) => {
    try {
      await updateSettings(api, { iconVariant: v });
    } catch {
      bus.emit('toast', { text: 'Could not save the icon setting.' });
      return;
    }
    try {
      await api.dock.setVariant(v);
    } catch (e) {
      if (!isNotImplemented(e)) console.warn('[settings] dock.setVariant failed', e);
    }
  });
  iconGroup.append(iconCtl.box);

  /* Profile */
  const profileGroup = group('Profile', 'set-profile');
  const nameLabel = el('label', null, 'Name');
  nameLabel.htmlFor = 'settings-name';
  const nameInput = el('input');
  nameInput.id = 'settings-name'; nameInput.type = 'text'; nameInput.maxLength = NAME_MAX;
  nameInput.autocomplete = 'given-name'; nameInput.value = profile.name;
  let savedName = profile.name;
  async function saveName() {
    const n = cleanName(nameInput.value);
    if (!n) {
      nameInput.value = savedName;
      return;
    }
    nameInput.value = n;
    if (n === savedName) return;
    try {
      await saveProfile(api, n);
      savedName = n;
      bus.emit('profile:changed', { name: n });
    } catch {
      bus.emit('toast', { text: 'Could not save your name.' });
    }
  }
  nameInput.addEventListener('blur', saveName);
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveName();
    }
  });
  bus.on('profile:changed', (p) => {
    if (p && typeof p.name === 'string' && p.name !== savedName) {
      savedName = p.name;
      if (document.activeElement !== nameInput) nameInput.value = p.name;
    }
  });
  profileGroup.append(nameLabel, nameInput);

  /* GitHub token */
  const tokenGroup = group('GitHub token', 'set-token');
  const tokenLabel = el('label', null, 'Token');
  tokenLabel.htmlFor = 'settings-token';
  const tokenInput = el('input');
  tokenInput.id = 'settings-token'; tokenInput.type = 'password'; tokenInput.autocomplete = 'off';
  tokenInput.placeholder = 'github_pat_...';
  const tokenHint = el('p', 'note', 'Only needed if you hit the GitHub hourly limit. Needs no scopes.');
  const saveBtn = el('button', 'btn', 'Save token');
  saveBtn.type = 'button';
  const removeBtn = el('button', 'btn btn-ghost', 'Remove token');
  removeBtn.type = 'button';
  const row = el('div', 'row');
  row.append(saveBtn, removeBtn);
  const confirmRow = el('div', 'row');
  confirmRow.hidden = true;
  const confirmText = el('span', 'note', 'Remove the saved GitHub token?');
  const confirmYes = el('button', 'btn', 'Remove token');
  confirmYes.type = 'button';
  const confirmNo = el('button', 'btn btn-ghost', 'Cancel');
  confirmNo.type = 'button';
  confirmRow.append(confirmText, confirmYes, confirmNo);
  const tokenStatus = el('p', 'note');
  tokenStatus.setAttribute('role', 'status');
  let vaultMissing = false;

  function disableToken() {
    vaultMissing = true;
    tokenInput.disabled = true;
    saveBtn.disabled = true;
    removeBtn.disabled = true;
    tokenStatus.textContent = VAULT_LINE;
  }
  async function refreshToken() {
    if (vaultMissing) return;
    try {
      const has = await api.secrets.has(TOKEN_NAME);
      tokenStatus.textContent = has ? 'Token saved.' : 'No token.';
      removeBtn.disabled = !has;
    } catch (e) {
      if (isNotImplemented(e)) disableToken();
      else tokenStatus.textContent = 'Could not read the token state.';
    }
  }
  async function saveToken() {
    const v = tokenInput.value.trim();
    if (!v) {
      tokenStatus.textContent = 'Enter a token first.';
      return;
    }
    try {
      await api.secrets.set(TOKEN_NAME, v);
      tokenInput.value = '';
      await refreshToken();
    } catch (e) {
      if (isNotImplemented(e)) disableToken();
      else tokenStatus.textContent = 'Could not save the token.';
    }
  }
  saveBtn.addEventListener('click', saveToken);
  tokenInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveToken();
    }
  });
  function closeConfirm() {
    confirmRow.hidden = true;
    row.hidden = false;
    // Back to the button that opened the confirm, or the nearest control if it is now disabled.
    (removeBtn.disabled ? (tokenInput.disabled ? saveBtn : tokenInput) : removeBtn).focus();
  }
  removeBtn.addEventListener('click', () => {
    row.hidden = true;
    confirmRow.hidden = false;
    confirmNo.focus();
  });
  confirmNo.addEventListener('click', closeConfirm);
  confirmRow.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') confirmNo.click();
  });
  confirmYes.addEventListener('click', async () => {
    try {
      await api.secrets.delete(TOKEN_NAME);
      await refreshToken();
    } catch (e) {
      if (isNotImplemented(e)) disableToken();
      else tokenStatus.textContent = 'Could not remove the token.';
    }
    closeConfirm();
  });
  tokenGroup.append(tokenLabel, tokenInput, tokenHint, row, confirmRow, tokenStatus);

  /* About */
  const aboutGroup = group('About', 'set-about');
  const about = el('p', 'note', '');
  aboutGroup.append(about);
  api.app.info().then(
    (i) => { about.textContent = i.name + ' ' + i.version; },
    () => { about.textContent = 'Itz Workable Launcher'; },
  );

  /* Updates */
  const updatesGroup = group('Updates', 'set-updates');
  const updateNoteEl = el('p', 'note', updateLine(null));
  updateNoteEl.setAttribute('role', 'status');
  const checkBtn = el('button', 'btn', 'Check for updates');
  checkBtn.type = 'button';
  let checking = false;
  function applyUpdate(s) {
    updateNoteEl.textContent = updateLine(s);
    checkBtn.disabled = checking || Boolean(s && (s.status === 'checking' || s.status === 'downloading'));
  }
  let lastState = null;
  api.on('updates:state', (s) => {
    lastState = s;
    applyUpdate(s);
  });
  api.updates.getState().then(
    (s) => {
      if (!lastState) applyUpdate(s);
    },
    () => {},
  );
  checkBtn.addEventListener('click', async () => {
    checking = true;
    checkBtn.disabled = true;
    try {
      lastState = await api.updates.check();
    } catch {
      // The toast module reports errors for checks the user started.
    }
    checking = false;
    applyUpdate(lastState);
  });
  updatesGroup.append(updateNoteEl, checkBtn);

  inner.append(appearance, introGroup, layoutGroup, iconGroup, profileGroup, tokenGroup, aboutGroup, updatesGroup);
  slot.replaceChildren(inner);
  slot.classList.remove('settings-pending');

  onShown = () => {
    updateNote();
    refreshToken();
  };
  await refreshToken();
}
