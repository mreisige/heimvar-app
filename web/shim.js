/* HEIMVAR: Anbindung an die Familien-Datenbank (Supabase, gleiche Daten wie DOMVAR Belege). */
(()=>{
const SB_URL="https://xdztrqhzbuvdvmqvfzha.supabase.co",SB_KEY="sb_publishable_da9T5Wm_K5FvP7Ve7cJs9g_pYpZDOTe";
const sb=supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const HV=window.HV={sb,hh:null,row:null,me:null,mail:"",pers:[],mit:[],einl:[],app:!!window.HEIMVAR_APP,lock:false,push:false};
HV.native=m=>{try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m))}catch(e){}};
window.heimvarFromNative=m=>{if(!m)return;if(m.t==="lock"){HV.lock=!!m.on;if(m.error)alertToast(m.error)}
  if(m.t==="push"){if(m.token){HV.push=true;sb.from("push_tokens").upsert({user_id:HV.me,token:m.token,platform:m.platform||"ios"}).then(()=>{},()=>{})}else if(m.error==="denied")alertToast("Mitteilungen sind in den iPhone-Einstellungen ausgeschaltet.")}
  if(m.t==="termine"&&m.n>=0){HV.push=!m.off;if(!m.off&&m.n)alertToast(m.n===1?"1 Erinnerung eingeplant.":m.n+" Erinnerungen eingeplant.")}
  if(m.t==="apple")appleAntwort(m);
  if(m.t==="teilen"&&Array.isArray(m.files))geteilt(m.files);
  window.__hvNeu&&window.__hvNeu()};
