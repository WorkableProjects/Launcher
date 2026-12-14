// Navigation helpers shared by the sidebar and the palette (S6).

export function errorText(e) {
  return String((e && e.message) || e).replace(/^\[[A-Z_]+\]\s*/, '');
}

// Opens a tool; a tool that is not built yet gives a toast instead of an error.
export async function openToolSafe(shell, id) {
  try {
    await shell.openTool(id);
  } catch (e) {
    if (/NOT_IMPLEMENTED/.test(String((e && e.message) || e))) shell.toast({ text: 'That tool is not available yet.' });
    else shell.toast({ text: errorText(e) });
  }
}

export async function openApp(api, shell, repo) {
  try {
    await api.tabs.open({ repo: repo.repo || repo.name, url: repo.url });
  } catch (e) {
    shell.toast({ text: errorText(e) });
  }
}

export async function readRepos(api) {
  try {
    const cache = await api.store.read('repo-cache.json');
    return cache && Array.isArray(cache.repos) ? cache.repos : [];
  } catch {
    return [];
  }
}
