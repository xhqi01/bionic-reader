// Bionic Reader - Content Script
// Bolds the first ~40% of each word's letters

const BIONIC_ATTR = 'data-bionic-processed';
const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT',
  'CODE', 'PRE', 'KBD', 'SAMP', 'VAR', 'HEAD', 'META',
  'LINK', 'TITLE', 'SVG', 'MATH'
]);

let enabled = false;
let originalNodes = new Map(); // store originals for undo

function getBionicLength(word) {
  const clean = word.replace(/[^a-zA-Z\u3040-\u30FF\u4E00-\u9FFF]/g, '');
  const len = clean.length;
  if (len <= 1) return 1;
  if (len <= 3) return 1;
  if (len <= 5) return 2;
  if (len <= 8) return 3;
  return Math.ceil(len * 0.4);
}

// Builds DOM nodes instead of an HTML string, so page text is never parsed as HTML.
// (Text like "<img onerror=...>" shown on a page stays plain text.)
function processBionic(text) {
  const fragment = document.createDocumentFragment();
  const wordPattern = /\b[a-zA-Z]+\b/g;
  let lastIndex = 0;
  let match;

  while ((match = wordPattern.exec(text)) !== null) {
    const word = match[0];
    if (match.index > lastIndex) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const boldLen = getBionicLength(word);
    const b = document.createElement('b');
    b.style.fontWeight = '700';
    b.textContent = word.slice(0, boldLen);
    fragment.appendChild(b);
    if (boldLen < word.length) {
      fragment.appendChild(document.createTextNode(word.slice(boldLen)));
    }
    lastIndex = match.index + word.length;
  }

  if (lastIndex < text.length) {
    fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
  return fragment;
}

function applyBionic(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent;
    if (!text.trim() || !/[a-zA-Z]/.test(text)) return;

    const parent = node.parentNode;
    if (!parent || SKIP_TAGS.has(parent.tagName)) return;
    if (parent.hasAttribute(BIONIC_ATTR)) return;

    const span = document.createElement('span');
    span.setAttribute(BIONIC_ATTR, 'true');
    span.appendChild(processBionic(text));

    originalNodes.set(span, text);
    parent.replaceChild(span, node);
    return;
  }

  if (node.nodeType === Node.ELEMENT_NODE) {
    if (SKIP_TAGS.has(node.tagName)) return;
    if (node.hasAttribute(BIONIC_ATTR)) return;
    if (node.isContentEditable) return;

    // Walk children (collect first to avoid live list issues)
    const children = Array.from(node.childNodes);
    children.forEach(applyBionic);
  }
}

function removeBionic() {
  document.querySelectorAll(`[${BIONIC_ATTR}]`).forEach(span => {
    const original = originalNodes.get(span);
    if (original && span.parentNode) {
      span.parentNode.replaceChild(document.createTextNode(original), span);
    }
  });
  originalNodes.clear();
}

function toggle(newState) {
  enabled = newState;
  if (enabled) {
    applyBionic(document.body);
  } else {
    removeBionic();
  }
}

// On/off is remembered per site (hostname), not globally.
const SITES_KEY = 'bionicSites';
const site = location.hostname;

function saveSiteState(state) {
  chrome.storage.local.get([SITES_KEY], (result) => {
    const sites = result[SITES_KEY] || {};
    if (state) {
      sites[site] = true;
    } else {
      delete sites[site];
    }
    chrome.storage.local.set({ [SITES_KEY]: sites });
  });
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'TOGGLE') {
    toggle(msg.enabled);
    saveSiteState(msg.enabled);
    sendResponse({ ok: true });
  }
  if (msg.type === 'GET_STATE') {
    sendResponse({ enabled });
  }
});

// Init from storage
chrome.storage.local.get([SITES_KEY], (result) => {
  const sites = result[SITES_KEY] || {};
  if (sites[site]) {
    toggle(true);
  }
});

// Clean up the old global setting from v1.0
chrome.storage.local.remove('bionicEnabled');
