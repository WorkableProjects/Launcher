// Navigation decisions for tab views (S1). Pure: the contract is passed in.
'use strict';

// Top-level navigation inside a tab (will-navigate, will-redirect).
//   'allow'     load it in the tab
//   'external'  stop, open in the default browser (https only)
//   'block'     stop, do nothing
function decideNavigation(contract, url, startUrl) {
  if (contract.isAllowedTabNavigation(url, startUrl)) return 'allow';
  return isHttps(url) ? 'external' : 'block';
}

// window.open / target=_blank from a tab.
//   'popup'     controlled auth popup sharing the tab's session
//   'same-tab'  allowed app URL, load it in the tab itself
//   'external'  default browser
//   'deny'      nothing
function decideWindowOpen(contract, url, startUrl) {
  // Google Identity Services rejects OAuth inside embedded popup windows. Keep the
  // authorization page in the app tab so the user can complete sign-in in-context.
  if (contract.isGoogleAuth && contract.isGoogleAuth(url)) return 'same-tab';
  if (contract.isAuthPopup(url)) return 'popup';
  if (contract.isAllowedTabNavigation(url, startUrl)) return 'same-tab';
  return isHttps(url) ? 'external' : 'deny';
}

// Navigation inside an auth popup: the sign-in site itself, or back to the app (the OAuth redirect).
function decidePopupNavigation(contract, url, startUrl) {
  if (contract.isAuthPopup(url) || contract.isAllowedTabNavigation(url, startUrl)) return 'allow';
  return isHttps(url) ? 'external' : 'block';
}

function isHttps(url) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

module.exports = { decideNavigation, decideWindowOpen, decidePopupNavigation, hostOf };
