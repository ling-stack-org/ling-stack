import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

export function isTrustedDesktopDocument(
  input: { readonly getMainWindow: () => BrowserWindow | undefined; readonly trustedDocumentUrl?: string },
  event: IpcMainInvokeEvent,
): boolean {
  const window = input.getMainWindow();
  if (!window || window.isDestroyed()) return false;
  const owner = window.webContents;
  if (owner.isDestroyed() || event.sender !== owner || !event.senderFrame
    || event.senderFrame !== owner.mainFrame || event.senderFrame.detached) return false;
  const url = owner.getURL();
  if (event.senderFrame.url !== url || !input.trustedDocumentUrl || !URL.canParse(url) || !URL.canParse(input.trustedDocumentUrl)) return false;
  const actual = new URL(url);
  const expected = new URL(input.trustedDocumentUrl);
  actual.hash = expected.hash = "";
  actual.search = expected.search = "";
  return actual.protocol === "file:" && actual.href === expected.href;
}
