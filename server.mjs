// Local server for Prep Fiction + OpenUI Dashboards.
// Serves the PWA, the built dashboards app, and the dashboard API routes.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, convertToModelMessages, stepCountIs } from "ai";
import { OpenUIApiError, ToolExecutionError } from "@openuidev/server";
import { createOpenUI } from "./lib/openui.mjs";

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

const { openui, dashboards } = createOpenUI(process.env);

const PORT = Number(process.env.PF_PORT || 4173);
const HOST = "127.0.0.1";
const MODEL = process.env.OPENUI_MODEL || "google/gemini-4-hydrogen-free";

const gateway = createOpenAI({
  apiKey: process.env.THESYS_API_KEY,
  baseURL: "https://api.thesys.dev/v1",
});

const AGENT_PROMPT = [
  "You help people explore Prep Fiction's recipe catalog (2,067 recipes) with live dashboards: costs, nutrition, cuisines, meal types, stores and ingredients.",
  "Use create_dashboard only when the user asks for a dashboard; use edit_dashboard to change the latest dashboard. Read a dashboard with get_dashboard when asked about one.",
  "For create_dashboard, give a short title and a prompt that says what to show, who it's for, and which data tools to use (get_recipe_stats, get_recipe_catalog, get_store_prices, get_ingredient_costs). Leave layout, queries, date ranges, sections, charts and filters to the dashboard model unless the user asked for them. Do not put numbers in the prompt.",
  "After a dashboard tool returns, reply in one short sentence. For ordinary questions, reply briefly in plain text.",
].join("\n");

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

function userFromRequest(req) {
  const cookies = Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .map((c) => c.trim().split("="))
      .filter((p) => p.length === 2)
      .map(([k, v]) => [k, decodeURIComponent(v)]),
  );
  const existing = cookies.pf_uid;
  const userId = existing && /^[a-zA-Z0-9_-]{8,96}$/.test(existing) ? existing : crypto.randomUUID();
  return { userId, isNew: userId !== existing };
}

function withCookie(res, uid, isNew) {
  if (isNew) res.setHeader("Set-Cookie", `pf_uid=${uid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`);
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

async function handleApi(req, res, url) {
  const { userId, isNew } = userFromRequest(req);
  withCookie(res, userId, isNew);

  if (url.pathname === "/api/frontend-token" && req.method === "POST") {
    try {
      const token = await openui.createFrontendToken({ userId }, { signal: req.signal });
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" });
      res.end(JSON.stringify(token));
    } catch (error) {
      const status = error instanceof OpenUIApiError ? (error.status ?? 500) : 500;
      console.error("[frontend-token]", error);
      json(res, status, { error: "Could not create a frontend token." });
    }
    return true;
  }

  if (url.pathname === "/api/interpreter" && req.method === "POST") {
    try {
      const body = await readJson(req);
      const result = await dashboards.interpreter.execute(body, { userId }, { signal: req.signal });
      json(res, 200, { result });
    } catch (error) {
      const known = error instanceof ToolExecutionError || error instanceof OpenUIApiError;
      if (!known) console.error("[interpreter]", error);
      json(res, known ? (error.status ?? 500) : 500, {
        error: {
          code: known ? error.code : "internal_error",
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
    return true;
  }

  if (url.pathname === "/api/chat" && req.method === "POST") {
    try {
      const body = await readJson(req);
      const tools = await dashboards.tools({ userId }, { stream: true, signal: req.signal });
      const result = streamText({
        model: gateway.chat(MODEL),
        system: AGENT_PROMPT,
        messages: await convertToModelMessages(body.messages || []),
        tools,
        stopWhen: stepCountIs(8),
        abortSignal: req.signal,
      });
      const response = result.toUIMessageStreamResponse({
        onError: (error) => {
          console.error("[chat stream]", error);
          return error instanceof Error ? error.message : "Chat error";
        },
      });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
      res.end();
    } catch (error) {
      console.error("[chat]", error);
      const e = error?.error ?? error;
      const message = e?.message || "Chat error";
      json(res, 500, { error: { type: e?.type || "internal_error", message } });
    }
    return true;
  }

  return false;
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
    if (url.pathname.startsWith("/api/")) {
      const handled = await handleApi(req, res, url);
      if (handled) return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Method not allowed" });

    if (url.pathname === "/dashboards" || url.pathname === "/dashboards/") {
      if (serveFile(res, path.join(ROOT, "dashboards", "dist", "index.html"))) return;
      return json(res, 503, { error: "Dashboards app not built. Run: npm run build:dashboards" });
    }

    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const safe = path.normalize(rel).replace(/^(\.\.[/\\])+/, "");
    const candidates = [
      path.join(ROOT, safe),
      path.join(ROOT, "dashboards", "dist", safe.replace(/^dashboards\//, "")),
      path.join(ROOT, "index.html"),
    ];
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
  console.log(`Dashboards:  http://${HOST}:${PORT}/dashboards/`);
  console.log(`Chat model:  ${MODEL}`);
  if (!process.env.THESYS_API_KEY) console.log("Warning: THESYS_API_KEY is missing in .env");
});
