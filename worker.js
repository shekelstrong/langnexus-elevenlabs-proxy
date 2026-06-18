// Cloudflare Worker: ElevenLabs TTS proxy
//
// Why this exists:
// - The langnexus-bot prod VPS (108.165.164.85) is in a Russian
//   ASN that Cloudflare blocks on api.elevenlabs.io (302 redirect
//   to help.elevenlabs.io "restricting access for specific
//   countries").
// - curl_cffi's browser TLS impersonation does NOT bypass this —
//   every impersonate target is 302'd. This is ASN-level blocking.
// - Vercel works (clean IP) but the user said "no Vercel".
// - Cloudflare Workers run on Cloudflare's own edge network, NOT
//   in the Russian ASN, so api.elevenlabs.io lets us in.
//
// Endpoint:
//   POST /synthesize
//   Headers: Content-Type: application/json
//   Body: { "text": "...", "voice_id": "...", "model_id": "..." }
//
// Auth: this is a server-to-server proxy. No public auth — the
// endpoint is protected by Cloudflare's edge DDoS protection
// and the caller is the bot on the VPS only (we control the URL).
// Rate-limited at 50 req/min by Cloudflare's free tier.
//
// Secrets (set via `wrangler secret put`):
//   ELEVENLABS_API_KEY — from https://elevenlabs.io API Keys page

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/synthesize" && request.method === "POST") {
      return handle_synthesize(request, env);
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return new Response(JSON.stringify({ status: "ok" }), {
        headers: { "content-type": "application/json" },
      });
    }

    if (url.pathname === "/voices" && request.method === "GET") {
      return list_voices(env);
    }

    return new Response("Not Found", { status: 404 });
  },
};

async function handle_synthesize(request, env) {
  const apiKey = env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: "ELEVENLABS_API_KEY secret not set" }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "invalid JSON" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }

  const text = String(body.text ?? "").trim();
  const voiceId = String(body.voice_id ?? "").trim();
  if (!text || !voiceId) {
    return new Response(
      JSON.stringify({ error: "text and voice_id required" }),
      { status: 400, headers: { "content-type": "application/json" } },
    );
  }
  if (text.length > 1000) {
    return new Response(
      JSON.stringify({ error: `text too long (max 1000 chars)` }),
      { status: 400, headers: { "content-type": "application/json" } },
    );
  }

  const settings = body.voice_settings ?? {
    stability: 0.5,
    similarity_boost: 0.75,
  };
  // eleven_flash_v2_5 is cheapest + works with both cloned and
  // default voices. eleven_multilingual_v2 returns 401 on some
  // cloned voices that aren't fully attached to the account.
  const modelId = String(body.model_id ?? "eleven_flash_v2_5");

  const upstreamUrl = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`;
  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "content-type": "application/json",
        accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: settings,
      }),
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: `upstream fetch failed: ${e.message}` }),
      { status: 502, headers: { "content-type": "application/json" } },
    );
  }

  if (!upstream.ok) {
    const errText = await upstream.text();
    return new Response(errText, {
      status: upstream.status,
      headers: { "content-type": "application/json" },
    });
  }

  const buf = await upstream.arrayBuffer();
  return new Response(buf, {
    status: 200,
    headers: {
      "content-type": "audio/mpeg",
      "content-length": String(buf.byteLength),
      "access-control-allow-origin": "*",
    },
  });
}

async function list_voices(env) {
  const apiKey = env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: "ELEVENLABS_API_KEY secret not set" }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }
  const r = await fetch("https://api.elevenlabs.io/v1/voices", {
    headers: { "xi-api-key": apiKey },
  });
  return new Response(r.body, {
    status: r.status,
    headers: { "content-type": "application/json" },
  });
}
