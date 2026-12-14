// Discord Webhooks (S5): saved webhooks, a message or embed composer, send history.
// Webhook URLs are written through webhooks:save and never read back.

const CONTENT_MAX = 2000;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function button(label, cls, onClick) {
  const b = el('button', 'btn ' + (cls || ''), label);
  b.type = 'button';
  if (onClick) b.addEventListener('click', onClick);
  return b;
}
const errorText = (e) => String((e && e.message) || e).replace(/^\[[A-Z_]+\]\s*/, '');

function loadCss() {
  if (document.querySelector('link[data-webhooks-css]')) return Promise.resolve();
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/tools/webhooks/webhooks.css';
  link.dataset.webhooksCss = '';
  document.head.append(link);
  return new Promise((resolve) => {
    link.addEventListener('load', resolve);
    link.addEventListener('error', resolve);
  });
}

let uid = 0;
// Label + control pair with a real association.
function field(label, control, cls) {
  const wrap = el('div', 'field ' + (cls || ''));
  const id = 'wh-' + ++uid;
  control.id = id;
  const l = el('label', 'field-label', label);
  l.htmlFor = id;
  wrap.append(l, control);
  return wrap;
}
function input(type, value, onInput, max) {
  const i = el('input', 'input');
  i.type = type;
  i.value = value || '';
  i.autocomplete = 'off';
  i.spellcheck = false;
  if (max) i.maxLength = max;
  i.addEventListener('input', () => onInput(i.value));
  return i;
}
function textarea(value, onInput, rows, max) {
  const t = el('textarea', 'textarea');
  t.rows = rows;
  t.value = value || '';
  if (max) t.maxLength = max;
  t.addEventListener('input', () => onInput(t.value));
  return t;
}

function brandColors() {
  const cs = getComputedStyle(document.documentElement);
  const read = (n, fb) => (cs.getPropertyValue(n).trim() || fb).toLowerCase();
  return [
    ['Cyan', read('--brand-cyan', '#5ce1e6')],
    ['Pink', read('--brand-pink', '#ff009d')],
    ['Black', '#000000'],
    ['White', '#ffffff'],
  ];
}

// Small stroke icon, built with DOM calls.
function icon(paths) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of paths) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
const SEND_ICON = ['M22 2L11 13', 'M22 2l-7 20-4-9-9-4 20-7z'];

function timeText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function blankDraft() {
  return {
    tab: 'message',
    content: '',
    username: '',
    embed: { title: '', description: '', color: null, url: '', image: '', footer: '', fields: [] },
  };
}

function embedHasContent(e) {
  return Boolean(e.title.trim() || e.description.trim() || e.image.trim() || e.footer.trim() || e.fields.some((f) => f.name.trim() || f.value.trim()));
}

// Draft -> payload for webhooks:send.
export function buildPayload(d) {
  const payload = {};
  if (d.content.trim()) payload.content = d.content;
  if (d.username.trim()) payload.username = d.username.trim();
  const e = d.embed;
  if (embedHasContent(e)) {
    const embed = {};
    if (e.title.trim()) embed.title = e.title.trim();
    if (e.description.trim()) embed.description = e.description;
    if (e.color) embed.color = parseInt(e.color.slice(1), 16);
    if (e.url.trim()) embed.url = e.url.trim();
    if (e.image.trim()) embed.image = { url: e.image.trim() };
    if (e.footer.trim()) embed.footer = { text: e.footer.trim() };
    const fields = e.fields.filter((f) => f.name.trim() || f.value.trim()).map((f) => ({ name: f.name, value: f.value, inline: f.inline }));
    if (fields.length) embed.fields = fields;
    payload.embeds = [embed];
  }
  return payload;
}

