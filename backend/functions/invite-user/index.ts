import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json();
    const email = String(body.email || "").trim().toLowerCase();
    const full_name = String(body.full_name || "").trim();
    const role = String(body.role || "team");
    const client_id = body.client_id || null;
    const permissions = body.permissions || {};
    const redirectTo = String(body.redirectTo || "");
    if (!email) throw new Error("email required");

    const url = Deno.env.get("SUPABASE_URL")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, service, { auth: { persistSession: false }, db: { schema: "latm" } });
    const authAdmin = createClient(url, service, { auth: { persistSession: false } });

    // Caller must be owner/team with clients or team access (best-effort via JWT)
    const authHeader = req.headers.get("Authorization") || "";
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
      db: { schema: "latm" },
    });
    const { data: userData } = await userClient.auth.getUser();
    if (!userData?.user) throw new Error("Not signed in");
    const { data: me } = await admin.from("profiles").select("*").eq("id", userData.user.id).maybeSingle();
    if (!me || !me.active || (me.role !== "owner" && me.role !== "team")) throw new Error("Forbidden");

    const { data: listed } = await authAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    let user = listed?.users?.find((u) => (u.email || "").toLowerCase() === email);
    if (!user) {
      const created = await authAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { full_name, role },
      });
      if (created.error) throw created.error;
      user = created.data.user!;
    }

    const { error: upsertErr } = await admin.from("profiles").upsert({
      id: user.id,
      email,
      full_name: full_name || email,
      role,
      client_id,
      active: true,
      permissions,
    });
    if (upsertErr) throw upsertErr;

    const { error: linkErr } = await authAdmin.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: { redirectTo: redirectTo || undefined },
    });
    // Prefer OTP email the UI already uses; also trigger magic link mail:
    await authAdmin.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: redirectTo || undefined },
    });
    if (linkErr) console.log("generateLink", linkErr);

    return new Response(JSON.stringify({ ok: true, id: user.id }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
