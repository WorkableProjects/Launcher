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

// Segmented control (.seg), radio semantics, arrow keys move and select (like the frontend).
function segmented(label, options, value, onPick) {
  const box = el('div', 'seg');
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

// A titled section holding one grouped list. Returns { section, group }.
function section(title, id) {
  const sec = el('section', 'section');
  sec.setAttribute('aria-labelledby', id);
  const head = el('div', 'section-head');
  const h = el('h2', 'section-title', title);
  h.id = id;
  head.append(h);
  const grp = el('div', 'group');
  sec.append(head, grp);
  return { sec, grp };
}

// One row: label and short description on the left, the control on the right.
// `labelFor` makes the label a real <label> for an input.
function row(label, desc, controls, labelFor) {
  const r = el('div', 'group-row');
  const text = el('div', 'group-row-text');
  const l = el(labelFor ? 'label' : 'p', 'group-row-label', label);
  if (labelFor) l.htmlFor = labelFor;
  text.append(l);
  const d = desc == null ? null : el('p', 'group-row-desc', desc);
  if (d) text.append(d);
  const ctl = el('div', 'group-row-control');
  ctl.append(...controls);
  r.append(text, ctl);
  return { row: r, text, desc: d, ctl };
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

  const inner = el('div', 'settings-inner page page-narrow');
  const pageHead = el('header', 'page-head');
  const pageHeadText = el('div');
  pageHeadText.append(el('h1', 'page-title', 'Settings'));
  pageHead.append(pageHeadText);
  inner.append(pageHead);

  /* Appearance */
  const appearance = section('Appearance', 'set-appearance');
  const themeCtl = segmented(
    'Theme',
    [['auto', 'Auto'], ['system', 'System'], ['light', 'Light'], ['dark', 'Dark'], ['cyan', 'Cyan'], ['pink', 'Pink']],
    getTheme().mode,
    (mode) => {
      setMode(mode).catch(() => bus.emit('toast', { text: 'Could not save the theme.' }));
      updateNote();
    },
  );
  const themeRow = row('Theme', '', [themeCtl.box]);
  themeRow.row.classList.add('settings-row-wide');
  function updateNote() {
    const m = getTheme().mode;
    themeRow.desc.textContent = m === 'auto' ? autoNote() : 'Auto follows the time of day. System follows macOS.';
  }
  updateNote();
  onThemeChange(() => {
    themeCtl.set(getTheme().mode);
    updateNote();
  });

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

  const introCtl = segmented('Intro', [['full', 'Full'], ['short', 'Short'], ['off', 'Off']], settings.intro, (v) => {
    updateSettings(api, { intro: v }).catch(() => bus.emit('toast', { text: 'Could not save the intro setting.' }));
  });
  const previewIntroBtn = el('button', 'btn btn-secondary btn-sm', 'Preview intro');
  previewIntroBtn.type = 'button';
  previewIntroBtn.addEventListener('click', () => bus.emit('intro:preview', {}));

  appearance.grp.append(
    themeRow.row,
    row('App icon', 'The Dock icon.', [iconCtl.box]).row,
    row('Intro animation', 'Plays when the launcher opens.', [introCtl.box, previewIntroBtn]).row,
  );

  /* Workspace */
  const workspace = section('Workspace', 'set-workspace');
  const resetSidebarBtn = el('button', 'btn btn-secondary btn-sm', 'Reset sidebar layout');
  resetSidebarBtn.type = 'button';
  resetSidebarBtn.addEventListener('click', () => bus.emit('sidebar:reset', {}));
  workspace.grp.append(row('Sidebar layout', 'Opens the sidebar and expands every group.', [resetSidebarBtn]).row);

  /* Profile */
  const profileSec = section('Profile', 'set-profile');
  const nameInput = el('input', 'input');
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
  profileSec.grp.append(row('Name', 'Shown in the Home greeting.', [nameInput], 'settings-name').row);

  /* GitHub token */
  const github = section('GitHub', 'set-token');
  const tokenInput = el('input', 'input');
  tokenInput.id = 'settings-token'; tokenInput.type = 'password'; tokenInput.autocomplete = 'off';
  tokenInput.placeholder = 'github_pat_...';
  const saveBtn = el('button', 'btn btn-secondary btn-sm', 'Save token');
  saveBtn.type = 'button';
  const tokenRow = row('Token', 'Only needed if you hit the GitHub hourly limit. Needs no scopes.', [tokenInput, saveBtn], 'settings-token');
  tokenRow.row.classList.add('settings-row-wide');

  const removeBtn = el('button', 'btn btn-secondary btn-sm', 'Remove token');
  removeBtn.type = 'button';
  const confirmYes = el('button', 'btn btn-danger btn-sm', 'Remove token');
  confirmYes.type = 'button';
  const confirmNo = el('button', 'btn btn-ghost btn-sm', 'Cancel');
  confirmNo.type = 'button';
  const confirmWrap = el('div', 'group-row-control');
  confirmWrap.hidden = true;
  confirmWrap.append(confirmYes, confirmNo);
  const stateRow = row('Saved token', '', [removeBtn]);
  const tokenStatus = stateRow.desc;
  tokenStatus.setAttribute('role', 'status');
  const confirmText = el('p', 'group-row-desc', 'Remove the saved GitHub token?');
  confirmText.hidden = true;
  stateRow.text.append(confirmText);
  stateRow.row.append(confirmWrap);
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
  function setConfirming(on) {
    confirmWrap.hidden = !on;
    confirmText.hidden = !on;
    stateRow.ctl.hidden = on;
    tokenStatus.hidden = on;
  }
  function closeConfirm() {
    setConfirming(false);
    // Back to the button that opened the confirm, or the nearest control if it is now disabled.
    (removeBtn.disabled ? (tokenInput.disabled ? saveBtn : tokenInput) : removeBtn).focus();
  }
  removeBtn.addEventListener('click', () => {
    setConfirming(true);
    confirmNo.focus();
  });
  confirmNo.addEventListener('click', closeConfirm);
  confirmWrap.addEventListener('keydown', (e) => {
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
  github.grp.append(tokenRow.row, stateRow.row);

  /* About and updates */
  const about = section('About', 'set-about');
  const aboutRow = row('Itz Workable Launcher', '', []);
  about.grp.append(aboutRow.row);
  api.app.info().then(
    (i) => { aboutRow.desc.textContent = 'Version ' + i.version; aboutRow.row.querySelector('.group-row-label').textContent = i.name; },
    () => { aboutRow.desc.remove(); },
  );

  const checkBtn = el('button', 'btn btn-secondary btn-sm', 'Check for updates');
  checkBtn.type = 'button';
  const updateRow = row('Updates', updateLine(null), [checkBtn]);
  const updateNoteEl = updateRow.desc;
  updateNoteEl.setAttribute('role', 'status');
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
  about.grp.append(updateRow.row);

  inner.append(appearance.sec, workspace.sec, profileSec.sec, github.sec, about.sec);
  slot.replaceChildren(inner);
  slot.classList.remove('settings-pending');

  onShown = () => {
    updateNote();
    refreshToken();
  };
  await refreshToken();
}
