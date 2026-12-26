// Local server for Prep Fiction + the AI recipe chat.
// Serves the PWA, the chat page (/ai/) and the chat API (/api/chat).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createChat, cleanMessages } from "./lib/ai.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Minimal .env loader (no dependency). Existing environment values win.
for (const file of [".env.local", ".env"]) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    const value = m[2].replace(/^["']|["']$/g, "");
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

const PORT = Number(process.env.PF_PORT || 4173);
const HOST = "127.0.0.1";
const MODEL = process.env.PF_AI_MODEL || process.env.OPENUI_MODEL || "google/gemini-4-hydrogen-free";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".map": "application/json",
};

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req, limit = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error("Body too large");
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

async function handleChat(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  try {
    const body = await readJson(req);
    const messages = cleanMessages(body.messages);
    if (!messages.length) return json(res, 400, { error: "No message." });

    const abort = new AbortController();
    res.on("close", () => { if (!res.writableEnded) abort.abort(); });

    const result = createChat(process.env, {
      messages,
      store: typeof body.store === "string" ? body.store : undefined,
      lang: body.lang === "en" ? "en" : "fr",
      signal: abort.signal,
    });
    const response = result.toTextStreamResponse();
    res.writeHead(200, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (error) {
    console.error("[chat]", error);
    if (!res.headersSent) json(res, 500, { error: "Chat error" });
    else res.end();
  }
}

function serveFile(res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) return false;
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    if (url.pathname === "/api/chat") return handleChat(req, res);
    if (url.pathname.startsWith("/api/")) return json(res, 404, { error: "Not found" });
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Method not allowed" });

    if (url.pathname === "/ai" || url.pathname === "/ai/") {
      if (serveFile(res, path.join(ROOT, "ai", "index.html"))) return;
      return json(res, 404, { error: "Chat page not found" });
    }

    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const safe = path.normalize(rel).replace(/^(\.\.[/\\])+/, "");
    const candidates = [path.join(ROOT, safe), path.join(ROOT, "index.html")];
    for (const c of candidates) {
      if (!c.startsWith(ROOT)) continue;
      if (serveFile(res, c)) return;
    }
    json(res, 404, { error: "Not found" });
  } catch (error) {
    console.error("[server]", error);
    if (!res.headersSent) json(res, 500, { error: "Server error" });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Prep Fiction: http://${HOST}:${PORT}/`);
  console.log(`AI chat:     http://${HOST}:${PORT}/ai/`);
  console.log(`Chat model:  ${MODEL}`);
  if (!process.env.THESYS_API_KEY) console.log("Warning: THESYS_API_KEY is missing in .env");
});
