// Local server for testing: serves the site and lets /admin/ save to this folder.
// It only listens on this computer and is never deployed to GitHub Pages.
import http from "node:http";
import { readFile, writeFile, mkdir, rm, rename } from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import payments from "../stripe/worker.js";

const ROOT = path.resolve(process.env.SITE_ROOT || fileURLToPath(new URL("..", import.meta.url)));
if (existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
const PORT = Number(process.env.PORT || 8080);
const HOSTS = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".md": "text/plain; charset=utf-8",
};
const IMAGE = /^assets\/images\/(uploads\/)?[\w-]+\.(jpg|png|webp)$/;
const MAX_BODY = 80 * 1024 * 1024;

const reply = (res, code, body, type = "application/json") => {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

async function save(req, res) {
  // Only this site's own admin page may write (blocks other websites open in the browser)
  if (req.headers.origin !== `http://${req.headers.host}` || req.headers["content-type"] !== "application/json") {
    return reply(res, 403, { error: "Not allowed" });
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) return reply(res, 413, { error: "Too many images in one save. Save in smaller batches." });
    chunks.push(c);
  }
  const { content, images = {}, deleted = [] } = JSON.parse(Buffer.concat(chunks));
  if (!content || !Array.isArray(content.products)) return reply(res, 400, { error: "Invalid content" });
  if (![...Object.keys(images), ...deleted].every((p) => IMAGE.test(p))) return reply(res, 400, { error: "Invalid image path" });

  for (const [p, dataUrl] of Object.entries(images)) {
    const file = path.join(ROOT, p);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, Buffer.from(dataUrl.split(",")[1], "base64"));
  }
  const target = path.join(ROOT, "data/site.json");
  await writeFile(target + ".tmp", JSON.stringify(content, null, 2) + "\n");
  await rename(target + ".tmp", target);
  for (const p of deleted) await rm(path.join(ROOT, p), { force: true });
  reply(res, 200, { ok: true });
}

// Runs the same payment code as the Cloudflare Worker, but only ever with a test key
async function pay(req, res) {
  const key = process.env.STRIPE_SECRET_KEY || "";
  if (key && !/^(sk|rk)_test_/.test(key)) return reply(res, 503, { error: "Use a Stripe TEST key (sk_test_ or rk_test_) on your computer. Real payments run on the live site only." });
  const base = `http://${req.headers.host}`;
  const chunks = [];
  for await (const c of req) if (chunks.push(c) > 100) return reply(res, 413, { error: "Too large" });
  const out = await payments.fetch(
    new Request(base + req.url, { method: req.method, headers: req.headers.origin ? { Origin: req.headers.origin } : {}, body: req.method === "POST" ? Buffer.concat(chunks) : undefined }),
    { STRIPE_SECRET_KEY: key, SITE_URL: base + "/", STRIPE_API: process.env.STRIPE_API });
  reply(res, out.status, await out.text());
}

http.createServer(async (req, res) => {
  try {
    if (!HOSTS.includes(req.headers.host)) return reply(res, 403, { error: "Unknown host" });
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/__admin/ping") return reply(res, 200, { local: true });
    if (url.pathname === "/__admin/save" && req.method === "POST") return await save(req, res);
    if (url.pathname.startsWith("/__stripe/")) return await pay(req, res);
    let p = decodeURIComponent(url.pathname);
    if (p === "/admin") { res.writeHead(301, { Location: "/admin/" }); return res.end(); }
    if (p.endsWith("/")) p += "index.html";
    const file = path.resolve(ROOT, "." + p);
    if (!file.startsWith(ROOT + path.sep) || p.split("/").some((s) => s.startsWith("."))) return reply(res, 404, "Not found", "text/plain");
    reply(res, 200, await readFile(file), TYPES[path.extname(file)] || "application/octet-stream");
  } catch (e) {
    if (["ENOENT", "EISDIR"].includes(e.code)) return reply(res, 404, "Not found", "text/plain");
    console.error(e);
    reply(res, 500, { error: "Server error: " + e.message });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Site:  http://localhost:${PORT}/\nAdmin: http://localhost:${PORT}/admin/`));
