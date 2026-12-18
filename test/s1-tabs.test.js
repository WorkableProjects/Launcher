'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../shared/contract');
const model = require('../main/tabs/model');
const nav = require('../main/tabs/nav');
const { buildTemplate } = require('../main/menu');
const { isVisibleOnSomeDisplay, resolveBounds } = require('../main/window');

const U = (n) => 'https://workableprojects.github.io/' + n + '/';
const ids = (s) => s.tabs.map((t) => t.id);

function withTabs(...repos) {
  const s = model.createState();
  for (const r of repos) model.openOrReuse(s, { repo: r, url: U(r) });
  return s;
}

test('open creates and activates a tab', () => {
  const s = model.createState();
  const { tab, created } = model.openOrReuse(s, { repo: 'A', url: U('A') });
  assert.equal(created, true);
  assert.equal(s.activeId, tab.id);
  assert.deepEqual(ids(s), ['t1']);
});

test('open reuses the tab of the same repo', () => {
  const s = withTabs('A', 'B');
  const { tab, created } = model.openOrReuse(s, { repo: 'A', url: U('A') });
  assert.equal(created, false);
  assert.equal(tab.id, 't1');
  assert.equal(s.activeId, 't1');
  assert.equal(s.tabs.length, 2);
});

test('open rejects non-https urls and empty repos', () => {
  const s = model.createState();
  assert.throws(() => model.openOrReuse(s, { repo: 'A', url: 'http://x.test/' }), /\[INVALID\]/);
  assert.throws(() => model.openOrReuse(s, { repo: 'A', url: 'javascript:1' }), /\[INVALID\]/);
  assert.throws(() => model.openOrReuse(s, { repo: '', url: U('A') }), /\[INVALID\]/);
});

test('close picks the right neighbour, then the left, then Home', () => {
  const s = withTabs('A', 'B', 'C');
  model.activate(s, 't2');
  model.close(s, 't2');
  assert.equal(s.activeId, 't3');
  model.close(s, 't3');
  assert.equal(s.activeId, 't1');
  model.close(s, 't1');
  assert.equal(s.activeId, 'home');
  assert.equal(s.tabs.length, 0);
});

test('closing a background tab keeps the active one', () => {
  const s = withTabs('A', 'B', 'C');
  model.activate(s, 't1');
  model.close(s, 't3');
  assert.equal(s.activeId, 't1');
});

test('unknown ids throw [INVALID]', () => {
  const s = withTabs('A');
  for (const fn of [() => model.close(s, 'x'), () => model.move(s, 'x', 0), () => model.duplicate(s, 'x'), () => model.activate(s, 'x')]) {
    assert.throws(fn, /^Error: \[INVALID\]/);
  }
});

test('move reorders and clamps', () => {
  const s = withTabs('A', 'B', 'C');
  model.move(s, 't1', 2);
  assert.deepEqual(ids(s), ['t2', 't3', 't1']);
  model.move(s, 't1', 0);
  assert.deepEqual(ids(s), ['t1', 't2', 't3']);
  model.move(s, 't3', -5);
  assert.deepEqual(ids(s), ['t3', 't1', 't2']);
  model.move(s, 't3', 99);
  assert.deepEqual(ids(s), ['t1', 't2', 't3']);
  assert.throws(() => model.move(s, 't1', 1.5), /\[INVALID\]/);
});

test('duplicate adds a second tab for the same repo after the original', () => {
  const s = withTabs('A', 'B');
  const d = model.duplicate(s, 't1');
  assert.deepEqual(ids(s), ['t1', 't3', 't2']);
  assert.equal(d.repo, 'A');
  assert.equal(d.url, U('A'));
  assert.equal(s.activeId, 't3');
  // open now reuses the first tab for the repo
  assert.equal(model.openOrReuse(s, { repo: 'A', url: U('A') }).tab.id, 't1');
});

