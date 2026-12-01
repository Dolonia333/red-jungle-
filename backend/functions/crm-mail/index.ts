const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));
  return new Response(
    JSON.stringify({
      ok: false,
      connected: false,
      action: body.action || null,
      error: "Gmail is not connected yet. Connect a Google account in Settings when ready.",
    }),
    { headers: { ...cors, "Content-Type": "application/json" } },
  );
});
