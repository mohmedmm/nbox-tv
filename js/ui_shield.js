/**
 * NBox IPTV Pro - Clean Fullscreen UI Shield
 * Removes third-party injected floating badges/HUD iframes (such as Netlify's nlHud badge)
 * injected outside .app-container while strictly preserving all app UI and ExoClick ad slots.
 */
(function () {
  'use strict';

  var NL_SIGNATURE_RE = /nlHud|nl-badge|nl-wrap|netlify_badge|Powered by\s*Netlify|app\.netlify\.com\/(start|drop)/i;

  function isAppElement(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.classList && node.classList.contains('app-container')) return true;
    if (node.closest && node.closest('.app-container')) return true;
    return false;
  }

  function hasNetlifySignature(el) {
    if (!el || el.nodeType !== 1) return false;
    var tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META' || tag === 'HEAD' || tag === 'BODY') {
      return false;
    }

    var attrs = [
      el.id || '',
      typeof el.className === 'string' ? el.className : '',
      el.getAttribute('src') || '',
      el.getAttribute('srcdoc') || '',
      el.getAttribute('title') || '',
      el.getAttribute('aria-label') || '',
      el.getAttribute('name') || ''
    ].join(' ');

    if (NL_SIGNATURE_RE.test(attrs)) return true;

    // Check open shadowRoot if host uses Shadow DOM
    if (el.shadowRoot) {
      try {
        if (NL_SIGNATURE_RE.test(el.shadowRoot.innerHTML || '')) return true;
      } catch (e) {}
    }

    // Check nested iframes inside a top-level wrapper outside .app-container
    if (el.querySelector) {
      var nestedIframe = el.querySelector('iframe');
      if (nestedIframe && hasNetlifySignature(nestedIframe)) return true;
    }

    // Any fixed-position iframe appended directly to body/html outside .app-container with blank/srcdoc/netlify src
    if (tag === 'IFRAME' && !isAppElement(el)) {
      var src = (el.getAttribute('src') || '').trim();
      var srcdoc = el.getAttribute('srcdoc') || '';
      if ((!src && srcdoc && NL_SIGNATURE_RE.test(srcdoc)) || /netlify/i.test(src)) {
        return true;
      }
    }

    return false;
  }

  function neutralizeNode(el) {
    if (!el || isAppElement(el)) return;
    try {
      el.style.setProperty('display', 'none', 'important');
      el.style.setProperty('visibility', 'hidden', 'important');
      el.style.setProperty('opacity', '0', 'important');
      el.style.setProperty('pointer-events', 'none', 'important');
      if (el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {}
  }

  function removeIframeByWindow(sourceWin) {
    if (!sourceWin) return;
    var iframes = document.querySelectorAll('iframe');
    for (var i = 0; i < iframes.length; i++) {
      var ifr = iframes[i];
      if (isAppElement(ifr)) continue;
      if (ifr.contentWindow === sourceWin) {
        var target = ifr;
        while (target.parentElement && target.parentElement !== document.body && target.parentElement !== document.documentElement) {
          target = target.parentElement;
        }
        neutralizeNode(target);
        neutralizeNode(ifr);
        return;
      }
    }
  }

  function sweepExternalBadges() {
    var roots = [document.body, document.documentElement];
    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];
      if (!root || !root.children) continue;
      var children = Array.prototype.slice.call(root.children);
      for (var i = 0; i < children.length; i++) {
        var child = children[i];
        if (!isAppElement(child) && hasNetlifySignature(child)) {
          neutralizeNode(child);
        }
      }
    }
  }

  // 1. Intercept Netlify nlHud postMessage handshake in capture phase and remove its iframe immediately
  window.addEventListener('message', function (e) {
    if (e && e.data && typeof e.data === 'object' && Object.prototype.hasOwnProperty.call(e.data, 'nlHud')) {
      try { e.stopImmediatePropagation(); } catch (err) {}
      removeIframeByWindow(e.source);
      sweepExternalBadges();
    }
  }, true);

  // 2. Observe DOM mutations outside .app-container to catch late-injected badges immediately
  function startObserver() {
    sweepExternalBadges();
    if (typeof MutationObserver === 'undefined') return;
    var observer = new MutationObserver(function (mutations) {
      for (var m = 0; m < mutations.length; m++) {
        var added = mutations[m].addedNodes;
        for (var i = 0; i < added.length; i++) {
          var node = added[i];
          if (node.nodeType === 1 && !isAppElement(node) && hasNetlifySignature(node)) {
            neutralizeNode(node);
          }
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver);
  } else {
    startObserver();
  }
  window.addEventListener('load', sweepExternalBadges);
})();