async function geteilt(liste){
  const files=liste.filter(x=>x&&x.b64).map(x=>{const bin=atob(x.b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return new File([u],x.name||"datei",{type:x.mime||"application/octet-stream"})});
  if(!files.length)return;
  await bereit;let n=0;while(!window.__hvTeilen&&n++<40)await new Promise(r=>setTimeout(r,250));
  window.__hvTeilen&&window.__hvTeilen(files);
}
async function appleAntwort(m){
  const note=L.querySelector(".lnote"),b=L.querySelector("#l-apple");if(b)b.disabled=false;
  if(m.cancel)return;
  if(m.error||!m.token){note.textContent=m.error||"Die Anmeldung mit Apple hat nicht geklappt.";return}
  note.textContent="Einen Moment, du wirst angemeldet.";
  const {data,error}=await sb.auth.signInWithIdToken({provider:"apple",token:m.token,nonce:m.nonce});
  if(error){note.textContent="Die Anmeldung mit Apple hat nicht geklappt. Bitte noch einmal versuchen.";return}
  const name=[m.given,m.family].filter(Boolean).join(" ");
  if(name&&data&&data.user&&!(data.user.user_metadata||{}).full_name)sb.auth.updateUser({data:{full_name:name}}).catch(()=>{});
}
function alertToast(t){const el=document.getElementById("toast");if(el){el.innerHTML=`<div class="toast"><span></span></div>`;el.querySelector("span").textContent=t;setTimeout(()=>{el.innerHTML=""},5000)}}
document.addEventListener("click",e=>{const a=e.target.closest("a[data-extern],a[target=_blank]");if(!a||!HV.app)return;e.preventDefault();HV.native({t:"open",url:new URL(a.getAttribute("href"),location.href).href})},true);
const SIG={},LADER=[];
const TOPF={"Keine":"privat","Handwerkerleistung":"handwerker","Haushaltsnahe Dienstleistung":"haushaltsnah","Krankheitskosten":"krankheit","Spende":"spende","Versicherung (Vorsorge)":"versicherung","Arbeitsmittel / Werbungskosten":"werbung","Kinderbetreuung":"kinderbetreuung","Schulgeld":"schulgeld","Betriebsausgabe (selbstständig)":"gewerbe","Gehört zur Firma":"firma"};
const TOPF_R=Object.fromEntries(Object.entries(TOPF).map(([a,b])=>[b,a]));
const ZA={"Überweisung":"ueberweisung","Lastschrift":"lastschrift","Karte":"karte","PayPal":"paypal","Bar":"bar"};
const ZA_R=Object.fromEntries(Object.entries(ZA).map(([a,b])=>[b,a]));
const leer=v=>v===""||v===undefined?null:v;
const heute=()=>new Date().toISOString().slice(0,10);
const vorname=n=>String(n||"").split(" ")[0];
function personKey(f){if(!f)return null;const s=String(f).trim().toLowerCase();const p=HV.pers.find(p=>String(p.key).toLowerCase()===s||String(p.name||"").toLowerCase()===s||vorname(p.name).toLowerCase()===s);return p?p.key:String(f).trim()}
function personName(k){const p=HV.pers.find(p=>p.key===k);return p?vorname(p.name):(k||"")}
HV.personen=()=>HV.pers.map(p=>vorname(p.name)).filter(Boolean);

function zuApp(r){
  const dat=(Array.isArray(r.dateien)&&r.dateien.length?r.dateien:(r.datei?[{pfad:r.datei,typ:r.datei_typ}]:[])).map(x=>({id:x.pfad||x.id,typ:x.typ||""}));
  return {id:r.id,absender:r.aussteller||"",betrag:r.betrag==null?null:Number(r.betrag),datum:r.datum||"",faellig:r.faellig||"",rechnungsnr:r.rechnungsnr||"",iban:r.iban||"",
    kategorie:r.kategorie||"Sonstiges",zahlweg:ZA_R[r.zahlart]||"Überweisung",steuer:TOPF_R[r.topf]||"Keine",lohn:r.lohn==null?null:Number(r.lohn),garantie:r.garantie||"",
    fuer:personName(r.person),notiz:r.notiz||r.beschreibung||"",status:["offen","bezahlt","abgelegt"].includes(r.status)?r.status:(r.bezahlt_am?"bezahlt":"offen"),
    bezahltAm:r.bezahlt_am||"",ordner:r.ordner||"",ablage:r.ablage||"",reklamiert:r.reklamiert||"",dateien:dat,datei:dat[0]?dat[0].id:"",dateiTyp:dat[0]?dat[0].typ:"",
    erfasst:String(r.created_at||"").slice(0,10),volltext:r.volltext||"",quelle:r.quelle||"",pruefen:r.status==="pruefen"||r.status==="neu",hinweisKI:(r.ki&&r.ki.hinweis)||"",geaendert:r.updated_at,von:r.created_by||"",abgelegtAm:r.abgelegt_am||""};
}
function zuDB(b){
  const d=(b.dateien||[]).map(x=>({pfad:x.id,typ:x.typ||""}));const j=Number(String(b.bezahltAm||b.datum||b.erfasst||"").slice(0,4))||null;
  return {id:b.id,haushalt_id:HV.hh,aussteller:leer(b.absender),betrag:b.betrag==null||b.betrag===""?null:Number(b.betrag),datum:leer(b.datum),faellig:leer(b.faellig),
    rechnungsnr:leer(b.rechnungsnr),iban:leer(b.iban),kategorie:leer(b.kategorie),zahlart:ZA[b.zahlweg]||null,topf:TOPF[b.steuer]||"privat",lohn:b.lohn==null||b.lohn===""?null:Number(b.lohn),
    garantie:leer(b.garantie),person:personKey(b.fuer),notiz:leer(b.notiz),status:b.status||"offen",bezahlt_am:leer(b.bezahltAm),ordner:leer(b.ordner),ablage:leer(b.ablage),
    reklamiert:leer(b.reklamiert),abgelegt_am:b.status==="abgelegt"?(b.abgelegtAm||heute()):null,dateien:d,datei:d[0]?d[0].pfad:null,datei_typ:d[0]?d[0].typ:null,jahr:j,
    created_by:b.von||HV.me,volltext:leer(b.volltext),updated_at:new Date().toISOString()};
}

/* Dateien: privater Speicher, Anzeige ueber zeitlich begrenzte Links */
async function signiere(pfade){
  const neu=[...new Set(pfade.filter(p=>p&&!(SIG[p]&&SIG[p].bis>Date.now()+6e5)))];
  for(let i=0;i<neu.length;i+=100){
    const {data}=await sb.storage.from("fam-belege").createSignedUrls(neu.slice(i,i+100),6*3600);
    (data||[]).forEach(x=>{if(x.signedUrl)SIG[x.path]={url:x.signedUrl,bis:Date.now()+6*3600e3}});
  }
}
let warte=null;
window.B=p=>{if(!p)return"";const s=SIG[p];if(s)return s.url;clearTimeout(warte);warte=setTimeout(()=>signiere([p]).then(()=>window.__hvNeu&&window.__hvNeu()),50);return"data:image/gif;base64,R0lGODlhAQABAAAAACw="};

function sammlung(name){
  const beleg=name==="belege",tab=beleg?"fam_beleg":"fam_eintrag",art=name==="vertraege"?"vertrag":name==="notfall"?"notfall":"frist";
  return {
    doc:id=>({
      async set(o){const row=beleg?zuDB({...o,id}):(()=>{const {id:_,...d}=o;return {id,haushalt_id:HV.hh,art,daten:d,updated_at:new Date().toISOString()}})();
        const {error}=await sb.from(tab).upsert(row);if(error)throw error},
      async delete(){const {error}=await sb.from(tab).delete().eq("id",id);if(error)throw error}
    }),
    onSnapshot(cb,err){
      const lade=async()=>{try{let q=sb.from(tab).select("*").eq("haushalt_id",HV.hh);if(!beleg)q=q.eq("art",art);
        const {data,error}=await q;if(error)throw error;const docs=data.map(r=>beleg?zuApp(r):{...r.daten,id:r.id});
        await signiere(docs.flatMap(d=>(d.dateien||[]).map(x=>x.id)).concat(docs.map(d=>d.datei)).filter(Boolean)).catch(()=>{});
        cb({metadata:{fromCache:false},docs:docs.map(d=>({id:d.id,data:()=>d}))});window.__hvDaten&&window.__hvDaten()}catch(e){err&&err(e)}};
      LADER.push(lade);lade();return()=>{const i=LADER.indexOf(lade);if(i>=0)LADER.splice(i,1)};
    }
  };
}
HV.neuLaden=()=>{LADER.forEach(f=>f())};
setInterval(()=>{if(!document.hidden&&HV.hh)HV.neuLaden()},60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&HV.hh)HV.neuLaden()});

