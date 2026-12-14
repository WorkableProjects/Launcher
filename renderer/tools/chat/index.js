// AI Chat (S5): bring-your-own key, streaming replies, saved conversations.
import { parseBlocks, parseInline, titleFrom, modelOptions, capHistory, settleSend } from '/renderer/tools/chat/format.js';

const FILE = 'chat-history.json';
const KEY = 'anthropic-key';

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
  if (document.querySelector('link[data-chat-css]')) return Promise.resolve();
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/renderer/tools/chat/chat.css';
  link.dataset.chatCss = '';
  document.head.append(link);
  return new Promise((resolve) => {
    link.addEventListener('load', resolve);
    link.addEventListener('error', resolve);
  });
}

// Message body as DOM nodes. Never innerHTML.
function renderBody(container, text, streaming) {
  container.replaceChildren();
  for (const b of parseBlocks(text)) {
    if (b.type === 'code') {
      const wrap = el('div', 'code-block');
      const bar = el('div', 'code-bar');
      bar.append(el('span', 'code-lang', b.lang || 'code'));
      const copy = button('Copy', 'btn-small btn-ghost');
      copy.setAttribute('aria-label', 'Copy code');
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(b.text);
          copy.textContent = 'Copied';
        } catch {
          copy.textContent = 'Copy failed';
        }
        setTimeout(() => (copy.textContent = 'Copy'), 1500);
      });
      if (!b.open) bar.append(copy);
      const pre = el('pre');
      pre.tabIndex = 0;
      pre.setAttribute('aria-label', 'Code');
      pre.append(el('code', null, b.text));
      wrap.append(bar, pre);
      container.append(wrap);
    } else {
      const p = el('p');
      for (const r of parseInline(b.text)) p.append(r.code ? el('code', 'inline', r.text) : document.createTextNode(r.text));
      container.append(p);
    }
  }
  if (streaming) {
    const last = container.lastElementChild;
    const caret = el('span', 'caret');
    caret.setAttribute('aria-hidden', 'true');
    (last && last.tagName === 'P' ? last : container).append(caret);
  }
}

