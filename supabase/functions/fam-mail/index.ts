// HEIMVAR: Belege per E-Mail. Holt neue Mails aus dem Postfach belege@heimvar.de (IMAP), legt PDF- und Bild-Anhänge
// als Beleg im Haushalt des Absenders ab und lässt sie von fam-ai auslesen. Absender muss ein HEIMVAR-Mitglied sein.
import { createClient } from "jsr:@supabase/supabase-js@2";

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const dec = new TextDecoder("latin1"), enc = new TextEncoder();

class Imap {
  conn!: Deno.TlsConn; buf = new Uint8Array(0); n = 0;
  async open(host: string, port: number) { this.conn = await Deno.connectTls({ hostname: host, port }); await this.line(); }
  async fill() { const b = new Uint8Array(65536); const k = await this.conn.read(b); if (k === null) throw new Error("imap_closed"); const x = new Uint8Array(this.buf.length + k); x.set(this.buf); x.set(b.subarray(0, k), this.buf.length); this.buf = x; }
  async line(): Promise<string> { for (;;) { const i = this.buf.indexOf(10); if (i >= 0) { const l = dec.decode(this.buf.subarray(0, i + 1)); this.buf = this.buf.subarray(i + 1); return l; } await this.fill(); } }
  async bytes(len: number) { while (this.buf.length < len) await this.fill(); const out = this.buf.subarray(0, len); this.buf = this.buf.subarray(len); return dec.decode(out); }
  async cmd(c: string) {
    const tag = "A" + (++this.n); await this.conn.write(enc.encode(`${tag} ${c}\r\n`));
    const lines: string[] = []; const lits: string[] = [];
    for (;;) {
      const l = await this.line(); const m = l.match(/\{(\d+)\}\r\n$/);
      if (m) { lits.push(await this.bytes(+m[1])); lines.push(l); continue; }
      if (l.startsWith(tag + " ")) { if (!/^\S+ OK/.test(l)) throw new Error("imap: " + l.trim().slice(0, 120)); return { lines, lits }; }
      lines.push(l);
    }
  }
  close() { try { this.conn.close(); } catch { /* egal */ } }
}
const q = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';

