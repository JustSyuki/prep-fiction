// Cloudflare Worker: serves the PWA, the AI chat page (/ai/) and the chat API (/api/chat).
import { createChat, cleanMessages } from "./lib/ai.mjs";

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function handleChat(request, env) {
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });
  try {
    const raw = await request.text();
    if (raw.length > 64 * 1024) return json(413, { error: "Body too large" });
    const body = JSON.parse(raw || "{}");
    const messages = cleanMessages(body.messages);
    if (!messages.length) return json(400, { error: "No message." });

    const result = createChat(env, {
      messages,
      store: typeof body.store === "string" ? body.store : undefined,
      lang: body.lang === "en" ? "en" : "fr",
      signal: request.signal,
    });
    const response = result.toTextStreamResponse();
    return new Response(response.body, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[chat]", error);
    return json(500, { error: "Chat error" });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/chat") return handleChat(request, env);
    if (url.pathname.startsWith("/api/")) return json(404, { error: "Not found" });

    if (url.pathname === "/") {
      return env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
    }

    if (url.pathname === "/ai" || url.pathname === "/ai/") {
      return env.ASSETS.fetch(new Request(new URL("/ai/index.html", url), request));
    }

    return env.ASSETS.fetch(request);
  },
};
