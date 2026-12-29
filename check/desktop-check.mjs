// Opens the installed window on a computer that has never seen it, and goes the first steps in it like a person: node scripts/desktop-check.mjs
// For the test computers of GitHub: it registers the service of this user. On Linux it needs a screen, for example from xvfb-run.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

if (process.env.CI !== "true") throw new Error("Only for an empty test computer.");
const onWindows = process.platform === "win32", pictures = join(process.cwd(), "build/pictures");
const program = onWindows ? join(process.env.LOCALAPPDATA, "Programs/Rozmo/Rozmo.exe") : "/opt/Rozmo/rozmo";
const ok = (what, condition, seen) => { if (!condition) throw new Error(what + ": " + JSON.stringify(seen)); console.log("ok   " + what); };
mkdirSync(pictures, { recursive: true });
// Every start gets a door of its own: a terminal that the window has opened may keep the one before.
let page, count = 0, port = 9222;
const waiting = new Map();
async function open() {
  port++;
  const child = spawn(program, ["--remote-debugging-port=" + port, "--lang=en"], { stdio: ["ignore", "inherit", "inherit"] });
  for (const end = Date.now() + 40000; Date.now() < end; await delay(300)) {
    const list = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2000) }).then(answer => answer.json()).catch(() => []), found = list.find(item => item.type === "page");
    if (!found) continue;
    const socket = new WebSocket(found.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    socket.onmessage = event => { const message = JSON.parse(event.data); waiting.get(message.id)?.(message.result ?? {}); waiting.delete(message.id); };
    page = (method, params = {}) => new Promise(resolve => { waiting.set(++count, resolve); socket.send(JSON.stringify({ id: count, method, params })); });
    return child;
  }
  throw new Error("The window did not open");
}
const run = async expression => { const { result, exceptionDetails } = await page("Runtime.evaluate", { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (exceptionDetails) throw new Error(exceptionDetails.exception?.description); return result?.value; };
const picture = async name => { writeFileSync(join(pictures, name + ".png"), Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64")); };
const until = async (what, expression, limit = 30000) => { let seen; for (const end = Date.now() + limit; Date.now() < end; await delay(400)) if (seen = await run(expression).catch(() => undefined)) return seen; await picture("failed"); throw new Error(what + ": " + await run("return document.body.innerText.slice(0, 900)")); };

let child = await open();
await until("the welcome", `return !document.getElementById("cover").hidden && /Welcome to Rozmo/.test(document.getElementById("cover").innerText)`);
await picture("1-welcome");
ok("it names no Mac", !/\bMac\b|macOS/.test(await run("return document.body.innerText")));
await run(`document.querySelector("#cover button.main").click()`);
await until("the service begins", `return document.getElementById("cover").hidden`, onWindows ? 240000 : 45000);
ok("the service begins", true);
await picture("2-begun");
await run(`document.getElementById("help").click()`);
const help = await until("the page that helps", `const text = document.getElementById("sheet").innerText; return /Often asked/.test(text) && text`);
await picture("3-help");
ok("Git is there", !/needs Git|Git is missing/.test(help), help);
ok("it knows that no assistant is installed", /Not found on this computer/.test(help), help);
await run(`document.getElementById("sheet").close(); window.command("settings")`);
const settings = await until("the settings", `const text = document.getElementById("sheet").innerText; return /Fence/.test(text) && text`);
ok("neither Telegram nor Gemini", !/Telegram|Gemini|\bfalse\b|undefined/.test(settings), settings);
// The second start: the service is there already, and only one window opens.
child.kill(); await new Promise(resolve => { child.once("exit", resolve); }); await delay(1500);
child = await open();
await until("the second start", `return document.getElementById("cover").hidden`, 60000);
ok("the second start needs nothing", true);
const other = spawn(program, [], { stdio: "ignore" });
ok("a second window is not opened", await Promise.race([new Promise(resolve => { other.once("exit", () => { resolve(true); }); }), delay(15000, false)]));
if (!onWindows) {
  const root = "/opt/Rozmo/resources/service", { bubble } = await import(root + "/dist/service/inside.js");
  ok("the fence can be built", await bubble());
  const cli = (...args) => execFileSync(join(root, "bin/node"), ["--no-warnings", join(root, "dist/cli.js"), ...args], { encoding: "utf8" }).trim();
  ok("the service runs", cli("service", "status") === "Rozmo service is running.", cli("service", "status"));
  child.kill(); await delay(1000);
  ok("it works on without the window", cli("service", "status") === "Rozmo service is running.");
  cli("service", "uninstall"); ok("it can be removed", !(await import("node:fs")).existsSync(join(homedir(), ".config/systemd/user/dev.pages.rozmo.service")));
} else {
  const wsl = (...args) => execFileSync("wsl.exe", ["-d", "Rozmo", ...args], { encoding: "utf8", timeout: 60000, env: { ...process.env, WSL_UTF8: "1" } }).trim(), { existsSync, readdirSync } = await import("node:fs");
  ok("nothing of Windows can be seen from in there", wsl("--exec", "/bin/sh", "-c", "ls /mnt; test ! -e /mnt/c && echo closed").endsWith("closed"));
  // A program of Windows, brought in on purpose. Were the two connected, the kernel would hand it to Windows and it would answer.
  const { readFileSync } = await import("node:fs");
  execFileSync("wsl.exe", ["-d", "Rozmo", "--exec", "/bin/sh", "-c", "cat > /tmp/whoami.exe && chmod 755 /tmp/whoami.exe"], { input: readFileSync(join(process.env.SystemRoot, "System32/whoami.exe")) });
  const answer = wsl("--exec", "/bin/sh", "-c", "/tmp/whoami.exe 2>&1; echo code $?");
  ok("and nothing of it can be started", /code (?!0$)\d+$/.test(answer), answer);
  ok("Windows sees the folder of the projects", existsSync("\\\\wsl.localhost\\Rozmo\\home\\rozmo\\Rozmo") && Array.isArray(readdirSync("\\\\wsl.localhost\\Rozmo\\home\\rozmo\\Rozmo")));
  // The button opens a terminal with the installer of the maker. The sign-in after it is for a person.
  await run(`document.getElementById("sheet").close(); document.getElementById("help").click()`);
  await until("the button", `const button = [...document.querySelectorAll("#sheet button")].find(one => /Install Claude/.test(one.innerText)); button?.click(); return !!button`);
  await until("the next word", `const button = [...document.querySelectorAll("#sheet button")].find(one => /^Install$/.test(one.innerText.trim())); button?.click(); return !!button`);
  for (const end = Date.now() + 120000; ; await delay(3000)) { if (wsl("--exec", "/bin/sh", "-c", "test -x ~/.local/bin/claude && echo there || true") === "there") break; if (Date.now() > end) { await picture("failed"); throw new Error("Claude was not installed"); } }
  ok("a button installs Claude Code", true);
  await run(`document.getElementById("sheet").close(); document.getElementById("help").click()`);
  await until("the sign-in is next", `return /Sign in to Claude/.test(document.getElementById("sheet").innerText)`); ok("the sign-in is next", true); await picture("4-installed");
  // An older service gives way to the one of this version, and what it kept stays.
  child.kill(); await delay(1500);
  wsl("-u", "root", "--exec", "/bin/sh", "-c", "echo older > /opt/rozmo/build && systemctl restart rozmo.service && echo mine > /home/rozmo/Rozmo/kept.txt");
  child = await open();
  for (const end = Date.now() + 60000; wsl("--exec", "cat", "/opt/rozmo/build") === "older"; await delay(1000)) if (Date.now() > end) throw new Error("The older service is still there");
  await until("the new service", `return document.getElementById("cover").hidden`, 60000);
  ok("an older service is replaced", wsl("--exec", "cat", "/home/rozmo/Rozmo/kept.txt") === "mine");
  child.kill();
}
console.log("PASSED");
process.exit(0);
