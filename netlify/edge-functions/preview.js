// Netlify EDGE function: restyles the uploaded photo with Gemini so a swap can be
// seen before a MidJourney prompt is written. Same streaming pattern as analyze.js.
const MODEL = "gemini-nano-banana-2.1";
const RATIOS = ["16:9", "9:16", "4:5", "1:1", "3:2", "2:3"];

export default async (request) => {
  if (request.method !== "POST") return new Response("Use POST.", { status: 405 });

  const env = (name) =>
    (typeof Netlify !== "undefined" && Netlify.env)
      ? Netlify.env.get(name)
      : Deno.env.get(name);

  const gate = env("SITE_PASSWORD");
  if (gate && request.headers.get("x-site-password") !== gate) {
    return new Response("Not authorised.", { status: 401 });
  }

  const key = env("GEMINI_API_KEY");
  if (!key) return json({ error: "GEMINI_API_KEY is not set for this deploy." }, 200);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 200); }
  const { image, instruction, ratio } = body || {};
  if (typeof image !== "string" || typeof instruction !== "string" ||
      image.length > 6_000_000 || instruction.length > 3000) {
    return json({ error: "The preview request was missing something or too large." }, 200);
  }

  const response_format = { type: "image", image_size: "1K" };
  if (RATIOS.includes(ratio)) response_format.aspect_ratio = ratio;

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const beat = setInterval(() => {
        try { controller.enqueue(enc.encode("\n")); } catch { /* closed */ }
      }, 5000);
      let out;
      try {
        const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
          method: "POST",
          headers: { "x-goog-api-key": key, "content-type": "application/json" },
          body: JSON.stringify({
            model: MODEL,
            input: [
              { type: "text", text: instruction },
              { type: "image", mime_type: "image/jpeg", data: image }
            ],
            response_format
          })
        });
        const data = await res.json();
        const found = findImage(data.steps || data.outputs || data.output_image);
        if (!res.ok || data.error) {
          out = { error: "Google said: " + ((data.error && data.error.message) || res.status) };
        } else if (!found) {
          out = { error: "Google returned no picture for that request. Try a different swap." };
        } else {
          out = { image: found.data, mime: found.mime_type || "image/jpeg" };
        }
      } catch (err) {
        out = { error: "Preview call failed: " + err.message };
      }
      clearInterval(beat);
      try { controller.enqueue(enc.encode(JSON.stringify(out))); controller.close(); } catch { /* closed */ }
    }
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
};

// The last image block anywhere in the response.
function findImage(node) {
  let hit = null;
  (function walk(n) {
    if (!n || typeof n !== "object") return;
    if (n.type === "image" && typeof n.data === "string") hit = n;
    Object.values(n).forEach(walk);
  })(node);
  return hit;
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}

export const config = { path: "/api/preview" };
