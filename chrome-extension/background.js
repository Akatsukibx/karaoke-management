const tabStates = new Map();

function clampPitch(n) {
  return Math.max(-6, Math.min(6, Math.round(Number(n) || 0)));
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  if (!msg || typeof msg !== 'object' || tabId === undefined) {
    return false;
  }

  if (msg.type === 'KT_SET_STATE') {
    const state = {
      enabled: Boolean(msg.enabled),
      pitchSemitones: clampPitch(msg.pitchSemitones),
    };
    tabStates.set(tabId, state);
    chrome.tabs.sendMessage(tabId, {
      type: 'KT_APPLY_STATE',
      enabled: state.enabled,
      pitchSemitones: state.pitchSemitones,
    }).catch(() => {
      // YouTube iframe may not be mounted yet
    });
    return false;
  }

  if (msg.type === 'KT_YT_READY') {
    if (tabStates.has(tabId)) {
      sendResponse(tabStates.get(tabId));
    } else {
      sendResponse(null);
    }
    return false;
  }

  if (msg.type === 'KT_YT_STATUS') {
    chrome.tabs.sendMessage(tabId, msg, { frameId: 0 }).catch(() => {
      // Top frame might be unloading
    });
    return false;
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
});
