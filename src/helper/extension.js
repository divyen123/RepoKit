// The background part of the RepoKit Helper extension. On this computer the helper starts by itself; on other sites
// only after a click on the icon, and only in that tab.
chrome.action.onClicked.addListener(async (tab) => {
  try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['helper.js'], world: 'MAIN' }); } catch (error) { console.warn('The helper can’t run on this page.', error); }
});