test('serialize and restore round-trip', () => {
  const s = withTabs('A', 'B', 'C');
  model.duplicate(s, 't2');
  model.activate(s, 't2');
  const saved = JSON.parse(JSON.stringify(model.serialize(s)));
  assert.equal(saved.v, 1);
  assert.deepEqual(Object.keys(saved.tabs[0]), ['id', 'repo', 'url', 'startUrl']);
  const r = model.restore(saved);
  assert.deepEqual(ids(r), ids(s));
  assert.equal(r.activeId, 't2');
  assert.equal(model.openOrReuse(r, { repo: 'Z', url: U('Z') }).tab.id, 't5');
});

test('restore drops bad entries and falls back to Home', () => {
  const r = model.restore({
    tabs: [
      { id: 't1', repo: 'A', url: U('A') },
      { id: 't1', repo: 'dup', url: U('dup') },
      { id: 't2', repo: 'B', url: 'http://insecure.test/' },
      { id: 't3', repo: '', url: U('x') },
      null,
      { id: 't9', repo: 'C', url: U('C') },
    ],
    activeId: 'gone',
  });
  assert.deepEqual(ids(r), ['t1', 't9']);
  assert.equal(r.activeId, 'home');
  assert.equal(r.seq, 10);
  assert.deepEqual(model.restore(null).tabs, []);
  assert.deepEqual(model.restore({ tabs: 'nope' }).tabs, []);
});

test('restore keeps Home as the active id', () => {
  assert.equal(model.restore({ tabs: [{ id: 't1', repo: 'A', url: U('A') }], activeId: 'home' }).activeId, 'home');
});

/* ---------- navigation ---------- */

const START = 'https://chem.example.org/app/';
test('navigation: same host and org hosts load in the tab', () => {
  assert.equal(nav.decideNavigation(C, 'https://chem.example.org/other', START), 'allow');
  assert.equal(nav.decideNavigation(C, 'https://workableprojects.github.io/Zuno/', START), 'allow');
});
test('navigation: other https hosts go to the browser, other schemes are blocked', () => {
  assert.equal(nav.decideNavigation(C, 'https://evil.test/', START), 'external');
  assert.equal(nav.decideNavigation(C, 'http://chem.example.org/', START), 'block');
  assert.equal(nav.decideNavigation(C, 'file:///etc/passwd', START), 'block');
  assert.equal(nav.decideNavigation(C, 'https://user:pw@chem.example.org/', START), 'external');
});
test('window open: Google and Discord auth use a controlled popup, app urls load in the tab, others external or denied', () => {
  assert.equal(nav.decideWindowOpen(C, 'https://accounts.google.com/o/oauth2/v2/auth?x=1', START), 'popup');
  assert.equal(nav.decideWindowOpen(C, 'https://discord.com/oauth2/authorize?x=1', START), 'popup');
  assert.equal(nav.decideWindowOpen(C, 'https://chem.example.org/next', START), 'same-tab');
  assert.equal(nav.decideWindowOpen(C, 'https://news.example.com/', START), 'external');
  assert.equal(nav.decideWindowOpen(C, 'javascript:alert(1)', START), 'deny');
  assert.equal(nav.decideWindowOpen(C, 'http://discord.com/', START), 'deny');
});
test('popup navigation: sign-in site and the app are allowed, the rest leaves', () => {
  assert.equal(nav.decidePopupNavigation(C, 'https://discord.com/login', START), 'allow');
  assert.equal(nav.decidePopupNavigation(C, 'https://www.google.com/signin/oauth', START), 'allow');
  assert.equal(nav.decidePopupNavigation(C, 'https://oauth2.googleapis.com/token', START), 'allow');
  assert.equal(nav.decidePopupNavigation(C, 'https://google.com.evil.test/', START), 'external');
  assert.equal(nav.decidePopupNavigation(C, 'https://chem.example.org/callback?code=1', START), 'allow');
  assert.equal(nav.decidePopupNavigation(C, 'https://evil.test/', START), 'external');
  assert.equal(nav.decidePopupNavigation(C, 'data:text/html,hi', START), 'block');
});

