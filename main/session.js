// Per-app sessions (S3). One persistent partition per app (persist:app-<slug>), so cookies,
// localStorage and IndexedDB survive restarts. Each partition is configured once.
'use strict';

const ALLOWED_PERMISSIONS = Object.freeze(['clipboard-sanitized-write', 'fullscreen', 'notifications']);

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

// Pure decision used by both handlers: allow a permission only for org hosts.
function permissionAllowed(permission, url, orgHosts) {
  return ALLOWED_PERMISSIONS.includes(permission) && orgHosts.includes(hostOf(url));
}

// deps: { electronSession (the `session` module), contract, app, log }
function createSessions({ electronSession, contract, app, log = () => {} }) {
  const configured = new Map(); // partition -> Session

  function configure(ses) {
    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      const url = (details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()) || '';
      callback(permissionAllowed(permission, url, contract.ORG_HOSTS));
    });
    ses.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
      const url = requestingOrigin || (details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()) || '';
      return permissionAllowed(permission, url, contract.ORG_HOSTS);
    });
  }

  function forRepo(repo) {
    const partition = contract.appPartition(repo); // throws on an empty name
    let ses = configured.get(partition);
    if (!ses) {
      ses = electronSession.fromPartition(partition);
      configure(ses);
      configured.set(partition, ses);
      log('session ready:', partition);
    }
    return ses;
  }

  async function flushAll() {
    for (const ses of configured.values()) {
      try {
        ses.flushStorageData();
      } catch (e) {
        log('flush failed:', e.message);
      }
    }
  }

  if (app) app.on('before-quit', flushAll);
  return { forRepo, flushAll, partitions: () => [...configured.keys()] };
}

let instance = null;

function register(ctx) {
  const { app, session } = require('electron');
  instance = createSessions({ electronSession: session, contract: ctx.contract, app, log: ctx.log });
}

const services = {
  forRepo(repo) {
    if (!instance) throw new Error('[FAILED] sessions not ready');
    return instance.forRepo(repo);
  },
};

module.exports = { register, services, createSessions, permissionAllowed, ALLOWED_PERMISSIONS };
