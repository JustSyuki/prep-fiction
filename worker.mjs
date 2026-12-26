// Cloudflare Worker: serves the PWA, the dashboards app, and the dashboard API routes.
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, convertToModelMessages, stepCountIs } from "ai";
import { OpenUIApiError, ToolExecutionError } from "@openuidev/server";
import { createOpenUI } from "./lib/openui.mjs";

const AGENT_PROMPT = [
  "You help people explore Prep Fiction's recipe catalog (2,067 recipes) with live dashboards: costs, nutrition, cuisines, meal types, stores and ingredients.",
  "Use create_dashboard only when the user asks for a dashboard; use edit_dashboard to change the latest dashboard. Read a dashboard with get_dashboard when asked about one.",
  "For create_dashboard, give a short title and a prompt that says what to show, who it's for, and which data tools to use (get_recipe_stats, get_recipe_catalog, get_store_prices, get_ingredient_costs). Leave layout, queries, date ranges, sections, charts and filters to the dashboard model unless the user asked for them. Do not put numbers in the prompt.",
  "After a dashboard tool returns, reply in one short sentence. For ordinary questions, reply briefly in plain text.",
].join("\n");

const UID_RE = /^[a-zA-Z0-9_-]{8,96}$/;

function userFromRequest(request) {
  const cookies = Object.fromEntries(
    (request.headers.get("cookie") || "")
      .split(";")
      .map((c) => c.trim().split("="))
      .filter((p) => p.length === 2)
      .map(([k, v]) => [k, decodeURIComponent(v)]),
  );
  const existing = cookies.pf_uid;
  const userId = existing && UID_RE.test(existing) ? existing : crypto.randomUUID();
  return { userId, isNew: userId !== existing };
}

function withCookie(response, userId, isNew) {
  if (isNew) response.headers.append("Set-Cookie", `pf_uid=${userId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`);
  return response;
}

function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
}

async function handleApi(request, env, url) {
  const { userId, isNew } = userFromRequest(request);
  const { openui, dashboards } = createOpenUI(env);
  const setCookie = (response) => withCookie(response, userId, isNew);

  if (url.pathname === "/api/frontend-token" && request.method === "POST") {
    try {
      const token = await openui.createFrontendToken({ userId }, { signal: request.signal });
      return setCookie(json(200, token, { "Cache-Control": "private, no-store" }));
    } catch (error) {
      const status = error instanceof OpenUIApiError ? (error.status ?? 500) : 500;
      console.error("[frontend-token]", error);
      return setCookie(json(status, { error: "Could not create a frontend token." }));
    }
  }

  if (url.pathname === "/api/interpreter" && request.method === "POST") {
    try {
      const body = await request.json();
      const result = await dashboards.interpreter.execute(body, { userId }, { signal: request.signal });
      return setCookie(json(200, { result }));
    } catch (error) {
      const known = error instanceof ToolExecutionError || error instanceof OpenUIApiError;
      if (!known) console.error("[interpreter]", error);
      return setCookie(
        json(known ? (error.status ?? 500) : 500, {
          error: {
            code: known ? error.code : "internal_error",
            message: error instanceof Error ? error.message : String(error),
          },
        }),
      );
    }
  }

  if (url.pathname === "/api/chat" && request.method === "POST") {
    try {
      const body = await request.json();
      const gateway = createOpenAI({ apiKey: env.THESYS_API_KEY, baseURL: "https://api.thesys.dev/v1" });
      const model = env.OPENUI_MODEL || "google/gemini-4-hydrogen-free";
      const tools = await dashboards.tools({ userId }, { stream: true, signal: request.signal });
      const result = streamText({
        model: gateway.chat(model),
        system: AGENT_PROMPT,
        messages: await convertToModelMessages(body.messages || []),
        tools,
        stopWhen: stepCountIs(8),
        abortSignal: request.signal,
      });
      const response = result.toUIMessageStreamResponse({
        onError: (error) => {
          console.error("[chat stream]", error);
          return error instanceof Error ? error.message : "Chat error";
        },
      });
      return setCookie(response);
    } catch (error) {
      console.error("[chat]", error);
      const e = error?.error ?? error;
      return setCookie(json(500, { error: { type: e?.type || "internal_error", message: e?.message || "Chat error" } }));
    }
  }

  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      const response = await handleApi(request, env, url);
      if (response) return response;
      return json(404, { error: "Not found" });
    }

    if (url.pathname === "/") {
      return env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
    }

    if (url.pathname === "/dashboards" || url.pathname === "/dashboards/") {
      const target = new URL("/dashboards/dist/index.html", url);
      return env.ASSETS.fetch(new Request(target, request));
    }
    if (url.pathname.startsWith("/dashboards/")) {
      const target = new URL(url);
      target.pathname = "/dashboards/dist" + url.pathname.slice("/dashboards".length);
      return env.ASSETS.fetch(new Request(target, request));
    }

    return env.ASSETS.fetch(request);
  },
};