/* ---------- window bounds ---------- */

const displays = [{ workArea: { x: 0, y: 0, width: 1440, height: 900 } }, { workArea: { x: 1440, y: 0, width: 1920, height: 1080 } }];
test('bounds on a display are visible, bounds off every display are not', () => {
  assert.equal(isVisibleOnSomeDisplay({ x: 100, y: 100, width: 800, height: 600 }, displays), true);
  assert.equal(isVisibleOnSomeDisplay({ x: 2000, y: 100, width: 800, height: 600 }, displays), true);
  assert.equal(isVisibleOnSomeDisplay({ x: 5000, y: 100, width: 800, height: 600 }, displays), false);
  assert.equal(isVisibleOnSomeDisplay({ x: -900, y: 100, width: 800, height: 600 }, displays), false);
  assert.equal(isVisibleOnSomeDisplay({ x: 1400, y: 880, width: 800, height: 600 }, [displays[0]]), false);
  assert.equal(isVisibleOnSomeDisplay({ x: NaN, y: 0, width: 800, height: 600 }, displays), false);
  assert.equal(isVisibleOnSomeDisplay(null, displays), false);
});
test('resolveBounds keeps saved bounds, centres otherwise', () => {
  const ok = { bounds: { x: 50, y: 60, width: 900, height: 700 } };
  assert.deepEqual(resolveBounds(ok, displays, displays[0]), ok.bounds);
  const off = resolveBounds({ bounds: { x: 9000, y: 9000, width: 900, height: 700 } }, displays, displays[0]);
  assert.deepEqual(off, { width: 900, height: 700, x: 270, y: 100 });
  const none = resolveBounds(null, displays, displays[0]);
  assert.deepEqual(none, { width: 1200, height: 800, x: 120, y: 50 });
  const small = resolveBounds(null, displays, { workArea: { x: 0, y: 0, width: 1000, height: 700 } });
  assert.deepEqual(small, { width: 1000, height: 700, x: 0, y: 0 });
});

/* ---------- menu ---------- */

function walk(items, fn) {
  for (const it of items) {
    if (it.submenu) walk(it.submenu, fn);
    else fn(it);
  }
}
function build(isPackaged) {
  const sent = [];
  const opened = [];
  const t = buildTemplate({ emit: (ch, p) => sent.push([ch, p]), isPackaged, openExternal: (u) => opened.push(u), appName: 'App' });
  return { t, sent, opened };
}

test('every menu command is in MENU_COMMANDS and goes out on menu:command', () => {
  const { t, sent } = build(true);
  walk(t, (it) => typeof it.click === 'function' && it.click());
  assert.ok(sent.length > 20);
  for (const [ch, p] of sent) {
    assert.equal(ch, 'menu:command');
    assert.ok(C.MENU_COMMANDS.includes(p.command), p.command);
  }
});

test('menu covers the required commands and accelerators', () => {
  const { t, sent } = build(true);
  const acc = {};
  walk(t, (it) => {
    if (it.accelerator && it.click) {
      sent.length = 0;
      it.click();
      acc[it.accelerator] = sent[0][1];
    }
  });
  assert.equal(acc['CmdOrCtrl+T'].command, 'tab:new');
  assert.equal(acc['CmdOrCtrl+W'].command, 'tab:close');
  assert.equal(acc['CmdOrCtrl+K'].command, 'palette:open');
  assert.equal(acc['CmdOrCtrl+,'].command, 'view:settings');
  assert.equal(acc['CmdOrCtrl+R'].command, 'tab:reload');
  assert.equal(acc['CmdOrCtrl+Shift+H'].command, 'view:home');
  assert.equal(acc['CmdOrCtrl+Shift+S'].command, 'sidebar:toggle');
  assert.equal(acc['CmdOrCtrl+['].command, 'tab:back');
  assert.equal(acc['CmdOrCtrl+]'].command, 'tab:forward');
  assert.equal(acc['CmdOrCtrl+Shift+]'].command, 'tab:next');
  assert.equal(acc['CmdOrCtrl+Shift+['].command, 'tab:prev');
  for (let i = 1; i <= 9; i++) assert.deepEqual(acc['CmdOrCtrl+' + i], { command: 'tab:select', index: i - 1 });
});