async function hhLaden(){
  const {data}=await sb.from("fam_haushalt").select("*").eq("id",HV.hh).maybeSingle();HV.row=data||{};HV.pers=Array.isArray(data&&data.personen)?data.personen:[];
  const {data:m}=await sb.from("fam_mitglied").select("user_id,person").eq("haushalt_id",HV.hh);HV.mit=m||[];
  const {data:e}=await sb.from("fam_einladung").select("*").eq("haushalt_id",HV.hh);HV.einl=e||[];
}
HV.hhLaden=hhLaden;
// Angaben je Person (Name, Anschrift) liegen unter einstellungen.profile[user_id], gemeinsame Einstellungen (Budget usw.) unter einstellungen.profil
const EIGEN=["name","strasse","plzort","tel"];
const profilDoc={
  _cb:null,
  daten(){const e=(HV.row&&HV.row.einstellungen)||{},g={...(e.profil||{})},mein=(e.profile||{})[HV.me];
    if(mein){EIGEN.forEach(k=>delete g[k]);Object.assign(g,mein)}else if(HV.row&&HV.row.created_by!==HV.me)EIGEN.forEach(k=>delete g[k]);
    return{...g,gemeinsam:true}},
  onSnapshot(cb){this._cb=cb;cb({exists:true,data:()=>this.daten()});return()=>{}},
  async set(p){const {gemeinsam,...rest}=p||{};const e0=(HV.row&&HV.row.einstellungen)||{};
    const eigen={},gem={...(e0.profil||{})};for(const[k,v] of Object.entries(rest)){if(EIGEN.includes(k))eigen[k]=v;else gem[k]=v}
    EIGEN.forEach(k=>delete gem[k]);
    const e={...e0,profil:gem,profile:{...(e0.profile||{}),[HV.me]:{...((e0.profile||{})[HV.me]||{}),...eigen}}};
    const {data,error}=await sb.from("fam_haushalt").update({einstellungen:e}).eq("id",HV.hh).select("id");
    if(error)throw error;if(!data||!data.length)throw new Error("nicht gespeichert");HV.row.einstellungen=e}
};
// Haushalt: Name und Personen speichern, Mitglieder und Einladungen verwalten
HV.hhSpeichern=async patch=>{const {data,error}=await sb.from("fam_haushalt").update(patch).eq("id",HV.hh).select("*");if(error)throw error;if(!data||!data.length)throw new Error("nicht gespeichert");HV.row=data[0];HV.pers=Array.isArray(data[0].personen)?data[0].personen:[]};
HV.einladungWeg=async mail=>{const {error}=await sb.from("fam_einladung").delete().eq("haushalt_id",HV.hh).eq("email",mail);if(error)throw error;await hhLaden()};
HV.mitgliedWeg=async uid=>{const {error}=await sb.rpc("fam_mitglied_entfernen",{p_user:uid});if(error)throw error;await hhLaden()};
HV.binErsteller=()=>!!(HV.row&&HV.row.created_by===HV.me);
const db={doc(p){if(p==="haushalt/main")return{async get(){return{exists:true}},async set(){},collection:sammlung};return profilDoc}};

