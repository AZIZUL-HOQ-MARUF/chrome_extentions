chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.captureVisibleTab(null, { format: 'png' }, (dataUrl) => {
    if (chrome.runtime.lastError) {
      console.error('Capture failed:', chrome.runtime.lastError.message);
      return;
    }
    chrome.storage.local.set({ pendingScreenshot: dataUrl }, () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('editor.html') });
    });
  });
});
