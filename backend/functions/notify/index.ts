import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, stripe-signature",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, service, { auth: { persistSession: false }, db: { schema: "latm" } });

  try {
    // Stripe webhook (raw body)
    const sig = req.headers.get("stripe-signature");
    if (sig && Deno.env.get("STRIPE_WEBHOOK_SECRET")) {
      const raw = await req.text();
      const event = JSON.parse(raw);
      if (event.type === "checkout.session.completed") {
        const session = event.data.object;
        const invoiceId = session?.metadata?.invoice_id;
        if (invoiceId) {
          await admin.from("invoices").update({
            status: "paid",
            paid_on: new Date().toISOString().slice(0, 10),
            paid_via: "Stripe",
            stripe_session_id: session.id,
          }).eq("id", invoiceId);
        }
      }
      return new Response(JSON.stringify({ received: true }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    if (body.action === "flush_email") {
      // Mark pending notifications emailed (SMTP wiring is environment-specific)
      const { data } = await admin.from("notifications").select("*").eq("emailed", false).eq("read", false).limit(50);
      for (const n of data || []) {
        await admin.from("notifications").update({ emailed: true }).eq("id", n.id);
      }
      return new Response(JSON.stringify({ ok: true, count: (data || []).length }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
