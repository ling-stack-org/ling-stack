import { app, BrowserWindow } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";

const label = process.argv
  .find((argument) => argument.startsWith("--ling-windows-provider-target-label="))
  ?.slice("--ling-windows-provider-target-label=".length)
  .trim();
if (label !== "A" && label !== "B") {
  throw new Error("windows_provider_smoke_target_label_invalid");
}
const READY_MARKER = `Ling Windows provider smoke target ${label} ready`;
const CLOSE_ACCEPTED_MARKER = `Ling Windows provider smoke target ${label} close accepted`;
const CLOSED_MARKER = `Ling Windows provider smoke target ${label} closed`;
let targetWindow;

app.on("window-all-closed", () => app.quit());

void app.whenReady().then(async () => {
  targetWindow = new BrowserWindow({
    width: 640,
    height: 400,
    show: true,
    title: `Ling Windows Provider Smoke Target ${label}`,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  const closeRequest = join(app.getPath("userData"), "windows-provider-smoke-close");
  const closePoll = setInterval(() => {
    if (!existsSync(closeRequest)) return;
    clearInterval(closePoll);
    console.log(CLOSE_ACCEPTED_MARKER);
    targetWindow.close();
  }, 25);
  closePoll.unref();
  targetWindow.once("closed", () => {
    clearInterval(closePoll);
    console.log(CLOSED_MARKER);
  });
  const html = `<!doctype html><html><head><meta charset="utf-8">` +
    `<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;color:#eef6ff;` +
    `font:600 28px system-ui;background:linear-gradient(135deg,#12233c,#274f88)}div{padding:28px 36px;` +
    `border:1px solid #ffffff55;border-radius:18px;background:#08111fcc;animation:frame 1s linear infinite alternate}` +
    `@keyframes frame{to{transform:translateX(18px);background:#29417f}}</style></head>` +
    `<body><div>Ling Windows provider smoke target ${label}</div></body></html>`;
  await targetWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  console.log(`${READY_MARKER} pid=${process.pid}`);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
