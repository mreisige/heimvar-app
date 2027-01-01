// Familien-Belege (HEIMVAR und DOMVAR): Beleg oder Vertrag mit KI auslesen, kurze Einschaetzungen.
import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const ORIGINS = ["https://domvar.de", "https://www.domvar.de", "https://app.domvar.de", "https://kontor-vermietung.netlify.app", "https://heimvar.de", "https://www.heimvar.de", "https://heimvar.netlify.app", "http://localhost:8765"];
const MODEL = Deno.env.get("DOMVAR_AI_MODEL") ?? "claude-sonnet-5-5";
const cors = (o: string | null) => ({ "Access-Control-Allow-Origin": o && ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" });
const json = (b: unknown, s: number, o: string | null) => new Response(JSON.stringify(b), { status: s, headers: { ...cors(o), "Content-Type": "application/json" } });

const TOEPFE: Record<string, string> = {
  gewerbe: "Betriebsausgabe der Selbstständigkeit (z. B. Außendienst: Auto, Tanken, Handy, Büro, Fortbildung, Bewirtung, Kundengeschenke)",
  werbung: "Werbungskosten als Angestellter/Geschäftsführer (Arbeitsmittel, Fortbildung, Fachliteratur), nur wenn nicht von der Firma bezahlt",
  kinderbetreuung: "Kinderbetreuung: Kita, Hort, Tagesmutter, Babysitter, Ferienbetreuung, OGS (nicht Schulgeld, nicht Nachhilfe, nicht Verpflegung)",
  schulgeld: "Schulgeld Privatschule",
  haushaltsnah: "Haushaltsnahe Dienstleistung: Putzhilfe, Gartenpflege, Winterdienst, Haushaltshilfe, Tierbetreuung zu Hause",
  handwerker: "Handwerkerleistung im eigenen Haushalt: Reparatur, Wartung, Renovierung (nur Arbeits- und Fahrtkosten zählen)",
  krankheit: "Krankheitskosten: Brille, Kontaktlinsen, Zahnarzt, Medikamente mit Rezept, Hörgerät, Physiotherapie, Zuzahlungen",
  versicherung: "Versicherung oder Vorsorge: Krankenversicherung, Haftpflicht, Unfall, Berufsunfähigkeit, Riester/Rürup, Kfz-Haftpflicht privat",
  spende: "Spende oder Mitgliedsbeitrag an gemeinnützige Organisation oder Partei",
  firma: "Gehört eigentlich zu einer Firma (privat bezahlt, aber betrieblich)",
  privat: "Privat, steuerlich nicht nutzbar, nur ablegen",
};
const KONTEN: Record<string, [string, string, string]> = {
  kfz_lfd: ["Laufende Kfz-Kosten (Tanken, Waschen, Pflege)", "4530", "6530"], kfz_rep: ["Kfz-Reparaturen", "4540", "6540"], kfz_vers: ["Kfz-Versicherungen", "4520", "6520"],
  kfz_sonst: ["Sonstige Kfz-Kosten (Parken, Maut)", "4580", "6570"], telefon: ["Telefon und Handy", "4920", "6805"], internet: ["Internet", "4925", "6810"],
  buero: ["Bürobedarf", "4930", "6815"], literatur: ["Zeitschriften und Bücher", "4940", "6820"], fortbildung: ["Fortbildung", "4945", "6821"],
  bewirtung: ["Bewirtung", "4650", "6640"], geschenk: ["Geschenke bis zur Freigrenze", "4630", "6610"], geschenk_ueber: ["Geschenke über der Freigrenze", "4635", "6620"],
  reise: ["Reisekosten Unternehmer", "4670", "6670"], werbung: ["Werbekosten", "4610", "6600"], beitraege: ["Beiträge (Verbände, Kammern)", "4380", "6420"],
  versicherung: ["Versicherungen betrieblich", "4360", "6400"], beratung: ["Rechts- und Beratungskosten", "4950", "6825"], buchfuehrung: ["Buchführungskosten", "4955", "6830"],
  gwg: ["Geringwertige Wirtschaftsgüter", "4855", "6260"], software: ["Software und Wartung", "4806", "6495"], arbeitszimmer: ["Häusliches Arbeitszimmer", "4288", "6348"],
  sonstiges: ["Sonstige betriebliche Aufwendungen", "4900", "6300"],
};
const KAT = ["Haus und Wohnen", "Energie und Wasser", "Versicherung", "Auto", "Gesundheit", "Kinder und Schule", "Handwerker", "Abos und Verträge", "Einkauf", "Freizeit und Reisen", "Steuern und Gebühren", "Sonstiges"];
const VKAT = ["Handy", "Internet und Festnetz", "Strom", "Gas", "Wasser und Abfall", "Versicherung", "Streaming und Musik", "Software und Apps", "Zeitung und Zeitschrift", "Fitness und Verein", "Auto und Mobilität", "Bank und Karten", "Sonstiges"];

async function claude(key: string, system: string, messages: unknown[], max_tokens: number) {
  const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model: MODEL, max_tokens, system, messages }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message ?? `Anthropic ${r.status}`);
  return (j.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
}
// Mit Websuche: liefert Text und die genutzten Quellen. Faellt bei Problemen mit der Suche auf null zurueck.
async function claudeSuche(key: string, system: string, prompt: string) {
  const messages: any[] = [{ role: "user", content: prompt }];
  const quellen = new Map<string, string>();
  let text = "";
  for (let runde = 0; runde < 3; runde++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 2000, system, messages, tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 4, user_location: { type: "approximate", country: "DE" } }] }) });
    const j = await r.json();
    if (!r.ok) return null;
    for (const c of j.content ?? []) {
      if (c.type === "text") { text += c.text; for (const ci of c.citations ?? []) if (ci.url) quellen.set(ci.url, ci.title ?? ci.url); }
      if (c.type === "web_search_tool_result" && Array.isArray(c.content)) for (const x of c.content.slice(0, 3)) if (x.url && quellen.size < 8 && !quellen.has(x.url)) quellen.set(x.url, x.title ?? x.url);
    }
    if (j.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: j.content });
  }
  return { text, quellen: [...quellen].slice(0, 5).map(([url, titel]) => ({ url, titel })) };
}
const jsonOf = (t: string) => { const m = t.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null; };
const num = (x: unknown) => (x === null || x === undefined || x === "" || isNaN(Number(x))) ? null : Math.round(Number(x) * 100) / 100;
const dat = (x: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(x ?? "")) ? String(x) : null;

