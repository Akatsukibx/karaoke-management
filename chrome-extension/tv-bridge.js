(() => {
  const VERSION = '1.0.0';

  try {
    document.documentElement.dataset.ktExtension = VERSION;
  } catch {
    // Ignore early documentElement write errors
  }

  function postToPage(payload) {
    try {
      window.postMessage({ source: 'karaoketube-ext', ...payload }, window.location.origin);
    } catch {
      // Ignore postMessage failure
    }
  }

  function announceHello() {
    try {
      if (document.documentElement) {
        document.documentElement.dataset.ktExtension = VERSION;
      }
    } catch {
      // Ignore
    }
    postToPage({ type: 'ext-hello', version: VERSION });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'karaoketube-page') return;

    if (data.type === 'page-hello') {
      announceHello();
    } else if (data.type === 'set-state') {
      try {
        chrome.runtime.sendMessage({
          type: 'KT_SET_STATE',
          enabled: Boolean(data.enabled),
          pitchSemitones: Number(data.pitchSemitones) || 0,
        }).catch(() => {});
      } catch {
        // Extension context invalidated after reload
      }
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== 'KT_YT_STATUS') return;
    postToPage({
      type: 'ext-status',
      ready: Boolean(msg.ready),
      hooked: Boolean(msg.hooked),
      engine: msg.engine || '',
      needsGesture: Boolean(msg.needsGesture),
      error: msg.error || '',
    });
  });

  announceHello();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', announceHello, { once: true });
  }
})();
