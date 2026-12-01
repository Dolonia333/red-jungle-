import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json();
    const action = String(body.action || "status");
    const url = Deno.env.get("SUPABASE_URL")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, service, { auth: { persistSession: false }, db: { schema: "latm" } });

    if (action === "status") {
      return new Response(JSON.stringify({ connected: !!Deno.env.get("GOOGLE_CALENDAR_REFRESH_TOKEN"), email: Deno.env.get("GOOGLE_CALENDAR_EMAIL") || null }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    if (action === "create" || action === "upsert") {
      const title = String(body.title || "LATM meeting");
      const date = String(body.date || "");
      const time = String(body.time || "10:00");
      const notes = String(body.notes || "");
      const id = String(body.id || ("e_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12)));
      const meeting_url = String(body.meetingUrl || body.meeting_url || Deno.env.get("DEFAULT_MEETING_URL") || "");
      const { error } = await admin.from("studio_events").upsert({
        id,
        kind: "meeting",
        title,
        date: date || null,
        time,
        notes,
        meeting_url,
        done: false,
        created_at: new Date().toISOString(),
      });
      if (error) throw error;

      // Also mirror into CRM meetings list when provided
      if (body.crm) {
        await admin.from("crm_records").upsert({
          id: "mtg_" + id,
          key: "meetings",
          pos: Date.now(),
          data: {
            id: Date.now(),
            title,
            type: body.type || "check-in",
            date,
            time,
            duration: body.duration || 30,
            contact: body.contact || "",
            attendees: body.attendees || [],
            status: "confirmed",
            notes,
            meetingUrl: meeting_url,
          },
        });
      }

      return new Response(JSON.stringify({ ok: true, id, meetingUrl: meeting_url }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    if (action === "booking_link") {
      const { data: biz } = await admin.from("biz_settings").select("booking_url").eq("id", 1).maybeSingle();
      return new Response(JSON.stringify({ url: biz?.booking_url || "" }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    throw new Error("Unknown action");
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
