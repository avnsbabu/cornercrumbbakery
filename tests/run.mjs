// Runs both halves of the suite at the same time, each with its own server and temp copy
import { spawn } from "node:child_process";
const run = (PART) => new Promise((done) => {
  const p = spawn(process.execPath, [new URL("./site.test.mjs", import.meta.url).pathname], { env: { ...process.env, PART } });
  let out = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  p.on("exit", (code) => { console.log(`===== ${PART} =====${out}`); done(code); });
});
process.exitCode = (await Promise.all([run("site"), run("admin")])).some((c) => c !== 0) ? 1 : 0;