export const tool = {
  id: 'webhooks',
  title: 'Discord Webhooks',
  keywords: ['discord', 'webhook', 'message', 'embed', 'notify'],
  _cleanup: null,

  async mount(root, ctx) {
    await loadCss();
    this.unmount();
    const api = ctx.api;
    root.replaceChildren();
    const app = el('div', 'webhooks');
    root.append(app);

    const state = {
      hooks: [],
      history: [],
      selected: null,
      form: null, // null | { mode: 'add' | 'edit', id? }
      formError: '',
      confirmDelete: null, // webhook id
      sending: false,
      result: null, // { ok, text }
    };
    const drafts = new Map(); // webhook id -> draft
    let dead = false;
    const colors = brandColors();

    const draftFor = (id) => {
      if (!drafts.has(id)) drafts.set(id, blankDraft());
      return drafts.get(id);
    };
    const nameOf = (id) => {
      const h = state.hooks.find((x) => x.id === id);
      return h ? h.name : null;
    };

    async function refresh() {
      const [hooks, history] = await Promise.all([api.webhooks.list(), api.webhooks.history()]);
      state.hooks = hooks;
      state.history = history;
      if (!state.hooks.some((h) => h.id === state.selected)) state.selected = state.hooks[0] ? state.hooks[0].id : null;
    }

    /* ---------- layout ---------- */
    let previewUpdate = () => {};
    let focusAfter = null;

    function openAdd() {
      state.form = { mode: 'add' };
      state.formError = '';
      state.confirmDelete = null;
      focusAfter = '.wh-form input';
      render();
    }
    function openEdit(h) {
      state.form = { mode: 'edit', id: h.id };
      state.formError = '';
      state.confirmDelete = null;
      focusAfter = '.wh-form input';
      render();
    }
    function openDelete(h) {
      state.confirmDelete = h.id;
      state.form = null;
      focusAfter = '.wh-confirm .btn-ghost';
      render();
    }

    function render() {
      if (dead) return;
      app.replaceChildren();
      previewUpdate = () => {};
      if (!state.hooks.length) {
        app.className = 'webhooks page page-narrow';
        app.append(renderEmptyPage());
      } else {
        app.className = 'webhooks split';
        const hook = state.hooks.find((h) => h.id === state.selected);
        app.append(renderList(), renderMain(hook));
      }
      if (state.form) app.append(renderForm());
      const del = state.confirmDelete && state.hooks.find((h) => h.id === state.confirmDelete);
      if (del) app.append(renderConfirm(del));
      if (focusAfter) {
        const f = focusAfter;
        focusAfter = null;
        const target = typeof f === 'function' ? f() : app.querySelector(f);
        if (target) target.focus();
      }
    }

    function renderEmptyPage() {
      const page = el('div', 'wh-page');
      const head = el('header', 'page-head');
      const text = el('div');
      text.append(el('h1', 'page-title', 'Discord webhooks'), el('p', 'page-desc', 'Send messages to a Discord channel from Launcher.'));
      head.append(text);
      const empty = el('div', 'empty-state');
      const add = button('Add webhook', 'btn-primary wh-add', openAdd);
      empty.append(icon(SEND_ICON), el('p', 'empty-state-title', 'No webhooks yet'), el('p', 'empty-state-desc', 'Add one to send messages to a Discord channel.'), add);
      page.append(head, empty);
      if (state.history.length) page.append(renderHistory());
      return page;
    }

    /* ---------- list and forms ---------- */
    function renderList() {
      const side = el('aside', 'split-list');
      side.setAttribute('aria-label', 'Webhooks');
      const top = el('div', 'list-top');
      top.append(button('Add webhook', 'btn-secondary btn-block wh-add', openAdd));
      const ul = el('ul', 'list hooks');
      for (const h of state.hooks) {
        const li = el('li');
        const pick = el('button', 'list-item');
        pick.type = 'button';
        pick.title = h.name;
        pick.append(el('span', 'list-item-label', h.name));
        if (h.id === state.selected) pick.setAttribute('aria-current', 'true');
        pick.addEventListener('click', () => {
          state.selected = h.id;
          state.result = null;
          render();
        });
        li.append(pick);
        ul.append(li);
      }
      side.append(top, ul);
      return side;
    }

    function renderConfirm(h) {
      const backdrop = el('div', 'modal-backdrop');
      const box = el('div', 'modal wh-confirm');
      box.setAttribute('role', 'alertdialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', 'Delete ' + h.name);
      box.append(el('h2', 'modal-title', 'Delete ' + h.name + '?'), el('p', 'modal-body', 'Delete ' + h.name + '? Its saved URL is removed. History stays.'));
      const row = el('div', 'modal-actions');
      const cancel = button('Cancel', 'btn-ghost', () => {
        state.confirmDelete = null;
        focusAfter = () => [...app.querySelectorAll('.hooks .list-item')].find((b) => b.title === h.name) || app.querySelector('.wh-head-delete');
        render();
      });
      const yes = button('Delete webhook', 'btn-danger', async () => {
        yes.disabled = true;
        try {
          await api.webhooks.delete(h.id);
          drafts.delete(h.id);
          state.confirmDelete = null;
          await refresh();
          focusAfter = '.hooks .list-item, .empty-state .btn';
          render();
        } catch (e) {
          yes.disabled = false;
          ctx.shell.toast({ text: errorText(e) });
        }
      });
      row.append(cancel, yes);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) cancel.click();
      });
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          cancel.click();
        }
      });
      box.append(row);
      backdrop.append(box);
      return backdrop;
    }

    function renderForm() {
      const editing = state.form.mode === 'edit' ? state.hooks.find((h) => h.id === state.form.id) : null;
      const backdrop = el('div', 'modal-backdrop');
      const form = el('form', 'modal wh-form');
      form.setAttribute('role', 'dialog');
      form.setAttribute('aria-modal', 'true');
      form.setAttribute('aria-label', editing ? 'Edit webhook' : 'Add webhook');
      let name = editing ? editing.name : '';
      let url = '';
      const nameIn = input('text', name, (v) => (name = v), 40);
      const urlIn = input('password', '', (v) => (url = v));
      urlIn.placeholder = editing ? 'Leave empty to keep the saved URL' : 'https://discord.com/api/webhooks/...';
      const err = el('p', 'field-error error-line', state.formError);
      err.setAttribute('role', 'alert');
      err.hidden = !state.formError;
      const save = el('button', 'btn btn-primary', 'Save webhook');
      save.type = 'submit';
      const cancel = button('Cancel', 'btn-ghost', close);
      const row = el('div', 'modal-actions');
      row.append(cancel, save);
      const urlField = field('Webhook URL', urlIn);
      urlField.append(el('p', 'field-hint', 'The URL is stored in your Keychain and is never shown again.'));
      form.append(el('h2', 'modal-title', editing ? 'Edit webhook' : 'Add webhook'), field('Name', nameIn), urlField, err, row);
      function close() {
        state.form = null;
        state.formError = '';
        focusAfter = '.wh-add';
        render();
      }
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
      });
      form.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        save.disabled = true;
        try {
          const args = { name };
          if (editing) args.id = editing.id;
          if (url.trim()) args.url = url.trim();
          const id = await api.webhooks.save(args);
          state.form = null;
          state.formError = '';
          state.selected = id;
          await refresh();
          focusAfter = '.wh-body textarea, .wh-body input';
          render();
        } catch (er) {
          save.disabled = false;
          state.formError = errorText(er);
          err.textContent = state.formError;
          err.hidden = false;
        }
      });
      backdrop.append(form);
      return backdrop;
    }

    /* ---------- composer ---------- */
    function renderMain(hook) {
      const main = el('section', 'split-main');
      main.setAttribute('aria-label', 'Compose');
      const head = el('header', 'split-head');
      head.append(el('h2', 'head-title', hook.name));
      const actions = el('div', 'head-actions');
      const edit = button('Edit webhook', 'btn-ghost btn-sm', () => openEdit(hook));
      const del = button('Delete webhook', 'btn-ghost btn-sm wh-head-delete', () => openDelete(hook));
      actions.append(edit, del);
      head.append(actions);
      const body = el('div', 'wh-body');
      const column = el('div', 'wh-column');
      body.append(column);
      main.append(head, body);

      const d = draftFor(hook.id);
      const wrap = el('div', 'composer');
      /* tabs */
      const seg = el('div', 'seg');
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Compose');
      const panels = {};
      const buttons = [['message', 'Message'], ['embed', 'Embed']].map(([val, text]) => {
        const b = el('button', null, text);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.dataset.value = val;
        b.addEventListener('click', () => setTab(val));
        return b;
      });
      function setTab(v) {
        d.tab = v;
        for (const b of buttons) {
          const on = b.dataset.value === v;
          b.setAttribute('aria-checked', String(on));
          b.tabIndex = on ? 0 : -1;
        }
        for (const k of Object.keys(panels)) panels[k].hidden = k !== v;
      }
      seg.addEventListener('keydown', (e) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        const i = buttons.indexOf(document.activeElement);
        const n = buttons[(i + (e.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length];
        n.focus();
        n.click();
      });
      seg.append(...buttons);

      /* message panel */
      const msgPanel = el('div', 'panel');
      const count = el('span', 'field-hint count');
      const updateCount = () => {
        count.textContent = d.content.length + '/' + CONTENT_MAX;
        count.classList.toggle('over', d.content.length > CONTENT_MAX);
      };
      const content = textarea(d.content, (v) => {
        d.content = v;
        updateCount();
        previewUpdate();
      }, 5);
      const contentField = field('Message', content);
      contentField.append(count);
      content.setAttribute('aria-describedby', (count.id = 'wh-count-' + ++uid));
      msgPanel.append(
        contentField,
        field('Send as', input('text', d.username, (v) => {
          d.username = v;
          previewUpdate();
        }, 80)),
      );
      updateCount();

      /* embed panel */
      const e = d.embed;
      const embedPanel = el('div', 'panel');
      const bind = (key) => (v) => {
        e[key] = v;
        previewUpdate();
      };
      embedPanel.append(
        field('Title', input('text', e.title, bind('title'), 256)),
        field('Description', textarea(e.description, bind('description'), 4, 4096)),
        field('Link', input('text', e.url, bind('url'))),
        field('Image URL', input('text', e.image, bind('image'))),
        field('Footer', input('text', e.footer, bind('footer'), 2048)),
      );
      const colorBox = el('div', 'field');
      colorBox.append(el('span', 'field-label', 'Colour'));
      const sw = el('div', 'swatches');
      sw.setAttribute('role', 'radiogroup');
      sw.setAttribute('aria-label', 'Embed colour');
      const swButtons = [['None', null], ...colors].map(([label, hex]) => {
        const b = el('button', 'swatch', hex ? '' : 'None');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-label', label);
        b.title = label;
        if (hex) b.style.background = hex;
        b.addEventListener('click', () => {
          e.color = hex;
          mark();
          previewUpdate();
        });
        b._hex = hex;
        return b;
      });
      function mark() {
        for (const b of swButtons) {
          const on = b._hex === e.color;
          b.setAttribute('aria-checked', String(on));
          b.tabIndex = on ? 0 : -1;
        }
      }
      sw.addEventListener('keydown', (ev) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
        ev.preventDefault();
        const i = swButtons.indexOf(document.activeElement);
        const n = swButtons[(i + (ev.key === 'ArrowRight' ? 1 : swButtons.length - 1)) % swButtons.length];
        n.focus();
        n.click();
      });
      sw.append(...swButtons);
      mark();
      colorBox.append(sw);
      embedPanel.append(colorBox);

      const fieldsBox = el('div', 'fields');
      function renderFields(focusLast) {
        fieldsBox.replaceChildren();
        e.fields.forEach((f, i) => {
          const row = el('fieldset', 'card embed-field');
          row.append(el('legend', null, 'Field ' + (i + 1)));
          row.append(
            field('Name', input('text', f.name, (v) => {
              f.name = v;
              previewUpdate();
            }, 256)),
            field('Value', input('text', f.value, (v) => {
              f.value = v;
              previewUpdate();
            }, 1024)),
          );
          const inl = el('label', 'check');
          const cb = el('input');
          cb.type = 'checkbox';
          cb.checked = f.inline;
          cb.addEventListener('change', () => {
            f.inline = cb.checked;
            previewUpdate();
          });
          inl.append(cb, document.createTextNode(' Show inline'));
          const rm = button('Remove field', 'btn-ghost btn-sm', () => {
            e.fields.splice(i, 1);
            renderFields(false);
            previewUpdate();
            (fieldsBox.querySelector('.embed-field input') || addBtn).focus();
          });
          row.append(inl, rm);
          fieldsBox.append(row);
        });
        if (focusLast) fieldsBox.querySelector('.embed-field:last-of-type input').focus();
      }
      const addBtn = button('Add field', 'btn-secondary btn-sm add-field', () => {
        if (e.fields.length >= 25) return;
        e.fields.push({ name: '', value: '', inline: false });
        renderFields(true);
        previewUpdate();
      });
      renderFields(false);
      embedPanel.append(fieldsBox, addBtn);

      panels.message = msgPanel;
      panels.embed = embedPanel;

      /* preview */
      const prev = el('section', 'preview');
      prev.setAttribute('aria-label', 'Preview');
      const pName = el('p', 'pv-name');
      const pText = el('p', 'pv-text');
      const pEmbed = el('div', 'pv-embed');
      const pTitle = el('p', 'pv-title');
      const pDesc = el('p', 'pv-desc');
      const pFields = el('div', 'pv-fields');
      const pImg = el('p', 'pv-line');
      const pFoot = el('p', 'pv-foot');
      pEmbed.append(pTitle, pDesc, pFields, pImg, pFoot);
      prev.append(el('h3', 'preview-label', 'Preview'), pName, pText, pEmbed);
      previewUpdate = () => {
        pName.textContent = d.username.trim() || hook.name;
        pText.textContent = d.content;
        pText.hidden = !d.content;
        const has = embedHasContent(e);
        pEmbed.hidden = !has;
        pEmbed.style.borderLeftColor = e.color || 'var(--line-strong)';
        pTitle.textContent = e.title;
        pTitle.hidden = !e.title;
        pDesc.textContent = e.description;
        pDesc.hidden = !e.description;
        pFields.replaceChildren();
        for (const f of e.fields) {
          if (!f.name && !f.value) continue;
          const cell = el('div', 'pv-field' + (f.inline ? ' inline' : ''));
          cell.append(el('strong', null, f.name), el('span', null, f.value));
          pFields.append(cell);
        }
        pImg.textContent = e.image ? 'Image: ' + e.image : '';
        pImg.hidden = !e.image;
        pFoot.textContent = e.footer;
        pFoot.hidden = !e.footer;
        if (!d.content && !has) {
          pText.hidden = false;
          pText.textContent = 'Nothing to send yet.';
        }
      };
      previewUpdate();

      /* send */
      const sendRow = el('div', 'send-row');
      const sendBtn = el('button', 'btn btn-primary', state.sending ? 'Sending' : 'Send message');
      sendBtn.type = 'button';
      sendBtn.disabled = state.sending;
      const result = el('p', 'field-hint result', state.result ? state.result.text : '');
      result.setAttribute('role', 'status');
      if (state.result && !state.result.ok) result.className = 'field-error result';
      sendBtn.addEventListener('click', async () => {
        if (state.sending) return;
        state.sending = true;
        state.result = null;
        sendBtn.disabled = true;
        sendBtn.textContent = 'Sending';
        result.textContent = '';
        let res;
        try {
          res = await api.webhooks.send({ id: hook.id, payload: buildPayload(d) });
          state.result = res.ok ? { ok: true, text: 'Sent.' } : { ok: false, text: res.error || 'Could not send.' };
        } catch (er) {
          state.result = { ok: false, text: errorText(er) };
        }
        state.sending = false;
        try {
          await refresh();
        } catch {
          // keep the old list
        }
        if (res && res.ok) {
          d.content = '';
          d.embed = blankDraft().embed;
        }
        if (dead) return;
        focusAfter = '.wh-body textarea';
        render();
      });
      sendRow.append(sendBtn, result);

      setTab(d.tab);
      wrap.append(seg, msgPanel, embedPanel, prev, sendRow);
      column.append(wrap);
      if (state.history.length) column.append(renderHistory());
      return main;
    }

    function renderHistory() {
      const box = el('section', 'section history');
      box.setAttribute('aria-label', 'History');
      const head = el('div', 'section-head');
      head.append(el('h2', 'section-title', 'History'));
      box.append(head);
      if (!state.history.length) {
        box.append(el('p', 'field-hint', 'Nothing sent yet.'));
        return box;
      }
      const ul = el('ul', 'group sends');
      for (const s of state.history.slice(0, 50)) {
        const li = el('li', 'group-row send');
        const dot = el('span', 'dot');
        dot.style.color = s.ok ? 'var(--status-success)' : 'var(--status-danger)';
        dot.setAttribute('aria-hidden', 'true');
        const text = el('div', 'group-row-text');
        text.append(el('p', 'group-row-label send-what', s.preview || 'Embed'));
        text.append(el('p', 'group-row-desc', (s.ok ? 'Sent to ' : 'Failed to send to ') + (nameOf(s.webhookId) || 'Deleted webhook')));
        const control = el('div', 'group-row-control');
        control.append(el('span', 'list-item-meta', timeText(s.sentAt)));
        li.append(dot, text, control);
        ul.append(li);
      }
      box.append(ul);
      return box;
    }

    try {
      await refresh();
    } catch (e) {
      ctx.shell.toast({ text: errorText(e) });
    }
    render();

    this._cleanup = () => {
      dead = true;
    };
  },

  unmount() {
    if (this._cleanup) this._cleanup();
    this._cleanup = null;
  },
};
