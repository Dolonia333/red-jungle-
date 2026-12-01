import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function id(prefix: string) {
  return prefix + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const name = String(body.name || "").trim();
    const company = String(body.company || "").trim();
    const message = String(body.message || "").trim();
    const redirectTo = String(body.redirectTo || "");
    if (!email || !name) throw new Error("name and email required");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("invalid email");

    const url = Deno.env.get("SUPABASE_URL")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, service, { auth: { persistSession: false }, db: { schema: "latm" } });
    const authAdmin = createClient(url, service, { auth: { persistSession: false } });

    const clientId = id("c_");
    const { error: cErr } = await admin.from("clients").insert({
      id: clientId,
      name: company || name,
      contact_name: name,
      email,
    });
    if (cErr) throw cErr;

    await admin.from("account_requests").insert({
      id: id("ar_"),
      name,
      email,
      company,
      message,
      status: "approved",
      client_id: clientId,
    });

    if (message) {
      await admin.from("inquiries").insert({
        id: id("q_"),
        name,
        email,
        company,
        services: "Not sure yet",
        message,
        status: "new",
        sent_from: "/portal/login.html#create-account",
      });
    }

    const { data: listed } = await authAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    let user = listed?.users?.find((u) => (u.email || "").toLowerCase() === email);
    if (!user) {
      const created = await authAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { full_name: name, role: "client" },
      });
      if (created.error) throw created.error;
      user = created.data.user!;
    }

    const { error: pErr } = await admin.from("profiles").upsert({
      id: user.id,
      email,
      full_name: name,
      role: "client",
      client_id: clientId,
      active: true,
      permissions: { projects: "view", deliveries: "edit", invoices: "view", messages: "edit", content: "edit" },
    });
    if (pErr) throw pErr;

    await authAdmin.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: redirectTo || undefined },
    });

    return new Response(JSON.stringify({ ok: true, client_id: clientId }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
