// Settings: the one-line update state. Pure.
export function updateLine(s) {
  if (!s) return 'Updates run only in the installed app.';
  const v = s.version || '';
  switch (s.status) {
    case 'current':
      return 'You have the latest version.';
    case 'ready':
      return 'Version ' + v + ' is ready. It installs when you quit.';
    case 'downloading':
      return 'Downloading version ' + v + '.';
    case 'manual':
      return 'Version ' + v + ' is available.';
    case 'checking':
      return 'Checking for updates.';
    case 'error':
      return s.error || 'Could not check for updates.';
    default:
      return 'Updates run only in the installed app.';
  }
}