async function bloecke(sb: any, pfade: { pfad: string; typ?: string }[]) {
  const out: unknown[] = [];
  for (const p of pfade.slice(0, 4)) {
    const { data: file, error } = await sb.storage.from("fam-belege").download(p.pfad);
    if (error || !file) continue;
    const buf = new Uint8Array(await file.arrayBuffer());
    const mime = p.typ || file.type || (p.pfad.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
    if (mime === "application/pdf") out.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: encodeBase64(buf) } });
    else if (buf.length <= 5 * 1024 * 1024 && /^image\/(jpeg|png|webp|gif)$/.test(mime)) out.push({ type: "image", source: { type: "base64", media_type: mime, data: encodeBase64(buf) } });
  }
  return out;
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(o) });
  if (req.method !== "POST") return json({ error: "method" }, 405, o);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "not_configured" }, 503, o);
  let pub = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!pub) { try { const k = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}"); pub = k.default ?? Object.values(k)[0] ?? ""; } catch { /* leer */ } }
  let sb: any = createClient(Deno.env.get("SUPABASE_URL")!, pub, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  let body: any; try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400, o); }
  const heute = new Date().toISOString().slice(0, 10);
  const xc = req.headers.get("x-cron");
  if (xc) {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: cs } = await admin.from("app_cfg").select("v").eq("k", "cron_secret").maybeSingle();
    if (!cs?.v || xc !== cs.v || body.action !== "beleg") return json({ error: "forbidden" }, 403, o);
    sb = admin;
  } else {
    const { data: u } = await sb.auth.getUser();
    if (!u?.user) return json({ error: "auth" }, 401, o);
    const { data: mi } = await sb.from("fam_mitglied").select("haushalt_id").eq("user_id", u.user.id).limit(1);
    if (!mi?.length) return json({ error: "kein_haushalt" }, 403, o);
  }

  try {
    if (body.action === "beleg") {
      const { data: b } = await sb.from("fam_beleg").select("*").eq("id", String(body.id ?? "")).maybeSingle();
      if (!b || !b.datei) return json({ error: "nf" }, 404, o);
      const { data: hh } = await sb.from("fam_haushalt").select("personen").eq("id", b.haushalt_id).maybeSingle();
      const personen = (hh?.personen ?? []) as any[];
      const seiten = Array.isArray(b.dateien) && b.dateien.length ? b.dateien.map((x: any) => ({ pfad: x.pfad, typ: x.typ })) : [{ pfad: b.datei, typ: b.datei_typ }];
      const bl = await bloecke(sb, seiten);
      if (!bl.length) return json({ error: "file" }, 404, o);
      const prompt = `Lies diesen privaten Beleg einer Familie in Deutschland aus (heute ist ${heute}).${bl.length > 1 ? " Es sind mehrere Seiten derselben Rechnung, der Gesamtbetrag steht meist auf der letzten Seite." : ""} Antworte nur mit JSON:
{"datum":"JJJJ-MM-TT Rechnungs- oder Kaufdatum","betrag":Bruttobetrag als Zahl,"ust":Umsatzsteuer als Zahl oder null,"aussteller":"Firma kurz, ohne Rechtsform","beschreibung":"was, max. 8 Wörter","rechnungsnr":"oder leer","faellig":"JJJJ-MM-TT wenn ein Zahlungsziel oder Fälligkeitsdatum draufsteht oder sich ausrechnen lässt, sonst leer","bezahlt":true wenn der Beleg zeigt, dass schon bezahlt ist (Kassenbon, 'bezahlt', Kartenzahlung, PayPal), sonst false,"zahlart":"bar|karte|ueberweisung|lastschrift|paypal|unbekannt","iban":"IBAN des Empfängers ohne Leerzeichen oder leer","kategorie":"eine aus: ${KAT.join(", ")}","garantie_monate":Garantie- oder Gewährleistungsmonate bei gekaufter Ware (Neuware 24) oder null,"person":"Schlüssel der Person, für die der Beleg ist","topf":"Schlüssel des Steuer-Topfs","konto":"Konto-Schlüssel nur bei topf=gewerbe, sonst leer","arbeitskosten":Lohn- und Fahrtkostenanteil brutto als Zahl bei Handwerker oder haushaltsnah, sonst null,"volltext":"der gesamte lesbare Text, ohne Zeilenumbrüche, höchstens 2500 Zeichen","hinweis":"ein kurzer Satz, wenn etwas wichtig ist (z. B. Barzahlung bei Handwerker/Kita wird vom Finanzamt nicht anerkannt, Bewirtung braucht Anlass und Gäste), sonst leer","sicher":true oder false}
Personen (Schlüssel: Name): ${personen.map((p) => `${p.key}: ${p.name}${p.rolle === "selbststaendig" ? " (selbstständig, " + (p.taetigkeit || "Gewerbe") + ", " + (p.ust_frei ? "umsatzsteuerfrei" : "mit Umsatzsteuer") + ")" : p.rolle === "kind" ? " (Kind)" : ""}`).join(" | ")}
Steuer-Töpfe (Schlüssel: Bedeutung): ${Object.entries(TOEPFE).map(([k, v]) => `${k}: ${v}`).join(" | ")}
Konto-Schlüssel (nur für topf=gewerbe): ${Object.entries(KONTEN).map(([k, v]) => `${k}: ${v[0]}`).join(" | ")}
Regeln: Nimm die Person, auf die der Beleg ausgestellt ist oder für die er offensichtlich ist; Kita, Schule, Kinderarzt und Kinderkleidung gehören zu den Kindern; Strom, Wasser, Müll, Handwerker am Haus gehören zum Haushalt. topf=gewerbe nur, wenn die Person selbstständig ist und es beruflich passt. Wenn unklar, topf=privat und sicher=false.`;
      const t = await claude(key, "Du liest Belege für eine Familien-Belegablage mit Steuerblick aus. Antworte ausschließlich mit einem JSON-Objekt.", [{ role: "user", content: [...bl, { type: "text", text: prompt }] }], 3500);
      const d = jsonOf(t);
      if (!d) return json({ error: "parse" }, 502, o);
      const pKeys = personen.map((p) => p.key);
      const upd: any = {
        datum: dat(d.datum) ?? b.datum, betrag: num(d.betrag) ?? b.betrag, ust: num(d.ust), aussteller: String(d.aussteller ?? "").slice(0, 120) || b.aussteller,
        beschreibung: String(d.beschreibung ?? "").slice(0, 200) || b.beschreibung, rechnungsnr: String(d.rechnungsnr ?? "").slice(0, 60) || null,
        faellig: dat(d.faellig), zahlart: ["bar", "karte", "ueberweisung", "lastschrift", "paypal"].includes(d.zahlart) ? d.zahlart : b.zahlart,
        person: b.person || (pKeys.includes(d.person) ? d.person : null), topf: TOEPFE[d.topf] ? d.topf : "privat", konto_key: null, konto: null, kontenrahmen: null,
        iban: String(d.iban ?? "").replace(/\s/g, "").toUpperCase().slice(0, 34) || b.iban || null, kategorie: KAT.includes(d.kategorie) ? d.kategorie : (b.kategorie || "Sonstiges"),
        lohn: ["handwerker", "haushaltsnah"].includes(d.topf) ? num(d.arbeitskosten) : null,
        ki: { ...d, volltext: undefined, model: MODEL }, volltext: String(d.volltext ?? "").slice(0, 4000) || null, status: "pruefen", updated_at: new Date().toISOString(),
      };
      const gm = Number(d.garantie_monate);
      if (gm > 0 && upd.datum && !b.garantie) { const [y, m, dd] = String(upd.datum).split("-").map(Number); const g = new Date(Date.UTC(y, m - 1 + gm, dd)); upd.garantie = g.toISOString().slice(0, 10); }
      if (upd.topf === "gewerbe") {
        const p = personen.find((x) => x.key === upd.person) || personen.find((x) => x.rolle === "selbststaendig");
        const kr = p?.kontenrahmen === "SKR04" ? "SKR04" : "SKR03", kk = KONTEN[String(d.konto)] ? String(d.konto) : "sonstiges";
        upd.konto_key = kk; upd.kontenrahmen = kr; upd.konto = KONTEN[kk][kr === "SKR04" ? 2 : 1];
      }
      if (d.bezahlt === true && !b.bezahlt_am) upd.bezahlt_am = upd.datum;
      upd.jahr = upd.datum ? Number(String(upd.datum).slice(0, 4)) : b.jahr;
      const { data: neu, error: e2 } = await sb.from("fam_beleg").update(upd).eq("id", b.id).select("*").single();
      if (e2) throw e2;
      return json({ ok: true, beleg: neu }, 200, o);
    }

    if (body.action === "vertrag") {
      const pfade = Array.isArray(body.pfade) ? body.pfade.filter((p: any) => typeof p?.pfad === "string") : [];
      const bl = await bloecke(sb, pfade);
      if (!bl.length) return json({ error: "file" }, 404, o);
      const prompt = `Die Seiten zeigen einen privaten Vertrag, eine Vertragsbestätigung oder eine Rechnung eines laufenden Vertrags (Deutschland). Heute ist ${heute}. Antworte nur mit JSON:
{"anbieter":"kurz, ohne Rechtsform","tarif":"","kategorie":"eine aus: ${VKAT.join(", ")}","betrag":Zahl,"intervall":"monatlich|vierteljährlich|halbjährlich|jährlich","zahlweg":"Überweisung|Lastschrift|Karte|PayPal|Bar","beginn":"JJJJ-MM-TT oder leer","mindestlaufzeitMonate":Zahl oder null,"ende":"JJJJ-MM-TT oder leer","frist":Zahl oder null,"fristEinheit":"Monate|Wochen|Tage","verl":"jederzeit|monatlich|auto12|auto1|ende","kundennr":"","vertragsnr":"","web":"Kundenportal-URL oder leer","mail":"E-Mail für Kündigung oder leer","tel":"Hotline oder leer","adresse":"Postanschrift des Anbieters, Zeilen mit \\n, oder leer"}
Regeln: betrag ist der regelmäßige Beitrag brutto. ende ist das Ende der Mindestlaufzeit; aus Beginn und Mindestlaufzeit ausrechnen, wenn nötig. verl=monatlich, wenn nach der Mindestlaufzeit monatlich kündbar (bei Verträgen seit März 2022 üblich); jederzeit bei Abos ohne Mindestlaufzeit. Unbekanntes leer lassen, nichts erfinden.`;
      const t = await claude(key, "Du liest private Verträge aus. Antworte ausschließlich mit einem JSON-Objekt.", [{ role: "user", content: [...bl, { type: "text", text: prompt }] }], 1500);
      const d = jsonOf(t);
      if (!d) return json({ error: "parse" }, 502, o);
      return json({ ok: true, vertrag: d }, 200, o);
    }

    if (body.action === "lesen") {
      const prompt = String(body.prompt ?? "").slice(0, 8000);
      const bilder = Array.isArray(body.bilder) ? body.bilder.slice(0, 4) : [];
      const bl = bilder.filter((b: any) => /^image\/(jpeg|png|webp|gif)$/.test(String(b?.typ)) && typeof b?.data === "string" && b.data.length < 7_000_000)
        .map((b: any) => ({ type: "image", source: { type: "base64", media_type: b.typ, data: b.data } }));
      if (!prompt || !bl.length) return json({ error: "leer" }, 400, o);
      const t = await claude(key, "Du liest Dokumente für eine private Belegablage in Deutschland aus. Antworte ausschließlich mit einem JSON-Objekt.", [{ role: "user", content: [...bl, { type: "text", text: prompt }] }], 3500);
      const d = jsonOf(t);
      if (!d) return json({ error: "parse" }, 502, o);
      return json({ ok: true, json: d }, 200, o);
    }

    if (body.action === "preischeck") {
      const v = body.vertrag ?? {};
      const s = (x: unknown, n = 200) => String(x ?? "").replace(/[\r\n]+/g, " ").slice(0, n);
      const daten = [`Kategorie: ${s(v.kategorie, 60)}`, `Anbieter: ${s(v.anbieter, 80)}`, `Tarif: ${s(v.tarif, 120) || "unbekannt"}`,
        `Preis: ${num(v.betrag) ?? "unbekannt"} Euro ${s(v.intervall, 20)}, umgerechnet ${num(v.proMonat) ?? "?"} Euro im Monat`,
        `Beginn: ${s(v.beginn, 10) || "unbekannt"}`, `Mindestlaufzeit bis: ${s(v.ende, 10) || "unbekannt"}`,
        `Details zum Tarif: ${s(v.details, 400) || "keine"}`, v.bonusBis ? `Bonus oder Preisgarantie bis: ${s(v.bonusBis, 10)}` : "", v.fuer ? `Für: ${s(v.fuer, 60)}` : ""].filter(Boolean).join("\n");
      const aufgabe = `Heute ist ${heute}. Bewerte für einen Privathaushalt in Deutschland, ob dieser laufende Vertrag preislich in Ordnung ist.
${daten}
Suche dafür im Netz nach aktuellen Preisen für vergleichbare Leistung in Deutschland (z. B. bei Strom und Gas aktuelle Neukundenpreise in Cent pro kWh und Grundpreis, bei Handy und Internet aktuelle Tarife mit ähnlichem Datenvolumen oder ähnlicher Geschwindigkeit, bei Versicherungen übliche Jahresbeiträge für ähnlichen Umfang). Nutze seriöse, aktuelle Quellen wie Verbraucherzentrale, Bundesnetzagentur, Stiftung Warentest, Finanztip oder Vergleichsportale. Rechne die mögliche Ersparnis pro Jahr nur aus, wenn die Daten dafür reichen.
Antworte am Ende ausschließlich mit diesem JSON:
{"bewertung":"gut|mittel|teuer|unklar","markt":"marktübliche Spanne in einem kurzen Satz mit Zahlen","ersparnis":Euro pro Jahr als Zahl oder 0,"text":"3 bis 5 kurze Sätze: Einordnung, worauf es ankommt, konkreter nächster Schritt (z. B. beim Anbieter nach Bestandskundenrabatt fragen oder vor dem Kündigungstermin wechseln)","fehlt":"welche Angabe für einen genaueren Vergleich fehlt, kurz, oder leer"}`;
      const system = "Du prüfst private Verträge in Deutschland auf ihren Preis. Antworte auf Deutsch, sachlich und kurz. Keine Gedankenstriche. Keine Werbung für einzelne Anbieter, keine erfundenen Zahlen: wenn du nichts Verlässliches findest, bewertung=unklar. Du gibst eine Einschätzung, kein verbindliches Angebot und keine Rechtsberatung.";
      let r = await claudeSuche(key, system, aufgabe);
      let suche = true;
      if (!r) { suche = false; r = { text: await claude(key, system, [{ role: "user", content: aufgabe.replace("Suche dafür im Netz nach", "Ordne grob anhand deines Wissens ein, nenne dabei keine Zahlen als aktuell, die du nicht sicher weißt:") }], 1200), quellen: [] }; }
      const i = r.text.lastIndexOf('{"bewertung"');
      const d = i >= 0 ? jsonOf(r.text.slice(i)) : jsonOf(r.text);
      if (!d) return json({ error: "parse" }, 502, o);
      const strip = (x: unknown, n: number) => String(x ?? "").replace(/[\u2013\u2014]/g, ",").slice(0, n);
      return json({ ok: true, check: { bewertung: ["gut", "mittel", "teuer", "unklar"].includes(d.bewertung) ? d.bewertung : "unklar", markt: strip(d.markt, 300), ersparnis: Math.max(0, num(d.ersparnis) ?? 0), text: strip(d.text, 900), fehlt: strip(d.fehlt, 200), quellen: r.quellen, suche } }, 200, o);
    }

    // Kontoauszug als PDF oder Foto: alle Buchungen auslesen
    if (body.action === "kontoauszug") {
      const dat0 = Array.isArray(body.dateien) ? body.dateien.slice(0, 3) : [];
      const bl = dat0.filter((b: any) => typeof b?.data === "string" && b.data.length < 14_000_000 && /^(application\/pdf|image\/(jpeg|png|webp))$/.test(String(b?.typ)))
        .map((b: any) => b.typ === "application/pdf" ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: b.data } } : { type: "image", source: { type: "base64", media_type: b.typ, data: b.data } });
      if (!bl.length) return json({ error: "leer" }, 400, o);
      const prompt = `Das ist ein Kontoauszug oder eine Umsatzliste (Bank, Kreditkarte oder PayPal) aus Deutschland. Lies ALLE einzelnen Buchungen aus, keine Salden und keine Zwischensummen. Heute ist ${heute}.
Antworte nur mit kompaktem JSON ohne Leerzeichen: {"bank":"Name der Bank oder PayPal","iban":"IBAN des Kontos oder leer","b":[["JJJJ-MM-TT",-12.99,"Empfänger oder Auftraggeber","Verwendungszweck sehr kurz, höchstens 60 Zeichen","IBAN der Gegenseite oder leer"]]}
Datum ist der Buchungstag. Betrag negativ bei Abbuchung/Ausgabe, positiv bei Gutschrift/Eingang. Höchstens 250 Buchungen.`;
      const t = await claude(key, "Du liest Kontoauszüge exakt aus. Keine Buchung erfinden, keine auslassen. Antworte ausschließlich mit JSON.", [{ role: "user", content: [...bl, { type: "text", text: prompt }] }], 12000);
      const d = jsonOf(t);
      if (!d || !Array.isArray(d.b)) return json({ error: "parse" }, 502, o);
      const s = (x: unknown, n: number) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, n);
      const buchungen = d.b.filter((b: any) => Array.isArray(b)).map((b: any) => ({ datum: dat(b[0]), betrag: num(b[1]), name: s(b[2], 200), zweck: s(b[3], 300), iban: s(b[4], 40).replace(/\s/g, "") }))
        .filter((b: any) => b.datum && b.betrag !== null && b.betrag !== 0).slice(0, 250);
      return json({ ok: true, bank: s(d.bank, 80), iban: s(d.iban, 40).replace(/\s/g, ""), buchungen }, 200, o);
    }

    // CSV-Export einer Bank oder von PayPal: welche Spalte ist was
    if (body.action === "csvmap") {
      const kopf = (Array.isArray(body.kopf) ? body.kopf : []).slice(0, 60).map((x: unknown) => String(x ?? "").slice(0, 60));
      const zeilen = (Array.isArray(body.zeilen) ? body.zeilen : []).slice(0, 8).map((z: any) => (Array.isArray(z) ? z : []).slice(0, 60).map((x: unknown) => String(x ?? "").slice(0, 80)));
      if (!kopf.length) return json({ error: "leer" }, 400, o);
      const prompt = `Spaltenköpfe (Index: Name):\n${kopf.map((k: string, i: number) => i + ": " + k).join("\n")}\nBeispielzeilen:\n${zeilen.map((z: string[]) => z.join(" | ")).join("\n")}
Welche Spalte enthält was? Antworte nur mit JSON: {"quelle":"bank oder paypal oder kreditkarte","datum":Index,"datumFormat":"TT.MM.JJJJ oder JJJJ-MM-TT oder TT.MM.JJ oder MM/TT/JJJJ","betrag":Index oder null,"soll":Index oder null (nur wenn Ausgaben in eigener Spalte),"haben":Index oder null,"dezimal":", oder .","name":Index,"zweck":Index oder null,"iban":Index oder null,"status":Index oder null (nur PayPal, Spalte Status),"waehrung":Index oder null}
Bei PayPal ist der Betrag die Spalte Brutto bzw. Gross.`;
      const t = await claude(key, "Du erkennst den Aufbau von CSV-Kontoexporten deutscher Banken und von PayPal. Antworte ausschließlich mit JSON.", [{ role: "user", content: prompt }], 600);
      const d = jsonOf(t);
      if (!d) return json({ error: "parse" }, 502, o);
      return json({ ok: true, map: d }, 200, o);
    }

    // Buchungen einordnen (Gehalt, Unterhalt, Miete, Lebensmittel ...)
    if (body.action === "kategorien") {
      const KT = ["Gehalt", "Unterhalt", "Kindergeld", "Rente", "Mieteinnahmen", "Erstattung", "Zinsen und Dividenden", "Sonstige Einnahmen", "Wohnen und Miete", "Energie und Wasser", "Lebensmittel", "Restaurant und Café", "Auto und Mobilität", "Versicherung", "Abos und Verträge", "Telefon und Internet", "Gesundheit", "Kinder und Schule", "Freizeit und Reisen", "Einkauf und Kleidung", "Haus und Garten", "Steuern und Gebühren", "Spenden", "Sparen und Anlegen", "Bargeld", "Umbuchung", "Sonstiges"];
      const liste = (Array.isArray(body.buchungen) ? body.buchungen : []).slice(0, 150).map((b: any) => ({ i: Number(b.i), n: String(b.n ?? "").slice(0, 80), z: String(b.z ?? "").slice(0, 120), b: num(b.b) }));
      if (!liste.length) return json({ ok: true, k: [] }, 200, o);
      const prompt = `Ordne jede Buchung eines Privathaushalts genau einer Kategorie zu: ${KT.join(", ")}.
Hinweise: Unterhalt (auch "Kindesunterhalt", "Trennungsunterhalt", "UH", Zahlungen vom oder an den Ex-Partner mit Vermerk Unterhalt) immer als "Unterhalt", egal ob Eingang oder Ausgang. Lohn, Gehalt, Bezüge als "Gehalt". Familienkasse als "Kindergeld". Überweisungen zwischen eigenen Konten, Kreditkartenabrechnung, PayPal-Aufladung als "Umbuchung". Geldautomat als "Bargeld". Supermärkte und Drogerien als "Lebensmittel".
Buchungen (i | Name | Zweck | Betrag):\n${liste.map((b: any) => `${b.i} | ${b.n} | ${b.z} | ${b.b}`).join("\n")}
Antworte nur mit JSON: {"k":[{"i":0,"k":"Kategorie"}]}`;
      const t = await claude(key, "Du kategorisierst Kontobewegungen deutscher Privathaushalte. Antworte ausschließlich mit JSON.", [{ role: "user", content: prompt }], 4000);
      const d = jsonOf(t);
      const k = (d?.k ?? []).filter((x: any) => KT.includes(x?.k)).map((x: any) => ({ i: Number(x.i), k: x.k }));
      return json({ ok: true, k, kategorien: KT }, 200, o);
    }

    if (body.action === "adresse") {
      const v = body.vertrag ?? {};
      const s = (x: unknown, n = 200) => String(x ?? "").replace(/[\r\n]+/g, " ").slice(0, n);
      const aufgabe = `Finde für eine Kündigung in Deutschland die offizielle Kontaktadresse dieses Vertrags.
Anbieter: ${s(v.anbieter, 100)}
Kategorie: ${s(v.kategorie, 60)}
Tarif oder Produkt: ${s(v.tarif, 120) || "unbekannt"}
Webseite laut Vertrag: ${s(v.web, 150) || "unbekannt"}
Suche im Netz auf der offiziellen Seite des Anbieters (Impressum, Kontakt, Kündigung, AGB). Bei Zeitungen und Zeitschriften ist der Verlag bzw. dessen Leser- oder Aboservice der richtige Empfänger, nicht die Redaktion. Bei Versicherungen die zuständige Gesellschaft. Wenn es eine eigene Kündigungsadresse, eine Kündigungs-E-Mail oder eine Online-Kündigungsseite ("Verträge hier kündigen") gibt, nimm diese. Erfinde nichts: wenn etwas nicht eindeutig zu finden ist, lass das Feld leer.
Antworte am Ende ausschließlich mit diesem JSON:
{"adresse":"Empfänger mehrzeilig mit \\n getrennt: Firmenname mit Rechtsform, ggf. Abteilung (z. B. Kundenservice Kündigung), Straße Hausnummer oder Postfach, PLZ Ort","email":"E-Mail für Kündigungen oder Kundenservice, sonst leer","url":"https-Link zur Online-Kündigung oder Kündigungsseite, sonst leer","hinweis":"ein kurzer Satz, z. B. welcher Weg am sichersten ist, oder leer","sicher":true oder false}`;
      const system = "Du recherchierst Kontaktdaten für Kündigungen privater Verträge in Deutschland. Antworte auf Deutsch, knapp, ohne Gedankenstriche. Nur Angaben, die du in seriösen Quellen gefunden hast, am besten auf der Seite des Anbieters selbst.";
      const r = await claudeSuche(key, system, aufgabe);
      if (!r) return json({ error: "suche" }, 502, o);
      const i = r.text.lastIndexOf('{"adresse"');
      const d = i >= 0 ? jsonOf(r.text.slice(i)) : jsonOf(r.text);
      if (!d) return json({ error: "parse" }, 502, o);
      const strip = (x: unknown, n: number) => String(x ?? "").replace(/[\u2013\u2014]/g, ",").replace(/\\n/g, "\n").trim().slice(0, n);
      const email = strip(d.email, 120), url = strip(d.url, 300);
      return json({ ok: true, adresse: { adresse: strip(d.adresse, 300), email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) ? email : "", url: /^https:\/\//i.test(url) ? url : "", hinweis: strip(d.hinweis, 200), sicher: d.sicher === true, quellen: r.quellen } }, 200, o);
    }

    if (body.action === "pruefen") {
      const frage = String(body.text ?? "").slice(0, 8000);
      if (!frage) return json({ error: "leer" }, 400, o);
      const t = await claude(key, "Du hilfst einem Privathaushalt in Deutschland, Verträge und Versicherungen einzuordnen. Antworte auf Deutsch, knapp und konkret. Keine Gedankenstriche, keine erfundenen Preise oder Anbieterempfehlungen. Du gibst Einschätzungen, keine Rechts- oder Versicherungsberatung.", [{ role: "user", content: frage }], 900);
      return json({ ok: true, text: t.trim() }, 200, o);
    }
    return json({ error: "action" }, 400, o);
  } catch (e) {
    return json({ error: "ki", message: String((e as Error).message ?? e).slice(0, 300) }, 502, o);
  }
});