type Teil = { typ: string; name: string; daten: Uint8Array };
function headerUndBody(raw: string) { const i = raw.search(/\r?\n\r?\n/); return i < 0 ? { h: raw, b: "" } : { h: raw.slice(0, i), b: raw.slice(i).replace(/^\r?\n\r?\n/, "") }; }
function hdr(h: string, name: string) { const m = h.replace(/\r?\n[ \t]+/g, " ").match(new RegExp("^" + name + ":\\s*(.*)$", "im")); return m ? m[1].trim() : ""; }
function param(v: string, p: string) { const m = v.match(new RegExp(p + "\\*?=\\s*(?:\"([^\"]*)\"|([^;\\s]+))", "i")); return m ? (m[1] ?? m[2]) : ""; }
function b64(s: string) { const t = atob(s.replace(/[^A-Za-z0-9+/=]/g, "")); return Uint8Array.from(t, (c) => c.charCodeAt(0)); }
function teile(raw: string, out: Teil[] = [], tiefe = 0): Teil[] {
  if (tiefe > 6) return out;
  const { h, b } = headerUndBody(raw); const ct = hdr(h, "Content-Type") || "text/plain"; const typ = ct.split(";")[0].trim().toLowerCase();
  if (typ.startsWith("multipart/")) { const g = param(ct, "boundary"); if (!g) return out; for (const p of b.split("--" + g).slice(1)) { if (p.startsWith("--")) break; teile(p.replace(/^\r?\n/, ""), out, tiefe + 1); } return out; }
  if (typ === "message/rfc822") return teile(b, out, tiefe + 1);
  const cd = hdr(h, "Content-Disposition"); let name = param(cd, "filename") || param(ct, "name") || "";
  const ok = typ === "application/pdf" || /^image\/(jpeg|png|webp|heic)$/.test(typ) || (typ === "application/octet-stream" && /\.pdf$/i.test(name));
  if (!ok || !/base64/i.test(hdr(h, "Content-Transfer-Encoding"))) return out;
  const daten = b64(b); if (daten.length < 2000 || daten.length > 15e6) return out;
  out.push({ typ: typ === "application/octet-stream" ? "application/pdf" : typ, name, daten });
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: cs } = await admin.from("app_cfg").select("v").eq("k", "cron_secret").maybeSingle();
  if (!cs?.v || req.headers.get("x-cron") !== cs.v) return json({ error: "forbidden" }, 403);
  const host = Deno.env.get("FAM_IMAP_HOST") || "imap.ionos.de", user = Deno.env.get("FAM_IMAP_USER") || "", pass = Deno.env.get("FAM_IMAP_PASS") || "";
  if (!user || !pass) return json({ ok: false, error: "not_configured" });
  const im = new Imap(); const log: string[] = []; let neu = 0;
  try {
    await im.open(host, 993);
    await im.cmd(`LOGIN ${q(user)} ${q(pass)}`);
    await im.cmd("SELECT INBOX");
    const s = await im.cmd("UID SEARCH UNSEEN");
    const uids = (s.lines.find((l) => l.startsWith("* SEARCH")) || "").replace("* SEARCH", "").trim().split(/\s+/).filter(Boolean).slice(0, 20);
    if (uids.length) {
      const { data: ul } = await admin.auth.admin.listUsers({ perPage: 1000 });
      const nachMail = new Map((ul?.users || []).map((u: any) => [String(u.email || "").toLowerCase(), u.id]));
      for (const uid of uids) {
        const f = await im.cmd(`UID FETCH ${uid} (BODY.PEEK[])`);
        const raw = f.lits[0] || ""; const { h } = headerUndBody(raw);
        const von = (hdr(h, "From").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || "").toLowerCase();
        const betreff = hdr(h, "Subject").slice(0, 150);
        const uidUser = nachMail.get(von);
        const { data: mem } = uidUser ? await admin.from("fam_mitglied").select("haushalt_id").eq("user_id", uidUser).limit(1) : { data: null };
        const hh = mem?.[0]?.haushalt_id;
        const anh = teile(raw);
        if (!hh) log.push(`unbekannt: ${von}`);
        else if (!anh.length) log.push(`ohne Anhang: ${von} ${betreff}`);
        else {
          // jede PDF ist ein eigener Beleg, Bilder einer Mail werden zu einem mehrseitigen Beleg
          const pdfs = anh.filter((a) => a.typ === "application/pdf"), bilder = anh.filter((a) => a.typ !== "application/pdf");
          const gruppen = [...pdfs.map((p) => [p]), ...(bilder.length ? [bilder.slice(0, 4)] : [])].slice(0, 5);
          for (const g of gruppen) {
            const dateien: any[] = [];
            for (const a of g) {
              const ext = a.typ === "application/pdf" ? "pdf" : a.typ === "image/png" ? "png" : "jpg";
              const pfad = `${hh}/${crypto.randomUUID()}.${ext}`;
              const { error } = await admin.storage.from("fam-belege").upload(pfad, a.daten, { contentType: a.typ });
              if (!error) dateien.push({ pfad, typ: a.typ });
            }
            if (!dateien.length) continue;
            const { data: b } = await admin.from("fam_beleg").insert({ haushalt_id: hh, status: "pruefen", quelle: "mail", notiz: betreff ? "Per E-Mail: " + betreff : "Per E-Mail", datei: dateien[0].pfad, datei_typ: dateien[0].typ, dateien, created_by: uidUser, jahr: new Date().getFullYear() }).select("id").single();
            if (b) {
              neu++;
              await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/fam-ai", { method: "POST", headers: { "Content-Type": "application/json", "x-cron": cs.v, Authorization: "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }, body: JSON.stringify({ action: "beleg", id: b.id }) }).catch(() => {});
            }
          }
        }
        await im.cmd(`UID STORE ${uid} +FLAGS (\\Seen)`);
      }
    }
    await im.cmd("LOGOUT").catch(() => {});
  } catch (e) { log.push(String((e as Error).message).slice(0, 200)); }
  finally { im.close(); }
  return json({ ok: true, neu, log });
});
