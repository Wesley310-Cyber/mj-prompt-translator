// Netlify EDGE function: hands the app the menu terms from the Notion
// "Visual Terms" database. Only Term, Type and Prompt phrase leave the server.
const DATA_SOURCE = "433be226-f949-81cb-ab73-000b06df7d3f";

export default async () => {
  const env = (name) =>
    (typeof Netlify !== "undefined" && Netlify.env)
      ? Netlify.env.get(name)
      : Deno.env.get(name);
  const key = env("NOTION_KEY") || env("NOTION_TOKEN");
  if (!key) return json({ error: "NOTION_KEY is not set for this deploy." });

  try {
    const terms = [];
    let cursor;
    for (let page = 0; page < 10; page++) {
      const res = await fetch(`https://api.notion.com/v1/data_sources/${DATA_SOURCE}/query`, {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + key,
          "Notion-Version": "2025-09-03",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ page_size: 100, start_cursor: cursor })
      });
      const data = await res.json();
      if (!res.ok) return json({ error: "Notion said: " + (data.message || res.status) });
      for (const row of data.results) {
        const p = row.properties || {};
        const term = text(p["Term"]?.title);
        const phrase = text(p["Prompt phrase"]?.rich_text);
        const type = p["Type"]?.select?.name || "";
        if (term && phrase && type) terms.push({ term, type, phrase });
      }
      if (!data.has_more) break;
      cursor = data.next_cursor;
    }
    return json({ terms });
  } catch (err) {
    return json({ error: "Couldn't reach Notion: " + err.message });
  }
};

const text = (parts) => (parts || []).map((t) => t.plain_text).join("").trim();

function json(obj) {
  return new Response(JSON.stringify(obj), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

export const config = { path: "/api/terms" };
