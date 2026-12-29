// Gives a recording to the program that listens for dictation, as the window does, and looks for a word in what it heard:
//   node listener-check.mjs <program> <folder of its models> <recording, 16000 samples a second, 16 bits, one channel> <word>
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [program, models, recording, word] = process.argv.slice(2), sound = readFileSync(recording), pcm = sound.subarray(sound.indexOf("data") + 8);
const child = spawn(program, [join(models, "en-ru-uk.tzf"), join(models, "silero_vad.onnx")], { stdio: ["pipe", "pipe", "inherit"] });
const wish = (kind, body = Buffer.alloc(0)) => { const head = Buffer.alloc(5); head.write(kind); head.writeUInt32LE(body.length, 1); child.stdin.write(Buffer.concat([head, body])); };
const end = (code, ...words) => { console.log(...words); child.kill(); process.exit(code); };
let rest = "";
child.stdout.on("data", data => {
  const lines = (rest += data).split("\n"); rest = lines.pop();
  for (const line of lines) {
    const said = JSON.parse(line);
    if (said.ready) { console.log("ready"); wish("b", Buffer.from("en\n")); for (let at = 0; at < pcm.length; at += 32000) wish("s", pcm.subarray(at, at + 32000)); wish("e"); }
    if (said.trouble) end(1, "trouble");
    if (said.final) end(said.text.toLowerCase().includes(word) ? 0 : 1, "heard:", said.text);
  }
});
child.on("error", error => { end(1, error.message); }); child.on("exit", code => { end(1, "ended by itself", code); });
setTimeout(() => { end(1, "too long"); }, 60000);
