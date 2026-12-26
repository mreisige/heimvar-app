// HEIMVAR: Konto loeschen. Entfernt die Mitgliedschaft; ist man der letzte im Haushalt, wird der Haushalt mit allen Belegen und Dateien geloescht.
// Die Anmeldung selbst wird nur geloescht, wenn sie nicht auch fuer DOMVAR genutzt wird.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINS = ["https://heimvar.de", "https://www.heimvar.de", "https://heimvar.netlify.app", "http://localhost:8765"];
const cors = (o: string | null) => ({ "Access-Control-Allow-Origin": o && ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" });
const json = (b: unknown, s: number, o: string | null) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(o), "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const o = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(o) });
  if (req.method !== "POST") return json({ error: "method" }, 405, o);
  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!service) return json({ error: "not_configured" }, 503, o);
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(jwt);
  if (!u?.user) return json({ error: "auth" }, 401, o);
  let body: any; try { body = await req.json(); } catch { body = {}; }
  if (body.action !== "loeschen" || body.bestaetigt !== "LÖSCHEN") return json({ error: "bestaetigung" }, 400, o);
  const uid = u.user.id;
  try {
    const { data: mit } = await admin.from("fam_mitglied").select("haushalt_id").eq("user_id", uid);
    let haushaltWeg = 0;
    for (const m of mit ?? []) {
      const hh = m.haushalt_id;
      await admin.from("fam_mitglied").delete().eq("haushalt_id", hh).eq("user_id", uid);
      const { count } = await admin.from("fam_mitglied").select("user_id", { count: "exact", head: true }).eq("haushalt_id", hh);
      if (!count) {
        // letzter im Haushalt: alles loeschen
        for (let i = 0; i < 50; i++) {
          const { data: files } = await admin.storage.from("fam-belege").list(hh, { limit: 1000 });
          if (!files?.length) break;
          await admin.storage.from("fam-belege").remove(files.map((f) => `${hh}/${f.name}`));
        }
        await admin.from("fam_beleg").delete().eq("haushalt_id", hh);
        await admin.from("fam_eintrag").delete().eq("haushalt_id", hh);
        await admin.from("fam_einladung").delete().eq("haushalt_id", hh);
        await admin.from("fam_haushalt").delete().eq("id", hh);
        haushaltWeg++;
      }
    }
    if (u.user.email) await admin.from("fam_einladung").delete().ilike("email", u.user.email);
    const { count: domvar } = await admin.from("account_members").select("user_id", { count: "exact", head: true }).eq("user_id", uid);
    let loginWeg = false;
    if (!domvar) {
      await admin.from("push_tokens").delete().eq("user_id", uid);
      const { error } = await admin.auth.admin.deleteUser(uid);
      if (error) throw error;
      loginWeg = true;
    }
    return json({ ok: true, haushaltGeloescht: haushaltWeg > 0, loginGeloescht: loginWeg, domvarBleibt: !!domvar }, 200, o);
  } catch (e) {
    return json({ error: "fehler", message: String((e as Error).message ?? e).slice(0, 200) }, 500, o);
  }
});