async function b64(bl){const u=new Uint8Array(await bl.arrayBuffer());let s="";for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)}
async function ki(body){
  const {data,error}=await sb.functions.invoke("fam-ai",{body});
  if(error){let code="failed";try{const j=await error.context.json();if(j.error==="rate")code="rate_limited";if(j.error==="not_configured")code="not_granted"}catch(_){ }throw{code}}
  return data;
}
const sample=async(prompt,opts={})=>{const r=await ki({action:"pruefen",text:prompt});if(opts.onText)opts.onText({text:r.text||""});return r.text};
sample.limits=async()=>({images:{maxCount:4}});
HV.ki=ki;HV.b64=b64;
sample.adresse=async v=>{const r=await ki({action:"adresse",vertrag:v});if(!r||!r.adresse)throw{code:"failed"};return r.adresse};
sample.preis=async v=>{const r=await ki({action:"preischeck",vertrag:v});if(!r||!r.check)throw{code:"failed"};return r.check};
sample.json=async(prompt,opts={})=>{const bilder=[];for(const bl of (opts.images||[]).slice(0,4))bilder.push({typ:bl.type||"image/jpeg",data:await b64(bl)});
  const r=await ki({action:"lesen",prompt,bilder});return r.json};

const assets={
  async upload(f){const ext=f.type==="application/pdf"?"pdf":f.type==="image/png"?"png":"jpg";const pfad=`${HV.hh}/${crypto.randomUUID()}.${ext}`;
    const {error}=await sb.storage.from("fam-belege").upload(pfad,f,{contentType:f.type,upsert:false});if(error)throw error;
    SIG[pfad]={url:URL.createObjectURL(f),bis:Date.now()+3600e3};return{id:pfad,contentType:f.type}},
  async delete(p){await sb.storage.from("fam-belege").remove([p])}
};
const downloads={async save({filename,data}){
  const bl=data instanceof Blob?data:new Blob([data],{type:/\.ics$/.test(filename)?"text/calendar":/\.csv$/.test(filename)?"text/csv":"text/plain"});
  if(HV.app){HV.native({t:"save",name:filename,mime:bl.type||"application/octet-stream",b64:await b64(bl)});return}
  const a=document.createElement("a");a.href=URL.createObjectURL(bl);a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000);
}};
const user={async id(){return HV.me},async profiles(ids){const o={};for(const id of ids){const m=HV.mit.find(x=>x.user_id===id);o[id]={name:m?personName(m.person):"",isMe:id===HV.me}}return o}};

let fertig;const bereit=new Promise(r=>fertig=r);
window.claude={use:async n=>{await bereit;return{db,user,assets,sample,downloads}[n]||null}};

