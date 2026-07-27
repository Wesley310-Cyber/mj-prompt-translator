// Netlify EDGE function. Replaces the serverless function, which capped out at
// 10 seconds. Edge functions only count CPU time against their limit, not time
// spent waiting on a network call — so opening the response stream right away
// lets this sit and wait on Claude for as long as it takes.
//
// Runtime is Deno, not Node. Standard web APIs only.

export default async (request) => {
  if (request.method !== "POST") {
    return new Response("Use POST.", { status: 405 });
  }

  const env = (name) =>
    (typeof Netlify !== "undefined" && Netlify.env)
      ? Netlify.env.get(name)
      : Deno.env.get(name);

  // Shared-secret gate. Set SITE_PASSWORD in Netlify to switch it on.
  const gate = env("SITE_PASSWORD");
  if (gate && request.headers.get("x-site-password") !== gate) {
    return new Response("Not authorised.", { status: 401 });
  }

  const key = env("ANTHROPIC_API_KEY");
  if (!key) {
    return json({ error: "ANTHROPIC_API_KEY is not set on this site." }, 500);
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "The request body wasn't valid JSON." }, 400);
  }

  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      // Newline heartbeats keep the connection from being reaped while we wait.
      // The client trims whitespace before parsing, so these are harmless.
      const beat = setInterval(() => {
        try { controller.enqueue(enc.encode("\n")); } catch { /* closed */ }
      }, 5000);

      try {
        const upstream = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json"
          },
          body: JSON.stringify(payload)
        });

        const text = await upstream.text();
        controller.enqueue(enc.encode(text));
      } catch (err) {
        controller.enqueue(
          enc.encode(JSON.stringify({ error: "Upstream call failed: " + err.message }))
        );
      } finally {
        clearInterval(beat);
        try { controller.close(); } catch { /* already closed */ }
      }
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
};

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

// Serves this function at https://your-site.netlify.app/api/analyze
export const config = { path: "/api/analyze" };
