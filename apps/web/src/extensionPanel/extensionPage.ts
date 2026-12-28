/** Whether this document is the browser extension's side panel rather than the app in a tab. */
export const isExtensionPage = globalThis.location?.protocol === "chrome-extension:";
