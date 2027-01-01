// HEIMVAR Bankabruf über Enable Banking (PSD2): Konto verbinden, Umsätze abholen, Rechnungen automatisch als bezahlt erkennen.
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGINS = ["https://heimvar.de", "https://www.heimvar.de", "https://heimvar.netlify.app", "http://localhost:8765"];
const cors = (o: string | null) => ({ "Access-Control-Allow-Origin": o && ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" });
const EB = "https://api.enablebanking.com";
const REDIRECT = "https://heimvar.de/bank.html";

const b64url = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function derLen(n: number) { if (n < 128) return [n]; const b: number[] = []; while (n > 0) { b.unshift(n & 255); n >>= 8; } return [0x80 | b.length, ...b]; }
function pkcs1to8(pk1: Uint8Array) { const algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]; const oct = [0x04, ...derLen(pk1.length), ...pk1]; const body = [0x02, 0x01, 0x00, ...algo, ...oct]; return new Uint8Array([0x30, ...derLen(body.length), ...body]); }
let keyCache: CryptoKey | null = null;
async function ebJwt() {
  const appId = Deno.env.get("EB_APP_ID") ?? "", pem = (Deno.env.get("EB_PRIVATE_KEY") ?? "").replace(/\\n/g, "\n");
  if (!appId || !pem) throw new Error("not_configured");
  if (!keyCache) { const raw = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0)); keyCache = await crypto.subtle.importKey("pkcs8", /BEGIN RSA PRIVATE KEY/.test(pem) ? pkcs1to8(raw) : raw, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]); }
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o))); const now = Math.floor(Date.now() / 1000);
  const h = enc({ typ: "JWT", alg: "RS256", kid: appId }), p = enc({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: now + 3600 });
  return h + "." + p + "." + b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keyCache, new TextEncoder().encode(h + "." + p))));
}
async function eb(path: string, init: RequestInit = {}) {
  const r = await fetch(EB + path, { ...init, headers: { Authorization: "Bearer " + (await ebJwt()), "Content-Type": "application/json", ...(init.headers || {}) } });
  const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* leer */ }
  if (!r.ok) throw new Error(`Bank ${r.status}: ${(j && (j.message || j.detail || j.error)) || t.slice(0, 200)}`);
  return j;
}
async function pushAn(admin: any, hh: string, title: string, body: string) {
  const { data: mem } = await admin.from("fam_mitglied").select("user_id").eq("haushalt_id", hh);
  const ids = (mem || []).map((m: any) => m.user_id); if (!ids.length) return;
  const { data: tk } = await admin.from("push_tokens").select("token").in("user_id", ids); if (!tk?.length) return;
  await fetch("https://exp.host/--/api/v2/push/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(tk.map((t: any) => ({ to: t.token, title, body, sound: "default" }))) }).catch(() => {});
}
const norm = (x: string) => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// offene Rechnungen mit passenden Abbuchungen abhaken
async function abgleichen(admin: any, hh: string) {
  const { data: offen } = await admin.from("fam_beleg").select("id,aussteller,betrag,iban,rechnungsnr,datum,status,bezahlt_am").eq("haushalt_id", hh).is("bezahlt_am", null).not("betrag", "is", null);
  if (!offen?.length) return [];
  const { data: tx } = await admin.from("fam_bank_tx").select("*").eq("haushalt_id", hh).is("beleg_id", null).lt("betrag", 0).gte("datum", new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10));
  const fertig: any[] = []; const benutzt = new Set<string>();
  for (const b of offen) {
    const kand = (tx || []).filter((t: any) => !benutzt.has(t.id) && Math.abs(Math.abs(+t.betrag) - +b.betrag) < 0.011 && (!b.datum || t.datum >= b.datum.slice(0, 10) || (new Date(b.datum).getTime() - new Date(t.datum).getTime()) < 4 * 864e5));
    const ib = String(b.iban || "").replace(/\s/g, "").toUpperCase(), rn = norm(b.rechnungsnr || ""), an = norm(b.aussteller || "").split(" ").filter((w) => w.length > 2);
    const treffer = kand.find((t: any) => (ib && String(t.iban || "").toUpperCase() === ib) || (rn.length > 3 && norm(t.zweck).includes(rn)) || (an.length && an.some((w) => norm(t.name + " " + t.zweck).includes(w))));
    if (!treffer) continue;
    benutzt.add(treffer.id);
    await admin.from("fam_beleg").update({ status: "bezahlt", bezahlt_am: treffer.datum, updated_at: new Date().toISOString() }).eq("id", b.id);
    await admin.from("fam_bank_tx").update({ beleg_id: b.id }).eq("id", treffer.id);
    fertig.push(b);
  }
  return fertig;
}
async function syncLink(admin: any, link: any) {
  const accs = (Array.isArray(link.accounts) ? link.accounts : []).filter((a: any) => a.aktiv !== false);
  const from0 = new Date(Date.now() - 90 * 864e5);
  const dateFrom = (link.last_sync ? new Date(Math.max(new Date(link.last_sync).getTime() - 7 * 864e5, from0.getTime())) : from0).toISOString().slice(0, 10);
  let neu = 0;
  for (const a of accs) {
    let ck = "", seiten = 0;
    do {
      const q = new URLSearchParams({ date_from: dateFrom }); if (ck) q.set("continuation_key", ck);
      const r = await eb(`/accounts/${encodeURIComponent(a.uid)}/transactions?${q}`);
      const rows = (r.transactions || []).filter((t: any) => !t.status || t.status === "BOOK").map((t: any) => {
        const cr = t.credit_debit_indicator === "CRDT"; const amt = Math.round(Number(t.transaction_amount?.amount || 0) * 100) / 100 * (cr ? 1 : -1);
        const gegen = cr ? t.debtor : t.creditor, gk = cr ? t.debtor_account : t.creditor_account;
        const datum = String(t.booking_date || t.value_date || t.transaction_date || "").slice(0, 10);
        const zweck = (Array.isArray(t.remittance_information) ? t.remittance_information.join(" ") : String(t.remittance_information || "")).trim();
        const key = String(t.entry_reference || t.transaction_id || `${datum}|${amt}|${gegen?.name || ""}|${zweck.slice(0, 40)}`);
        return { haushalt_id: link.haushalt_id, link_id: link.id, tx_key: a.uid + ":" + key, konto_iban: a.iban || "", datum, betrag: amt, name: String(gegen?.name || "").slice(0, 200), zweck: zweck.slice(0, 500), iban: String(gk?.iban || "").replace(/\s/g, "") };
      }).filter((x: any) => x.datum && x.betrag);
      if (rows.length) { const { data } = await admin.from("fam_bank_tx").upsert(rows, { onConflict: "haushalt_id,tx_key", ignoreDuplicates: true }).select("id"); neu += (data || []).length; }
      ck = r.continuation_key || ""; seiten++;
    } while (ck && seiten < 20);
  }
  await admin.from("fam_bank_link").update({ last_sync: new Date().toISOString(), last_error: null }).eq("id", link.id);
  const bez = await abgleichen(admin, link.haushalt_id);
  return { neu, bezahlt: bez };
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin");
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(o), "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(o) });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let body: any = {}; try { body = await req.json(); } catch { /* leer */ }
  try {
    if (body.action === "cron") {
      const { data: cs } = await admin.from("app_cfg").select("v").eq("k", "cron_secret").maybeSingle();
      if (!cs?.v || req.headers.get("x-cron") !== cs.v) return json({ error: "forbidden" }, 403);
      const { data: links } = await admin.from("fam_bank_link").select("*");
      const pro: Record<string, any[]> = {};
      for (const l of links || []) {
        if (l.valid_until && new Date(l.valid_until) < new Date()) continue;
        try { const r = await syncLink(admin, l); (pro[l.haushalt_id] ||= []).push(...r.bezahlt); }
        catch (e) { await admin.from("fam_bank_link").update({ last_error: String((e as Error).message).slice(0, 300) }).eq("id", l.id); }
      }
      for (const [hh, b] of Object.entries(pro)) if (b.length) await pushAn(admin, hh, b.length === 1 ? "Rechnung bezahlt" : `${b.length} Rechnungen bezahlt`, b.length === 1 ? `${b[0].aussteller || "Rechnung"} ist abgebucht und abgehakt. Jetzt ablegen.` : "Die Bank hat sie abgebucht. Jetzt ablegen.");
      for (const l of links || []) if (l.valid_until) { const t = (new Date(l.valid_until).getTime() - Date.now()) / 864e5; if (t > 6 && t <= 7) await pushAn(admin, l.haushalt_id, "Bankverbindung läuft ab", `${l.aspsp || "Bank"}: in 7 Tagen in HEIMVAR neu bestätigen.`); }
      return json({ ok: true });
    }
    if (body.action === "session") {
      const state = String(body.state || ""), code = String(body.code || "");
      if (!/^[a-f0-9]{40,80}$/.test(state) || !code) return json({ error: "bad" }, 400);
      const { data: pend } = await admin.from("fam_bank_pending").select("*").eq("state", state).maybeSingle();
      if (!pend || Date.now() - new Date(pend.created_at).getTime() > 3600e3) return json({ error: "expired" }, 400);
      await admin.from("fam_bank_pending").delete().eq("state", state);
      const s = await eb("/sessions", { method: "POST", body: JSON.stringify({ code }) });
      const accounts = (s.accounts || []).map((a: any) => ({ uid: a.uid, iban: a.account_id?.iban || "", name: a.name || a.product || "", produkt: a.product || "", waehrung: a.currency || "", aktiv: true }));
      const mehr = accounts.length > 1;
      if (mehr) accounts.forEach((a: any) => { a.aktiv = false; a.waehlen = true; });
      const { data: link } = await admin.from("fam_bank_link").insert({ haushalt_id: pend.haushalt_id, session_id: s.session_id, aspsp: pend.aspsp || s.aspsp?.name || "", accounts, valid_until: s.access?.valid_until || null }).select("*").single();
      if (mehr) return json({ ok: true, konten: accounts.length, auswahl: true, neu: 0, bezahlt: 0 });
      let r = { neu: 0, bezahlt: [] as any[] };
      try { r = await syncLink(admin, link); } catch (e) { await admin.from("fam_bank_link").update({ last_error: String((e as Error).message).slice(0, 300) }).eq("id", link.id); }
      return json({ ok: true, konten: accounts.length, neu: r.neu, bezahlt: r.bezahlt.length });
    }
    const { data: u } = await admin.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
    if (!u?.user) return json({ error: "auth" }, 401);
    const { data: mem } = await admin.from("fam_mitglied").select("haushalt_id").eq("user_id", u.user.id).limit(1);
    const hh = mem?.[0]?.haushalt_id; if (!hh) return json({ error: "kein_haushalt" }, 403);
    if (body.action === "banks") {
      const r = await eb(`/aspsps?country=DE&psu_type=personal`);
      return json({ ok: true, banks: (r.aspsps || []).map((b: any) => ({ name: b.name, max: b.maximum_consent_validity || 0 })) });
    }
    if (body.action === "connect") {
      const name = String(body.bank || "").slice(0, 120); if (!name) return json({ error: "bank" }, 400);
      const tage = Math.min(Math.max(Number(body.max || 0) / 86400 || 180, 1), 180);
      const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
      await admin.from("fam_bank_pending").insert({ state, haushalt_id: hh, aspsp: name });
      const r = await eb("/auth", { method: "POST", body: JSON.stringify({ access: { valid_until: new Date(Date.now() + tage * 864e5 - 60000).toISOString() }, aspsp: { name, country: "DE" }, state, redirect_url: REDIRECT, psu_type: "personal", language: "de" }) });
      return json({ ok: true, url: r.url });
    }
    if (body.action === "sync") {
      const { data: links } = await admin.from("fam_bank_link").select("*").eq("haushalt_id", hh);
      let neu = 0, bezahlt = 0;
      for (const l of links || []) { try { const r = await syncLink(admin, l); neu += r.neu; bezahlt += r.bezahlt.length; } catch (e) { await admin.from("fam_bank_link").update({ last_error: String((e as Error).message).slice(0, 300) }).eq("id", l.id); } }
      return json({ ok: true, neu, bezahlt });
    }
    // Kontoauszug, CSV oder PayPal hochgeladen: Buchungen speichern (doppelte werden übersprungen) und Rechnungen abgleichen
    if (body.action === "import") {
      const quelle = ["pdf", "csv", "paypal", "kreditkarte"].includes(body.quelle) ? body.quelle : "pdf";
      const iban = String(body.iban || "").replace(/\s/g, "").toUpperCase().slice(0, 34);
      const liste = (Array.isArray(body.buchungen) ? body.buchungen : []).slice(0, 2000);
      const rows: any[] = []; const keys = new Set<string>();
      for (const b of liste) {
        const datum = /^\d{4}-\d{2}-\d{2}$/.test(String(b?.datum)) ? String(b.datum) : null;
        const betrag = Math.round(Number(b?.betrag) * 100) / 100;
        if (!datum || !isFinite(betrag) || !betrag) continue;
        const name = String(b?.name || "").replace(/\s+/g, " ").trim().slice(0, 200), zweck = String(b?.zweck || "").replace(/\s+/g, " ").trim().slice(0, 300);
        let key = `imp:${quelle}:${iban}:${datum}:${betrag.toFixed(2)}:${norm(name).slice(0, 40)}:${norm(zweck).slice(0, 40)}`;
        while (keys.has(key)) key += "+"; keys.add(key);
        rows.push({ haushalt_id: hh, link_id: null, tx_key: key, konto_iban: iban, datum, betrag, name, zweck, iban: String(b?.iban || "").replace(/\s/g, "").toUpperCase().slice(0, 34), kategorie: b?.kategorie ? String(b.kategorie).slice(0, 40) : null, quelle });
      }
      let neu = 0;
      for (let i = 0; i < rows.length; i += 500) {
        const { data, error } = await admin.from("fam_bank_tx").upsert(rows.slice(i, i + 500), { onConflict: "haushalt_id,tx_key", ignoreDuplicates: true }).select("id");
        if (error) throw new Error(error.message);
        neu += (data || []).length;
      }
      const bez = await abgleichen(admin, hh);
      return json({ ok: true, neu, doppelt: rows.length - neu, bezahlt: bez.length });
    }
    // Kontenauswahl: welche Konten einer Bankverbindung abgerufen werden
    if (body.action === "konten") {
      const { data: l } = await admin.from("fam_bank_link").select("*").eq("id", String(body.id || "")).eq("haushalt_id", hh).maybeSingle();
      if (!l) return json({ error: "nf" }, 404);
      const an = new Set((Array.isArray(body.aktiv) ? body.aktiv : []).map(String));
      const accounts = (Array.isArray(l.accounts) ? l.accounts : []).map((a: any) => { const x = { ...a, aktiv: an.has(String(a.uid)) }; delete x.waehlen; return x; });
      if (!accounts.some((a: any) => a.aktiv)) return json({ error: "keins" }, 400);
      await admin.from("fam_bank_link").update({ accounts }).eq("id", l.id);
      let entfernt = 0;
      if (body.entfernen) {
        for (const a of accounts.filter((a: any) => !a.aktiv)) {
          const { data } = await admin.from("fam_bank_tx").delete().eq("haushalt_id", hh).eq("link_id", l.id).like("tx_key", `${String(a.uid).replace(/[%_]/g, "")}:%`).select("id");
          entfernt += (data || []).length;
        }
      }
      let r = { neu: 0, bezahlt: [] as any[] };
      try { r = await syncLink(admin, { ...l, accounts, last_sync: accounts.some((a: any, i: number) => a.aktiv && !(l.accounts[i] || {}).aktiv) ? null : l.last_sync }); } catch (e) { await admin.from("fam_bank_link").update({ last_error: String((e as Error).message).slice(0, 300) }).eq("id", l.id); }
      return json({ ok: true, entfernt, neu: r.neu, bezahlt: r.bezahlt.length });
    }
    if (body.action === "unlink") {
      const { data: l } = await admin.from("fam_bank_link").select("*").eq("id", String(body.id || "")).eq("haushalt_id", hh).maybeSingle();
      if (!l) return json({ error: "nf" }, 404);
      try { await eb(`/sessions/${encodeURIComponent(l.session_id)}`, { method: "DELETE" }); } catch { /* abgelaufen */ }
      await admin.from("fam_bank_link").delete().eq("id", l.id);
      return json({ ok: true });
    }
    return json({ error: "action" }, 400);
  } catch (e) {
    const m = String((e as Error).message ?? e);
    return json({ error: m === "not_configured" ? "not_configured" : "bank", message: m.slice(0, 300) }, m === "not_configured" ? 503 : 502);
  }
});
