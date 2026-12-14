// Tabs module (S1): the strip in #tabstrip, the app picker, the error panel, and the tab:* menu commands.
// Main owns the tabs; this module only calls launcher.tabs.* and draws what tabs:changed reports.
import { readRepos } from './dom.js';
import { createStrip } from './strip.js';
import { createPanel } from './panel.js';
import { createPicker } from './picker.js';

function loadCss() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/tabs/tabs.css';
  document.head.append(link);
}

export async function mount(ctx) {
  const { api, slot, shell } = ctx;
  loadCss();

  let snap = { tabs: [], activeId: 'home' };
  let repos = [];
  let previousId = 'home'; // what the picker restores on cancel

  const strip = createStrip({
    slot,
    api,
    onHome: () => {
      api.tabs.activate('home').catch(() => {});
      shell.show('home');
    },
    onNew: () => openPicker(),
  });
  const panel = createPanel(() => {
    const t = active();
    if (t) api.tabs.reload(t.id).catch(() => {});
  });
  const picker = createPicker({
    api,
    shell,
    onOpen: ({ repo, url }) => api.tabs.open({ repo, url }).catch((e) => shell.toast({ text: 'Could not open the app.' })),
    // Native views sit above the page, so the picker works over Home; cancel goes back.
    onCancel: () => {
      if (previousId !== 'home' && snap.tabs.some((t) => t.id === previousId)) api.tabs.activate(previousId).catch(() => {});
    },
  });

  const active = () => snap.tabs.find((t) => t.id === snap.activeId) || null;

  function apply(next) {
    snap = next;
    strip.update(snap, repos);
    panel.update(active());
  }

  async function openPicker() {
    if (picker.isOpen()) return;
    previousId = snap.activeId;
    if (snap.activeId !== 'home') await api.tabs.activate('home').catch(() => {});
    picker.open();
  }

  // Subscribe before the first await (modules mount in parallel).
  api.on('tabs:changed', apply);
  api.tabs.list().then(apply, () => {});
  readRepos(api).then((r) => {
    repos = r;
    strip.setLogos(repos);
  });
  // Home refreshes repo-cache.json; pick it up when the user comes back to it.
  ctx.bus.on('view:shown', () => readRepos(api).then((r) => {
    repos = r;
    strip.setLogos(repos);
  }));

  function goTo(id) {
    if (id === 'home') {
      api.tabs.activate('home').catch(() => {});
      shell.show('home');
    } else {
      api.tabs.activate(id).catch(() => {});
    }
  }

  function cycle(step) {
    const ids = ['home', ...snap.tabs.map((t) => t.id)];
    const i = ids.indexOf(snap.activeId);
    goTo(ids[(i + step + ids.length) % ids.length]);
  }

  api.on('menu:command', ({ command, index }) => {
    const t = active();
    switch (command) {
      case 'tab:new':
        openPicker();
        break;
      case 'tab:close':
        if (t) api.tabs.close(t.id).catch(() => {});
        break;
      case 'tab:next':
        cycle(1);
        break;
      case 'tab:prev':
        cycle(-1);
        break;
      case 'tab:select': {
        // Home counts as the first tab; Cmd+9 jumps to the last one, as in browsers.
        const ids = ['home', ...snap.tabs.map((x) => x.id)];
        const target = index === 8 ? ids[ids.length - 1] : ids[index];
        if (target) goTo(target);
        break;
      }
      case 'tab:duplicate':
        if (t) api.tabs.duplicate(t.id).catch(() => {});
        break;
      case 'tab:reload':
        if (t) api.tabs.reload(t.id).catch(() => {});
        break;
      case 'tab:back':
        if (t) api.tabs.back(t.id).catch(() => {});
        break;
      case 'tab:forward':
        if (t) api.tabs.forward(t.id).catch(() => {});
        break;
      default:
    }
  });
}