export const tool = {
  id: 'chat',
  title: 'AI Chat',
  keywords: ['claude', 'anthropic', 'assistant', 'ask', 'ai'],
  _cleanup: null,

  async mount(root, ctx) {
    await loadCss();
    this.unmount();
    const api = ctx.api;
    root.replaceChildren();
    const app = el('div', 'chat');
    root.append(app);

    const state = {
      convs: [],
      id: null, // current conversation id
      model: (modelOptions()[0] || [''])[0],
      hasKey: false,
      keyError: '',
      stream: null, // { requestId, conv, text }
      error: '',
      online: navigator.onLine !== false,
      confirm: null, // 'delete' | 'key'
      draft: '', // text to put back in the composer
      retry: null, // text "Try again" resends
    };
    let warnedTrim = false;
    const offs = [];
    let saveTimer = null;
    let dead = false;
    let stick = true;
    let refocus = null; // data-focus names to try after the next render, in order

    /* ---- storage ---- */
    async function load() {
      try {
        const d = await api.store.read(FILE);
        if (d && Array.isArray(d.conversations)) state.convs = d.conversations.filter((c) => c && Array.isArray(c.messages));
      } catch {
        state.convs = [];
      }
      state.convs = trim(state.convs);
    }
    function trim(list) {
      const { list: kept, dropped } = capHistory(list);
      if (dropped && !warnedTrim) {
        warnedTrim = true;
        ctx.shell.toast({ text: 'Older chats were removed to make room.' });
      }
      return kept;
    }
    async function saveNow() {
      clearTimeout(saveTimer);
      saveTimer = null;
      state.convs = trim(state.convs);
      try {
        await api.store.write(FILE, { v: 1, conversations: state.convs });
      } catch (e) {
        ctx.shell.toast({ text: 'Could not save chats. ' + errorText(e) });
      }
    }
    function saveSoon() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNow, 400);
    }
    async function checkKey() {
      try {
        state.hasKey = Boolean(await api.secrets.has(KEY));
      } catch {
        state.hasKey = false;
      }
    }

    const current = () => state.convs.find((c) => c.id === state.id) || null;

    /* ---- chat actions ---- */
    function newChat() {
      state.id = null;
      state.error = '';
      state.retry = null;
      state.confirm = null;
      render();
      focusComposer();
    }

    // Ends a send: keeps partial text, or removes the unanswered user turn and returns its text.
    function settle(conv, text, failed) {
      const r = settleSend(conv.messages, text, failed);
      conv.messages = r.messages;
      if (!conv.messages.length) {
        state.convs = state.convs.filter((c) => c !== conv);
        if (state.id === conv.id) state.id = null;
      }
      if (r.restore) state.draft = r.restore;
      state.retry = r.retry;
      saveSoon();
    }

    async function send(text) {
      if (state.stream || !state.hasKey || !state.online) return;
      let conv = current();
      state.retry = null;
      if (text != null) {
        if (!conv) {
          conv = { id: crypto.randomUUID(), title: titleFrom(text), createdAt: new Date().toISOString(), model: state.model, messages: [] };
          state.convs.unshift(conv);
          state.id = conv.id;
        }
        conv.model = state.model;
        conv.messages.push({ role: 'user', content: text, at: new Date().toISOString() });
        saveSoon();
      }
      if (!conv || !conv.messages.length || conv.messages[conv.messages.length - 1].role !== 'user') return;
      state.error = '';
      state.stream = { requestId: null, conv, text: '', starting: true };
      stick = true;
      render();
      try {
        const requestId = await api.chat.send({
          messages: conv.messages.map((m) => ({ role: m.role, content: m.content })),
          model: conv.model,
        });
        if (state.stream) state.stream.requestId = requestId;
        // Events that arrived before the id did are replayed from the buffer.
        for (const ev of early.splice(0)) handleEvent(ev.type, ev.p);
      } catch (e) {
        const text = state.stream ? state.stream.text : '';
        state.stream = null;
        settle(conv, text, true);
        state.error = errorText(e);
        render();
      }
    }

    const early = [];
    function handleEvent(type, p) {
      const s = state.stream;
      if (!s) return;
      if (!s.requestId) {
        early.push({ type, p });
        return;
      }
      if (p.requestId !== s.requestId) return;
      if (type === 'chunk') {
        s.text += p.text;
        updateStreaming();
      } else if (type === 'done') {
        state.stream = null;
        settle(s.conv, s.text, false);
        render();
        focusComposer();
      } else if (type === 'error') {
        state.stream = null;
        settle(s.conv, s.text, true);
        state.error = p.message;
        render();
      }
    }
    offs.push(api.on('chat:chunk', (p) => handleEvent('chunk', p)));
    offs.push(api.on('chat:done', (p) => handleEvent('done', p)));
    offs.push(api.on('chat:error', (p) => handleEvent('error', p)));

    function stop() {
      const s = state.stream;
      if (s && s.requestId) api.chat.abort(s.requestId).catch(() => {});
    }

    /* ---- online state ---- */
    const onNet = () => {
      state.online = navigator.onLine !== false;
      render();
    };
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    offs.push(() => window.removeEventListener('online', onNet), () => window.removeEventListener('offline', onNet));

    /* ---- rendering ---- */
    let refs = {};

    function focusComposer() {
      if (refs.input && !refs.input.disabled) refs.input.focus();
    }

    function render() {
      if (dead) return;
      let keep = refs.input ? refs.input.value : '';
      if (state.draft) {
        keep = keep ? state.draft + '\n' + keep : state.draft;
        state.draft = '';
      }
      const hadFocus = refs.input && document.activeElement === refs.input;
      app.replaceChildren();
      refs = {};
      if (!state.hasKey) {
        app.classList.add('no-key');
        app.append(renderKeyForm());
      } else {
        app.classList.remove('no-key');
        app.append(renderList(), renderMain(keep));
        if (hadFocus) focusComposer();
        scrollDown();
      }
      if (refocus) {
        const names = refocus;
        refocus = null;
        for (const n of names) {
          const t = app.querySelector('[data-focus="' + n + '"]');
          if (t && !t.disabled) {
            t.focus();
            break;
          }
        }
      }
    }

    function renderKeyForm() {
      const box = el('section', 'key-form');
      box.setAttribute('aria-labelledby', 'chat-key-h');
      const h = el('h2', 'h2', 'AI Chat');
      h.id = 'chat-key-h';
      box.append(h, el('p', 'lead', 'Add your Anthropic API key to start.'));
      const row = el('div', 'row');
      const input = el('input');
      input.type = 'password';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = 'sk-ant-...';
      input.setAttribute('aria-label', 'Anthropic API key');
      input.dataset.focus = 'key-input';
      const save = button('Save key', '');
      const note = el('p', 'note');
      note.setAttribute('role', 'status');
      note.textContent = state.keyError;
      const submit = async () => {
        const v = input.value.trim();
        if (!v) {
          note.textContent = 'Paste a key first.';
          input.focus();
          return;
        }
        save.disabled = true;
        try {
          await api.secrets.set(KEY, v);
          input.value = '';
          state.keyError = '';
          await checkKey();
          render();
          focusComposer();
        } catch (e) {
          save.disabled = false;
          state.keyError = /NOT_IMPLEMENTED/.test(String(e && e.message)) ? 'Saving a key needs the vault, which is not built yet.' : errorText(e);
          note.textContent = state.keyError;
        }
      };
      save.addEventListener('click', submit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submit();
      });
      row.append(input, save);
      const hint = el('p', 'note');
      hint.append('Stored in your Keychain. Get a key at ');
      const a = el('a', null, 'console.anthropic.com');
      a.href = 'https://console.anthropic.com';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        api.app.openExternal('https://console.anthropic.com').catch(() => {});
      });
      hint.append(a, '.');
      box.append(row, note, hint);
      return box;
    }

    function renderList() {
      const side = el('aside', 'list');
      side.setAttribute('aria-label', 'Conversations');
      const top = el('div', 'list-top');
      const nc = button('New chat', 'btn-small', newChat);
      nc.dataset.focus = 'new-chat';
      top.append(nc);
      const ul = el('ul', 'convs');
      for (const c of state.convs) {
        const li = el('li');
        const b = el('button', 'conv', c.title || 'Untitled');
        b.type = 'button';
        b.title = c.title;
        if (c.id === state.id) b.setAttribute('aria-current', 'true');
        b.addEventListener('click', () => {
          if (state.stream) return;
          state.id = c.id;
          state.error = '';
          state.retry = null;
          state.confirm = null;
          stick = true;
          render();
        });
        li.append(b);
        ul.append(li);
      }
      if (!state.convs.length) ul.append(el('li', 'empty', 'No chats yet.'));
      const foot = el('div', 'list-foot');
      if (state.confirm === 'key') {
        foot.append(el('span', 'note', 'Remove the saved key?'));
        const row = el('div', 'row');
        const yes = button('Remove key', 'btn-small', async () => {
          try {
            await api.secrets.delete(KEY);
          } catch (e) {
            ctx.shell.toast({ text: errorText(e) });
          }
          state.confirm = null;
          await checkKey();
          refocus = ['remove-key', 'key-input'];
          render();
        });
        const no = button('Cancel', 'btn-small btn-ghost', () => {
          state.confirm = null;
          refocus = ['remove-key'];
          render();
        });
        row.append(yes, no);
        foot.append(row);
        foot.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') no.click();
        });
        queueMicrotask(() => no.isConnected && yes.focus());
      } else {
        const rk = button('Remove key', 'btn-small btn-ghost', () => {
          state.confirm = 'key';
          render();
        });
        rk.dataset.focus = 'remove-key';
        foot.append(rk);
      }
      side.append(top, ul, foot);
      return side;
    }

    function renderMain(keepText) {
      const main = el('section', 'main');
      main.setAttribute('aria-label', 'Conversation');
      const conv = current();

      const head = el('header', 'head');
      const title = el('h2', 'h2', conv ? conv.title : 'New chat');
      head.append(title);
      const right = el('div', 'head-right');
      const sel = el('select');
      sel.setAttribute('aria-label', 'Model');
      for (const [id, label] of modelOptions()) {
        const o = el('option', null, label);
        o.value = id;
        sel.append(o);
      }
      sel.value = conv ? conv.model || state.model : state.model;
      sel.disabled = Boolean(state.stream);
      sel.addEventListener('change', () => {
        state.model = sel.value;
        if (conv) {
          conv.model = sel.value;
          saveSoon();
        }
      });
      right.append(sel);
      if (conv) {
        if (state.confirm === 'delete') {
          right.append(el('span', 'note', 'Delete this chat?'));
          const del = button('Delete chat', 'btn-small', async () => {
            state.convs = state.convs.filter((c) => c.id !== conv.id);
            state.id = null;
            state.confirm = null;
            await saveNow();
            refocus = ['new-chat'];
            render();
          });
          const cancel = button('Cancel', 'btn-small btn-ghost', () => {
            state.confirm = null;
            refocus = ['delete-chat'];
            render();
          });
          right.append(del, cancel);
          right.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') cancel.click();
          });
          queueMicrotask(() => cancel.isConnected && cancel.focus());
        } else {
          const b = button('Delete chat', 'btn-small btn-ghost', () => {
            state.confirm = 'delete';
            render();
          });
          b.dataset.focus = 'delete-chat';
          b.disabled = Boolean(state.stream);
          right.append(b);
        }
      }
      head.append(right);

      const log = el('div', 'log');
      log.tabIndex = 0;
      log.setAttribute('role', 'log');
      log.setAttribute('aria-label', 'Messages');
      log.addEventListener('scroll', () => {
        stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      });
      refs.log = log;
      const msgs = conv ? conv.messages : [];
      if (!msgs.length && !state.stream) log.append(el('p', 'empty-main', 'Ask something to start a chat.'));
      for (const m of msgs) log.append(renderMessage(m.role, m.content, false));
      if (state.stream) {
        const node = renderMessage('assistant', state.stream.text, true);
        refs.streamBody = node.querySelector('.body');
        log.append(node);
      }
      if (state.error) {
        const err = el('div', 'error');
        err.setAttribute('role', 'alert');
        err.append(el('span', null, state.error));
        if (state.retry) {
          const again = state.retry;
          err.append(
            button('Try again', 'btn-small', () => {
              // The text may also sit in the composer after the failure; drop that copy.
              if (refs.input && refs.input.value.trim() === again.trim()) refs.input.value = '';
              state.draft = '';
              send(again);
            }),
          );
        }
        log.append(err);
      }

      const comp = el('form', 'composer');
      const ta = el('textarea');
      ta.rows = 2;
      ta.value = keepText || '';
      ta.setAttribute('aria-label', 'Message');
      ta.placeholder = state.online ? 'Message Claude' : 'You are offline.';
      ta.disabled = !state.hasKey;
      refs.input = ta;
      const submit = () => {
        const v = ta.value.trim();
        if (!v || state.stream || !state.online) return;
        ta.value = '';
        send(v);
      };
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          submit();
        }
      });
      comp.addEventListener('submit', (e) => {
        e.preventDefault();
        submit();
      });
      const actions = el('div', 'composer-actions');
      const status = el('span', 'note', state.online ? '' : 'You are offline.');
      status.setAttribute('role', 'status');
      actions.append(status);
      if (state.stream) {
        const stopBtn = button('Stop', 'btn-ghost', stop);
        stopBtn.disabled = !state.stream.requestId;
        actions.append(stopBtn);
      } else {
        const sendBtn = button('Send', '');
        sendBtn.type = 'submit';
        sendBtn.disabled = !state.online;
        actions.append(sendBtn);
      }
      comp.append(ta, actions);
      main.append(head, log, comp);
      return main;
    }

    function renderMessage(role, text, streaming) {
      const m = el('article', 'msg ' + role);
      m.append(el('h3', 'who', role === 'user' ? 'You' : 'Claude'));
      const body = el('div', 'body');
      if (role === 'user') {
        const p = el('p', null, text);
        body.append(p);
      } else renderBody(body, text, streaming);
      m.append(body);
      return m;
    }

    function updateStreaming() {
      if (refs.streamBody && state.stream) {
        renderBody(refs.streamBody, state.stream.text, true);
        scrollDown();
      }
    }
    function scrollDown() {
      if (refs.log && stick) refs.log.scrollTop = refs.log.scrollHeight;
    }

    /* ---- go ---- */
    await Promise.all([load(), checkKey()]);
    if (state.convs[0]) state.id = state.convs[0].id;
    render();
    focusComposer();

    const flush = () => {
      if (saveTimer) saveNow();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);

    this._cleanup = () => {
      dead = true;
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      if (state.stream && state.stream.requestId) api.chat.abort(state.stream.requestId).catch(() => {});
      for (const off of offs) off();
      if (saveTimer) saveNow();
    };
  },

  unmount() {
    if (this._cleanup) this._cleanup();
    this._cleanup = null;
  },
};
