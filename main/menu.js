// Application menu (S1). Every item sends a command to the shell with `menu:command`.
// buildTemplate takes its dependencies as arguments so tests can run it without Electron.
'use strict';

const electron = require('electron');

const HELP_URL = 'https://github.com/WorkableProjects';

function buildTemplate({ emit, isPackaged, openExternal, appName }) {
  const cmd = (command, extra) => () => emit('menu:command', { command, ...extra });

  const selectTab = [];
  for (let i = 0; i < 9; i++) {
    selectTab.push({ label: 'Select Tab ' + (i + 1), accelerator: 'CmdOrCtrl+' + (i + 1), click: cmd('tab:select', { index: i }) });
  }

  const viewMenu = [
    { label: 'Reload Tab', accelerator: 'CmdOrCtrl+R', click: cmd('tab:reload') },
    { label: 'Home', accelerator: 'CmdOrCtrl+Shift+H', click: cmd('view:home') },
    { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+Shift+S', click: cmd('sidebar:toggle') },
    { label: 'Saved Data', click: cmd('view:data') },
    { type: 'separator' },
    { role: 'resetZoom', label: 'Actual Size' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ];
  if (!isPackaged) viewMenu.push({ type: 'separator' }, { role: 'toggleDevTools' });

  return [
    {
      label: appName,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: cmd('view:settings') },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: cmd('tab:new') },
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: cmd('tab:close') },
        { type: 'separator' },
        { label: 'Command Palette', accelerator: 'CmdOrCtrl+K', click: cmd('palette:open') },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
      ],
    },
    { label: 'View', submenu: viewMenu },
    {
      label: 'Tab',
      submenu: [
        { label: 'Back', accelerator: 'CmdOrCtrl+[', click: cmd('tab:back') },
        { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: cmd('tab:forward') },
        { type: 'separator' },
        { label: 'Next Tab', accelerator: 'CmdOrCtrl+Shift+]', click: cmd('tab:next') },
        { label: 'Previous Tab', accelerator: 'CmdOrCtrl+Shift+[', click: cmd('tab:prev') },
        { type: 'separator' },
        { label: 'Duplicate Tab', click: cmd('tab:duplicate') },
        { type: 'separator' },
        ...selectTab,
      ],
    },
    { label: 'Window', role: 'windowMenu' },
    {
      label: 'Help',
      role: 'help',
      submenu: [{ label: 'WorkableProjects on GitHub', click: () => openExternal(HELP_URL) }],
    },
  ];
}

function register(ctx) {
  const { Menu, app, shell } = electron;
  const template = buildTemplate({
    emit: (channel, payload) => ctx.emit(channel, payload),
    isPackaged: app.isPackaged,
    openExternal: (url) => shell.openExternal(url),
    appName: ctx.contract.APP.name,
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { register, buildTemplate, HELP_URL };
