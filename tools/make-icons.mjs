// Renders icons/icon.svg to icons/icon{16,32,48,128}.png with a Chromium browser in headless mode.
// Usage: node tools/make-icons.mjs [path-to-chrome-or-brave]
// The 16 px icon uses a thicker outline and no eye, so it stays clear in the toolbar.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const browser = process.argv[2] || "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe";
const svg = readFileSync(join(root, "icons", "icon.svg"), "utf8").replace(/<title>.*?<\/title>/, "");
const small = svg.replace('stroke-width="5"', 'stroke-width="7"').replace(/<circle cx="20"[^>]*\/>/, "");
const port = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions",
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "icons-"))}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
let wsUrl;
for (let i = 0; i < 50 && !wsUrl; i++) {
  try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch {}
  if (!wsUrl) await sleep(200);
}
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const waiting = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
for (const size of [16, 32, 48, 128]) {
  const art = (size <= 16 ? small : svg).replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
  await send("Emulation.setDeviceMetricsOverride", { width: size, height: size, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "data:text/html;charset=utf-8," + encodeURIComponent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${art}`) });
  await sleep(400);
  const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
  writeFileSync(join(root, "icons", `icon${size}.png`), Buffer.from(shot.result.data, "base64"));
  console.log("icon" + size + ".png");
}
ws.close();
proc.kill();
process.exit(0);
