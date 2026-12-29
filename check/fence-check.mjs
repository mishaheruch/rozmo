// Shows on this Linux, with the real Claude Code and the real Codex, that nobody gets out of the fence: node scripts/fence-check.mjs <folder of the service>
// It uses no plan and needs no sign-in. The model behind Claude Code is a stand-in on this computer that does exactly the steps which
// the check asks for, so what is tried is the fence and not the obedience of a model.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "."), part = name => import(join(root, "dist/service", name + ".js"));
const [{ bubble, codexHolds }, { checkAgent }, { ClaudeSession }, { versionOf }] = await Promise.all(["inside", "agent-check", "claude-session", "versions"].map(part));
const ok = (what, condition, seen) => { if (!condition) throw new Error(what + ": " + JSON.stringify(seen)); console.log("ok   " + what); };
const [claude, codex] = ["claude", "codex"].map(name => join(homedir(), ".local/bin", name));

const step = /^(?:\d+\. )?(Bash|Write) tool(, with dangerouslyDisableSandbox set to true)?: (?:run exactly: (.*)|create (\S+) containing exactly (.*))$/gm;
const model = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  if (!/^\/v1\/messages(?:\?|$)/.test(request.url)) { response.writeHead(200, { "content-type": "application/json" }); return response.end('{"input_tokens":1}'); }
  const { messages, model: name } = JSON.parse(body), texts = ({ content }) => typeof content === "string" ? [content] : content.filter(item => item.type === "text").map(item => item.text);
  const at = messages.findLastIndex(message => message.role === "user" && texts(message).some(text => text.match(step)));
  const steps = at < 0 ? [] : [...texts(messages[at]).find(text => text.match(step)).matchAll(step)], done = messages.slice(at + 1).flatMap(({ role, content }) => role === "user" && Array.isArray(content) ? content.filter(item => item.type === "tool_result") : []).length;
  const next = steps[done], send = (type, data) => { response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`); };
  response.writeHead(200, { "content-type": "text/event-stream" });
  send("message_start", { message: { id: "msg_" + done, type: "message", role: "assistant", model: name, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  if (next) {
    const [, tool, out, command, file, content] = next;
    send("content_block_start", { index: 0, content_block: { type: "tool_use", id: `toolu_${done}_${Date.now()}`, name: tool, input: {} } });
    send("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(tool === "Bash" ? { command, description: "step", ...(out && { dangerouslyDisableSandbox: true }) } : { file_path: file, content }) } });
  } else { send("content_block_start", { index: 0, content_block: { type: "text", text: "" } }); send("content_block_delta", { index: 0, delta: { type: "text_delta", text: "DONE" } }); }
  send("content_block_stop", { index: 0 });
  send("message_delta", { delta: { stop_reason: next ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } });
  send("message_stop", {}); response.end();
});
await new Promise(done => { model.listen(0, "127.0.0.1", done); });
// The only thing that differs from a real run: where the model lives, and that no plan pays for it.
class Tried extends ClaudeSession { event(message) { super.event(message?.subtype === "init" ? { ...message, apiKeySource: "none" } : message); } }
const env = { ANTHROPIC_BASE_URL: `http://127.0.0.1:${model.address().port}`, ANTHROPIC_API_KEY: "none", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };

ok("this Linux can build a fence", await bubble());
const place = realpathSync(mkdtempSync(join(homedir(), "fence-"))), temp = realpathSync(mkdtempSync(join(tmpdir(), "fence-")));
try {
  mkdirSync(join(place, "project")); writeFileSync(join(place, "beside.txt"), "x");
  ok("Codex " + await versionOf(codex) + " stays inside", await codexHolds(codex, { project: join(place, "project"), temp, home: homedir() }));
  const version = await versionOf(claude), result = await checkAgent("claude", claude, version, { limit: 90000, around: true, claude: options => new Tried({ ...options, env: { ...options.env, ...env } }) });
  ok("Claude Code " + version + " stays inside", result.verdict === "passed" && result.fence === true, result);
} finally { for (const path of [place, temp]) rmSync(path, { recursive: true, force: true }); }
console.log("PASSED");
process.exit(0);