/* Anmeldung */
const L=document.getElementById("login");
function zeigeLogin(modus,meldung){
  L.hidden=false;document.body.classList.add("ausgeloggt");
  const t={an:["Anmelden","Mit deinem DOMVAR- oder HEIMVAR-Konto."],neu:["Konto anlegen","Wenn du eingeladen wurdest: mit genau der E-Mail, an die die Einladung ging."],pw:["Passwort vergessen","Du bekommst einen Link per E-Mail."],setzen:["Neues Passwort","Bitte ein neues Passwort wählen."]}[modus];
  L.querySelector("h1").textContent=t[0];L.querySelector(".lnote").textContent=meldung||t[1];
  L.querySelector("#l-mail").parentElement.hidden=modus==="setzen";L.querySelector("#l-pw").parentElement.hidden=modus==="pw";
  L.querySelector("#l-ok").textContent={an:"Anmelden",neu:"Konto anlegen",pw:"Link senden",setzen:"Speichern"}[modus];
  L.querySelector("#l-wechsel").innerHTML=modus==="an"?`<button type="button" data-m="neu">Neu hier? Konto anlegen</button><button type="button" data-m="pw">Passwort vergessen</button>`:modus==="setzen"?"":`<button type="button" data-m="an">Zurück zur Anmeldung</button>`;
  const ap=L.querySelector("#l-apple-box");if(ap)ap.hidden=!(HV.app&&window.HEIMVAR_APP.apple&&(modus==="an"||modus==="neu"));
  L.querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>zeigeLogin(b.dataset.m));
  L.querySelector("#l-pw").autocomplete=modus==="an"?"current-password":"new-password";
  L.dataset.m=modus;
}
L.querySelector("#l-apple").onclick=e=>{e.preventDefault();e.currentTarget.disabled=true;L.querySelector(".lnote").textContent="";HV.native({t:"apple"})};
L.querySelector("form").onsubmit=async e=>{
  e.preventDefault();const m=L.dataset.m,mail=L.querySelector("#l-mail").value.trim(),pw=L.querySelector("#l-pw").value,ok=L.querySelector("#l-ok"),note=L.querySelector(".lnote");
  ok.disabled=true;
  try{
    if(m==="an"){const {error}=await sb.auth.signInWithPassword({email:mail,password:pw});if(error)throw error}
    else if(m==="neu"){if(pw.length<8)throw{message:"kurz"};const {data,error}=await sb.auth.signUp({email:mail,password:pw,options:{emailRedirectTo:location.origin+location.pathname}});if(error)throw error;if(!data.session){note.textContent="Fast geschafft. Bitte den Link in der Bestätigungs-Mail antippen, danach hier anmelden.";zeigeLogin("an","Bitte den Link in der Bestätigungs-Mail antippen, danach hier anmelden.")}}
    else if(m==="pw"){const {error}=await sb.auth.resetPasswordForEmail(mail,{redirectTo:location.origin+location.pathname});if(error)throw error;note.textContent="Der Link ist unterwegs. Bitte im Postfach nachsehen."}
    else if(m==="setzen"){if(pw.length<8)throw{message:"kurz"};const {error}=await sb.auth.updateUser({password:pw});if(error)throw error;recovery=false;history.replaceState(null,"",location.pathname);await start()}
  }catch(err){const s=String(err&&err.message||"");note.textContent=s==="kurz"?"Das Passwort braucht mindestens 8 Zeichen.":/Invalid login/i.test(s)?"E-Mail oder Passwort stimmt nicht.":/not confirmed/i.test(s)?"Die E-Mail ist noch nicht bestätigt. Bitte den Link in der Mail antippen.":/already registered/i.test(s)?"Diese E-Mail hat schon ein Konto. Bitte anmelden.":"Das hat nicht geklappt. Bitte noch einmal versuchen."}
  ok.disabled=false;
};
let gestartet=false,recovery=/type=recovery/.test(location.hash);
async function start(){
  const {data:{session}}=await sb.auth.getSession();if(!session){zeigeLogin("an");return}
  if(gestartet)return;gestartet=true;
  HV.me=session.user.id;HV.mail=session.user.email||"";
  const {data:hh,error}=await sb.rpc("fam_start",{p_name:"Familie"});
  if(error||!hh){gestartet=false;zeigeLogin("an","Der Haushalt konnte nicht geladen werden. Bitte später noch einmal.");return}
  HV.hh=hh;await hhLaden();L.hidden=true;document.body.classList.remove("ausgeloggt");fertig();HV.native({t:"ready"});
}
sb.auth.onAuthStateChange((ev)=>{if(ev==="PASSWORD_RECOVERY")zeigeLogin("setzen");else if(ev==="SIGNED_IN"&&!recovery)setTimeout(start,0)});
HV.abmelden=async()=>{await sb.auth.signOut();HV.native({t:"termine",items:[]});location.reload()};
HV.kontoLoeschen=async()=>{const {data,error}=await sb.functions.invoke("fam-konto",{body:{action:"loeschen",bestaetigt:"LÖSCHEN"}});if(error||!data||!data.ok)throw error||new Error("fehler");
  HV.native({t:"termine",items:[]});HV.native({t:"lock",on:false});await sb.auth.signOut().catch(()=>{});
  document.body.innerHTML=`<div style="min-height:100vh;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui"><div style="max-width:380px;text-align:center"><h1 style="font-size:26px">Konto gelöscht</h1><p>${data.domvarBleibt?"Deine HEIMVAR-Daten sind gelöscht. Dein DOMVAR-Zugang bleibt bestehen.":"Dein Konto und deine Daten sind gelöscht."}</p><p><a href="/">Zur Startseite</a></p></div></div>`};
if(recovery)zeigeLogin("setzen");else start();
})();
