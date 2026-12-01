import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import Stripe from "https://esm.sh/stripe@14.25.0?target=deno";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json();
    const url = Deno.env.get("SUPABASE_URL")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, service, { auth: { persistSession: false }, db: { schema: "latm" } });

    let invoice: any = null;
    if (body.invoice_id) {
      const { data, error } = await admin.from("invoices").select("*").eq("id", body.invoice_id).maybeSingle();
      if (error) throw error;
      invoice = data;
    } else if (body.proposal_token) {
      const { data: pr, error } = await admin.from("proposals").select("*").eq("token", body.proposal_token).maybeSingle();
      if (error) throw error;
      if (!pr?.deposit_invoice_id) throw new Error("No deposit invoice on this proposal");
      const { data, error: iErr } = await admin.from("invoices").select("*").eq("id", pr.deposit_invoice_id).maybeSingle();
      if (iErr) throw iErr;
      invoice = data;
    }
    if (!invoice) throw new Error("Invoice not found");
    if (invoice.pay_url) {
      return new Response(JSON.stringify({ url: invoice.pay_url }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const { data: biz } = await admin.from("biz_settings").select("*").eq("id", 1).maybeSingle();
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY") || "";
    if (!stripeKey || !biz?.online_pay) {
      if (biz?.default_pay_url) {
        return new Response(JSON.stringify({ url: biz.default_pay_url }), {
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }
      throw new Error("Online pay is not configured yet. Ask the studio for a payment link.");
    }

    const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
    const returnTo = String(body.return_to || "https://lookatthismedia.com/portal/client.html");
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      success_url: returnTo + (returnTo.includes("?") ? "&" : "?") + "paid=1",
      cancel_url: returnTo,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: Math.round(Number(invoice.amount) * 100),
            product_data: { name: `LATM ${invoice.kind || "invoice"} ${invoice.number}` },
          },
        },
      ],
      metadata: { invoice_id: invoice.id, number: invoice.number },
    });

    await admin.from("invoices").update({ stripe_session_id: session.id }).eq("id", invoice.id);

    return new Response(JSON.stringify({ url: session.url }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
