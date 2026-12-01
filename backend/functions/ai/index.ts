const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));
  const key = Deno.env.get("ANTHROPIC_API_KEY") || Deno.env.get("OPENAI_API_KEY") || "";
  if (!key) {
    return new Response(JSON.stringify({ error: "AI key not configured", reply: "AI is not enabled yet. The owner can add a key in Settings." }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
  // Minimal passthrough placeholder — full prompt stack stays in the portal AI modules.
  return new Response(JSON.stringify({ reply: "AI backend is configured. Ask again from the Command Center.", echo: body }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
});
