# langnexus-elevenlabs-proxy

Cloudflare Worker that proxies ElevenLabs TTS requests for the
[langnexus-bot](https://github.com/shekelstrong/langnexus-bot).

## Why

The bot's prod VPS (108.165.164.85) is in a Russian ASN that
Cloudflare blocks on `api.elevenlabs.io` (302 → help.elevenlabs.io
"...restricting access for specific countries"). curl_cffi's
browser TLS impersonation does **not** bypass this — every
impersonate target is 302'd. This is ASN-level blocking.

Vercel works (clean IP) but you said no Vercel. Cloudflare
Workers run on Cloudflare's own edge network, **not** in the
Russian ASN, so `api.elevenlabs.io` lets us in.

## Endpoints

### `POST /synthesize`
```json
{
  "text": "Hello, world",
  "voice_id": "ZcX76PwFSkrkyI78RBTK",
  "model_id": "eleven_flash_v2_5"
}
```
Returns: `audio/mpeg` (MP3) bytes.

### `GET /health`
Returns: `{"status":"ok"}` — useful for CI/CD health checks.

### `GET /voices`
Returns: ElevenLabs voice list (proxied). Useful for finding
voice IDs that are actually attached to the account.

## Deploy

```bash
# 1. Install wrangler (one-time)
npm install -g wrangler

# 2. Authenticate with Cloudflare
wrangler login

# 3. Set the ElevenLabs API key as a Worker secret
wrangler secret put ELEVENLABS_API_KEY
# paste: cb211e...e050

# 4. Deploy
wrangler deploy

# 5. Test
curl https://langnexus-elevenlabs-proxy.<your-subdomain>.workers.dev/health
curl -X POST https://langnexus-elevenlabs-proxy.<your-subdomain>.workers.dev/synthesize \
  -H "Content-Type: application/json" \
  -d '{"text":"test","voice_id":"ZcX76PwFSkrkyI78RBTK"}' \
  -o /tmp/test.mp3
file /tmp/test.mp3
```

## Use from the bot

Set `ELEVENLABS_PROXY_URL` in the bot's `.env`:
```
ELEVENLABS_PROXY_URL=https://langnexus-elevenlabs-proxy.<your-subdomain>.workers.dev
```

The bot will route all TTS requests through this worker.
No Vercel, no extra infrastructure.
