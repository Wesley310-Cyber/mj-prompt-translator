// Netlify serverless function.
// Its only job: hold the API key so the browser never sees it.
// Lives at https://your-site.netlify.app/.netlify/functions/analyze

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Use POST.", { status: 405 });
  }

  // Shared-secret gate. Set SITE_PASSWORD in Netlify to switch it on.
  // Leave it unset while testing and this check is skipped.
  const gate = process.env.SITE_PASSWORD;
  if (gate && req.headers.get("x-site-password") !== gate) {
    return new Response("Not authorised.", { status: 401 });
  }

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    return new Response(
      JSON.stringify({ error: "ANTHROPIC_API_KEY is not set on this site." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const body = await req.json();

    const upstream = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: { "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: "Upstream call failed: " + err.message }),
      { status: 502, headers: { "Content-Type": "application/json" } }
    );
  }
};