test('developer tools only appear in development', () => {
  const has = (packaged) => {
    let found = false;
    walk(build(packaged).t, (it) => it.role === 'toggleDevTools' && (found = true));
    return found;
  };
  assert.equal(has(false), true);
  assert.equal(has(true), false);
});

test('help item opens the GitHub org', () => {
  const { t, opened } = build(true);
  walk(t, (it) => it.label === 'WorkableProjects on GitHub' && it.click());
  assert.deepEqual(opened, ['https://github.com/WorkableProjects']);
});

test('restore keeps the start host after the tab moved to another allowed host (S9)', () => {
  const s = model.createState();
  const { tab } = model.openOrReuse(s, { repo: 'Zuno', url: 'https://zuno.example.com/' });
  tab.url = 'https://workableprojects.github.io/Zuno/play';
  const r = model.restore(JSON.parse(JSON.stringify(model.serialize(s))));
  assert.equal(r.tabs[0].startUrl, 'https://zuno.example.com/');
  assert.equal(r.tabs[0].url, 'https://workableprojects.github.io/Zuno/play');
  // Files written before S9 have no startUrl: the saved url stands in.
  const old = model.restore({ v: 1, tabs: [{ id: 't1', repo: 'A', url: 'https://a.example/' }], activeId: 't1' });
  assert.equal(old.tabs[0].startUrl, 'https://a.example/');
});

test('repo names without a letter or digit are refused (S9)', () => {
  const s = model.createState();
  assert.throws(() => model.openOrReuse(s, { repo: '--', url: 'https://a.example/' }), /INVALID/);
  assert.equal(model.restore({ tabs: [{ id: 't1', repo: '__', url: 'https://a.example/' }] }).tabs.length, 0);
});

test('locked apps (contract LOCKED_APPS): ChemistryWorks cannot be opened, restored or navigated to', () => {
  assert.ok(C.LOCKED_APPS.includes('ChemistryWorks'));
  assert.ok(C.isLockedApp('ChemistryWorks') && C.isLockedApp('chemistry-works'));
  assert.equal(C.isLockedApp('Zuno'), false);
  assert.ok(C.isLockedUrl('https://workableprojects.github.io/ChemistryWorks/#/admin'));
  assert.equal(C.isLockedUrl('https://workableprojects.github.io/Zuno/'), false);
  assert.equal(C.isLockedUrl('https://example.com/ChemistryWorks/'), false);

  const s = model.createState();
  assert.throws(() => model.openOrReuse(s, { repo: 'ChemistryWorks', url: U('ChemistryWorks') }), /LOCKED/);
  assert.throws(() => model.openOrReuse(s, { repo: 'Other', url: U('ChemistryWorks') }), /LOCKED/);
  assert.equal(s.tabs.length, 0);

  const r = model.restore({ v: 1, tabs: [{ id: 't1', repo: 'ChemistryWorks', url: U('ChemistryWorks') }, { id: 't2', repo: 'Zuno', url: U('Zuno') }], activeId: 't1' });
  assert.deepEqual(ids(r), ['t2']);
  assert.equal(r.activeId, 'home');

  assert.equal(nav.decideNavigation(C, U('ChemistryWorks'), U('Zuno')), 'external');
  assert.equal(nav.decideWindowOpen(C, U('ChemistryWorks'), U('Zuno')), 'external');
  assert.equal(nav.decidePopupNavigation(C, U('ChemistryWorks'), U('Zuno')), 'external');
  assert.equal(nav.decideNavigation(C, U('Zuno') + 'x', U('Zuno')), 'allow');
});
