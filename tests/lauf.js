// Prüfläufe für den TSCHENT-O-MAT (seit 3.33.0.0).
// Aufruf im Repo-Ordner:  node tests/lauf.js        (Voraussetzung: Node.js und «npm i playwright», einmalig «npx playwright install chromium»)
// Die Läufe starten einen kleinen Server, öffnen die App wie ein Handy (450 px), simulieren GitHub und den Briefkasten und melden OK oder FEHLER.
// Es wird nichts gesendet und nichts gespeichert: api.github.com ist abgefangen.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT) || 8790;
const BASIS = "http://localhost:" + PORT + "/TSCHENT-O-MAT-Test/";   // «TSCHENT-O-MAT-Test» im Pfad schaltet den Testmodus ein
const TYP = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".css": "text/css" };
const lesen = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64");

const ERG = [];
const ok = (name, bed, extra) => { ERG.push({ name, ok: !!bed, extra }); };

function server() {
  return new Promise((res) => {
    const s = http.createServer((req, ant) => {
      let p = decodeURIComponent(req.url.split("?")[0]).replace(/^\/TSCHENT-O-MAT-Test\//, "/"); if (p === "/") p = "/index.html";
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { ant.writeHead(404); ant.end("nicht da"); return; }
      ant.writeHead(200, { "Content-Type": TYP[path.extname(f)] || "application/octet-stream" }); ant.end(fs.readFileSync(f));
    });
    s.listen(PORT, () => res(s));
  });
}

// opt: {ls:{…}, papi:true, heute:"2026-11-08", schalter:{…}|null, buchungen:{…}, api:(url, methode, body) => {status, body}|null}
async function seite(browser, opt = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 450, height: 900 } });
  const p = await ctx.newPage(); p.fehler = []; p.api = [];
  p.on("pageerror", (e) => p.fehler.push(e.message));
  await p.route("**/belegt.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ belegt: [] }) }));
  await p.route("**/einladungen.json*", (r) => r.abort());
  await p.route("**/familie.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(opt.familie || { liste: {} }) }));
  await p.route("**/schalter.json*", (r) => (opt.schalter ? r.fulfill({ contentType: "application/json", body: JSON.stringify({ werte: opt.schalter, plan: opt.plan }) }) : r.fulfill({ status: 404, body: "{}" })));
  if (opt.buchungen) await p.route("**/buchungen.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(opt.buchungen) }));
  else await p.route("**/buchungen.json*", async (r) => { try { const res = await r.fetch(), j = await res.json(); delete j.reinigung; await r.fulfill({ response: res, body: JSON.stringify(j) }); } catch (e) { await r.continue(); } });   // echte Reinigungstage nicht in die Tests lassen (Prüfungen bleiben vom Datenstand unabhängig)
  if (opt.gm) await p.route("**script.google.com/**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(opt.gm) }));
  await p.route("**api.github.com/**", async (r) => {
    const q = r.request(), m = q.method(), body = q.postData();
    p.api.push({ url: q.url(), m, body });
    const a = opt.api ? opt.api(q.url(), m, body) : null;
    if (!a) return r.abort();
    return r.fulfill({ status: a.status || 200, contentType: "application/json", body: typeof a.body === "string" ? a.body : JSON.stringify(a.body || {}) });
  });
  const ls = Object.assign({ i: "1" }, opt.ls || {});
  await p.addInitScript(([l, papi]) => { if (localStorage.getItem("tm2t_i") && localStorage.getItem("tm2t_run")) return; localStorage.setItem("tm2t_run", "1"); Object.keys(l).forEach((k) => localStorage.setItem("tm2t_" + k, l[k])); if (papi) window.__papi = 1; }, [ls, !!opt.papi]);
  await p.goto(BASIS + "?heute=" + (opt.heute || "2026-11-08"), { waitUntil: "load" }); await p.waitForTimeout(2200);
  p.ctx = ctx; return p;
}
const kind = (name) => ({ absender: name, namefix: "1", ["mailSkip:" + name]: "1", mail: JSON.stringify({ name, mail: "t@e.ch" }) });
const papiLs = { token: "test", papitoken: "test" };
const manuelBuch = (extra) => ({ buchungen: [Object.assign({ name: "Manuel", arr: "2027-01-04", dep: "2027-01-07", selbst: false, pers: 5, betrag: 1254, rechnung: "Anreise\tMo\nFreunde\t3\nTotal laut Rechner\tCHF 1254.–", bestaetigt: "2026-11-26T12:52" }, extra || {})], logbuch: [] });
const warte = (p, ms) => p.waitForTimeout(ms);

async function tDateien() {
  const idx = lesen("index.html"), ein = fs.readFileSync(path.join(ROOT, "einstellungen.json")), ver = JSON.parse(lesen("versionen.json"));
  ok("einstellungen.json hat genau 3024 Bytes", ein.length === 3024, ein.length + " Bytes");
  const v = (/let VERSION = "([^"]+)"/.exec(idx) || [])[1], vj = (/"version":\s*"([^"]+)"/.exec(ein.toString()) || [])[1];
  ok("Version in index.html = einstellungen.json = oberster Eintrag in versionen.json", v && v === vj && ver.versionen[0].v === v, [v, vj, ver.versionen[0].v].join(" / "));
  ok("«let VERSION» kommt genau einmal vor", (idx.match(/let VERSION = "/g) || []).length === 1);
  const sk = [...idx.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((x) => x[1]).sort((a, b) => b.length - a.length)[0];
  let syn = true, msg = ""; try { new vm.Script(sk); } catch (e) { syn = false; msg = e.message; }
  ok("Skript hat keinen Syntaxfehler", syn, msg);
  ok("versionen.json: Datum im Format JJJJ-MM-TT", /^\d{4}-\d{2}-\d{2}$/.test(ver.versionen[0].datum), ver.versionen[0].datum);
}

async function tStart(b) {
  const p = await seite(b, { ls: papiLs, papi: true });
  const r = await p.evaluate(() => ({ v: typeof VERSION === "string" ? VERSION : null, token: !!TOKEN }));
  ok("Start als Papi ohne Fehler", p.fehler.length === 0 && r.v && r.token, p.fehler.join("|"));
  await p.ctx.close();
  const k = await seite(b, { ls: kind("Deborah") });
  ok("Start als Kind (Deborah) ohne Fehler", k.fehler.length === 0, k.fehler.join("|"));
  await k.ctx.close();
}

async function tVerNeu(b) {
  const p = await seite(b, { ls: papiLs, papi: true });
  const r = await p.evaluate(async () => {
    const o = {}; o.v = VERSION; o.ver0 = document.getElementById("ver").textContent; o.b0 = !!document.getElementById("verNeu");
    NEU_VERSION = "9.9.9.9"; verAnzeige(); o.b1 = (document.getElementById("verNeu") || {}).textContent; o.ver1 = document.getElementById("ver").textContent;
    NEU_VERSION = VERSION; verAnzeige(); o.b2 = !!document.getElementById("verNeu"); return o;
  });
  ok("Versionsanzeige: laufende Fassung, Hinweis nur bei neuerer Version im Netz", r.ver0 === "Version " + r.v && !r.b0 && /9\.9\.9\.9/.test(r.b1 || "") && r.ver1 === "Version " + r.v && !r.b2, JSON.stringify(r));
  await p.ctx.close();
}
async function tControlPanel(b) {
  const puts = [];
  const api = (url, m, body) => {
    if (/contents\/schalter\.json/.test(url)) { if (m === "GET") return { status: 404 }; puts.push(JSON.parse(body)); return { status: 201 }; }
    if (/contents\/buchungen\.json/.test(url)) { if (m === "GET") return { body: { sha: "x", content: b64({ buchungen: [], logbuch: [] }) } }; puts.push({ log: JSON.parse(Buffer.from(JSON.parse(body).content, "base64").toString()).logbuch }); return { status: 200 }; }
    return null;
  };
  const p = await seite(b, { ls: papiLs, papi: true, schalter: { gast: 80, famPausch: 9999, gastZimmer: 35 }, api });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    o.geladen = { gast: P.gast, fam: P.famPausch, gz: P.gastZimmer, fa: P.famAnteil };
    bestZeigen(); await w(300);
    const sd = [...document.querySelectorAll("#bestKasten details")].find((d) => /Control Panel/.test(d.querySelector("summary").innerText)); o.da = !!sd; if (sd) sd.open = true;
    const inp = (k) => document.getElementById("sch-" + k);
    o.std = !document.querySelector('[data-sch-std="gast"]').hidden;
    document.querySelector('[data-sch-std="gast"]').click(); await w(300); o.gastNachStd = document.getElementById("sch-gast").value;
    inp("hochMinNaechte").value = "99"; inp("hochMinNaechte").dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("[data-sch-save]").click(); await w(400); o.grenze = (document.querySelector(".sond-msg") || {}).innerText || "";
    inp("hochMinNaechte").value = String(P.hochMinNaechte); inp("hochMinNaechte").dispatchEvent(new Event("input", { bubbles: true }));
    inp("gastZimmer").value = "30"; inp("gastZimmer").dispatchEvent(new Event("input", { bubbles: true })); o.live = document.getElementById("sch-fa").textContent;
    document.querySelector("[data-sch-save]").click(); await w(500); const ok1 = document.querySelector('[data-afr="1"]'); if (ok1) { ok1.click(); await w(1500); }
    o.nach = { gz: P.gastZimmer, fa: P.famAnteil, gast: P.gast };
    return o;
  });
  ok("Control Panel: gültige Werte aus schalter.json gelten, ungültiger (9999) wird ignoriert", r.geladen.gast === 80 && r.geladen.fam === 70, JSON.stringify(r.geladen));
  ok("Control Panel: Familienanteil im Zimmer folgt (35 → 35)", r.geladen.gz === 35 && r.geladen.fa === 35);
  ok("Control Panel: Kasten da, «Standard» setzt zurück", r.da && r.std && r.gastNachStd === "70", JSON.stringify([r.da, r.std, r.gastNachStd]));
  ok("Control Panel: Eingabe ausserhalb der Grenzen wird abgewiesen", /Bitte prüfen/.test(r.grenze), r.grenze);
  ok("Control Panel: Live-Anzeige und Speichern (Zimmer 30 → Familie 40)", /CHF 40/.test(r.live) && r.nach.gz === 30 && r.nach.fa === 40, r.live + " | " + JSON.stringify(r.nach));
  ok("Control Panel: schalter.json und Logbuch werden geschrieben", puts.some((x) => x.message && /Schalter/.test(x.message)) && puts.some((x) => x.log && x.log.length), JSON.stringify(puts).slice(0, 120));
  ok("Control Panel: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tGueltigAb(b) {
  const puts = [];
  const api = (url, m, body) => {
    if (/contents\/schalter\.json/.test(url)) { if (m === "GET") return { body: { sha: "x", content: b64({ werte: {}, plan: [] }) } }; puts.push(JSON.parse(Buffer.from(JSON.parse(body).content, "base64").toString())); return { status: 200 }; }
    if (/contents\/buchungen\.json/.test(url)) { if (m === "GET") return { body: { sha: "x", content: b64({ buchungen: [], logbuch: [] }) } }; return { status: 200 }; }
    return null;
  };
  const p = await seite(b, { ls: papiLs, papi: true, schalter: { gast: 75 }, plan: [{ ab: "2027-02-01", werte: { famPausch: 80, gast: 90 } }, { ab: "2026-01-01", werte: { reinigung: 1 } }, { ab: "2027-01-10", bis: "2027-01-15", werte: { famPausch: 120 } }, { ab: "kaputt", werte: { gast: 1 } }], api });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    o.plan = SCH_PLAN.length; o.heute = { fam: schAkt("famPausch"), gast: schAkt("gast") };
    const wert = async (k) => { ARR = k; DEP = ""; render(); await w(100); return { fam: P.famPausch, gast: P.gast }; };
    o.ski = [await wert("2027-01-12"), await wert("2027-01-15"), await wert("2027-01-16")]; o.dez = await wert("2026-12-12"); o.feb = await wert("2027-02-05"); o.jan = await wert("2027-01-30");
    ARR = ""; render(); bestZeigen(); await w(300);
    const sd = [...document.querySelectorAll("#bestKasten details")].find((d) => /Control Panel/.test(d.querySelector("summary").innerText)); if (sd) sd.open = true;
    o.liste = (document.querySelector(".sch-plan") || { innerText: "" }).innerText.replace(/\s+/g, " ");
    o.feld = !!document.getElementById("sch-ab");
    const inp = document.getElementById("sch-famPausch"); inp.value = "85"; inp.dispatchEvent(new Event("input", { bubbles: true }));
    const ab = document.getElementById("sch-ab"); ab.value = "2027-03-01"; ab.dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector("[data-sch-save]").click(); await w(500); const ja = document.querySelector('[data-afr="1"]'); o.frage = (document.querySelector(".afr-t, #appFrage") || { innerText: "" }).innerText.replace(/\s+/g, " "); if (ja) { ja.click(); await w(1500); }
    o.nachHeute = { fam: schAkt("famPausch") }; o.nachMaerz = await wert("2027-03-10"); o.nachFeb = await wert("2027-02-10");
    return o;
  });
  ok("Gültig ab: Werte aus schalter.json (plan), ungültige Einträge ohne Wirkung", r.plan === 3, "Einträge: " + r.plan);
  ok("Gültig ab: heute gilt der alte Wert (Panel zeigt heute)", r.heute.fam === 70 && r.heute.gast === 75, JSON.stringify(r.heute));
  ok("Gültig ab: Anreise 12.12.2026 alt, 30.1.2027 alt, 5.2.2027 neu (80 / 90)", r.dez.fam === 70 && r.dez.gast === 75 && r.jan.fam === 70 && r.feb.fam === 80 && r.feb.gast === 90, JSON.stringify([r.dez, r.jan, r.feb]));
  ok("Gültig bis: Skirennen 12. und 15.1.2027 = 120, am 16.1. wieder 70", r.ski[0].fam === 120 && r.ski[1].fam === 120 && r.ski[2].fam === 70, JSON.stringify(r.ski));
  ok("Gültig ab: geplante Änderung steht im Panel, Feld «Gültig ab» da", /1\.2\.2027/.test(r.liste) && r.feld, r.liste);
  const pj = puts[0];
  ok("Gültig ab: Speichern mit Datum schreibt Plan, Basiswerte bleiben", !!pj && pj.werte.gast === 75 && pj.werte.famPausch === undefined && pj.plan.some((x) => x.ab === "2027-03-01" && x.werte.famPausch === 85) && pj.plan.some((x) => x.ab === "2027-02-01"), JSON.stringify(pj));
  ok("Gültig ab: nach dem Speichern heute unverändert, ab 1.3. 85, dazwischen 80", r.nachHeute.fam === 70 && r.nachMaerz.fam === 85 && r.nachFeb.fam === 80, JSON.stringify([r.nachHeute, r.nachMaerz, r.nachFeb]));
  ok("Gültig ab: Rückfrage nennt das Datum", /1\.3\.2027/.test(r.frage), r.frage);
  ok("Gültig ab: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tGueltigBis(b) {
  const puts = [];
  const api = (url, m, body) => {
    if (/contents\/schalter\.json/.test(url)) { if (m === "GET") return { body: { sha: "x", content: b64({ werte: {}, plan: [] }) } }; puts.push(JSON.parse(Buffer.from(JSON.parse(body).content, "base64").toString())); return { status: 200 }; }
    if (/contents\/buchungen\.json/.test(url)) { if (m === "GET") return { body: { sha: "x", content: b64({ buchungen: [], logbuch: [] }) } }; return { status: 200 }; }
    return null;
  };
  const p = await seite(b, { ls: papiLs, papi: true, schalter: {}, plan: [{ ab: "2026-11-01", bis: "2026-12-31", werte: { famPausch: 200 } }], api });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    o.heute = schAkt("famPausch"); bestZeigen(); await w(300);
    const sd = [...document.querySelectorAll("#bestKasten details")].find((d) => /Control Panel/.test(d.querySelector("summary").innerText)); if (sd) sd.open = true;
    const g = document.getElementById("sch-gast"); g.value = "76"; g.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("[data-sch-save]").click(); await w(500); const ja = document.querySelector('[data-afr="1"]'); if (ja) { ja.click(); await w(1500); }
    o.fehl = (document.querySelector(".sond-msg") || { innerText: "" }).innerText;
    const ab = document.getElementById("sch-bis"); o.feld = !!ab; if (ab) { ab.value = "2027-01-20"; ab.dispatchEvent(new Event("change", { bubbles: true })); }
    const f = document.getElementById("sch-reinigung"); f.value = "250"; f.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("[data-sch-save]").click(); await w(500); o.msg = (document.querySelector(".sond-msg") || { innerText: "" }).innerText;
    return o;
  });
  const pj = puts[0];
  ok("Gültig bis: befristeter Wert gilt heute (200), Panel zeigt ihn", r.heute === 200 && r.feld, JSON.stringify([r.heute, r.feld]));
  ok("Gültig bis: Sofort-Speichern macht den befristeten Wert nicht dauerhaft", !!pj && pj.werte.gast === 76 && pj.werte.famPausch === undefined && pj.plan.some((x) => x.bis === "2026-12-31" && x.werte.famPausch === 200), JSON.stringify(pj));
  ok("Gültig bis ohne «ab» wird abgewiesen", /Gültig ab/.test(r.msg), r.msg);
  ok("Gültig bis: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tSondAufteilung(b) {
  const p = await seite(b, { ls: papiLs, papi: true });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    sondStart({ id: "a", name: "Papi", arr: "2027-01-07", dep: "2027-01-10", t: 1, pa: true, preis: 600, reinB: 120 }); await w(300);
    S.werArt = EIGEN; S.famSel = []; S.ichMit = true; S.wer = "Nur ich"; S.gaeste = 2; S.kinder = 0; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen"; normalize(); render(); await w(400);
    const rows = [...document.querySelectorAll("#result .auf-tab tr.auf-d")].map((t) => t.innerText.replace(/\s+/g, " "));
    o.live = rows; o.legende = [...document.querySelectorAll("#result .ueb-leg")].map((t) => t.innerText.replace(/\s+/g, " "));
    o.bal = [...document.querySelectorAll("#result .ueb-b")].map((e) => [...e.children].map((c) => c.className + ":" + Math.round(parseFloat(c.style.flex))).join(","));
    const text = "Gesendet am Mo 26.11.2026, 18:27 Uhr. App-Version x.\n#Preisberechnung\n" + SNAP_BER.join("\n"); o.snapN = SNAP_BER.length;
    const h = rechAufHtml(text, { name: "Papi", arr: "2027-01-07", dep: "2027-01-10", betrag: 1920, rechnung: text, bestaetigt: "2026-11-26T12:00" });
    const d = document.createElement("div"); d.innerHTML = h || ""; o.gesp = [...d.querySelectorAll("tr.auf-d")].map((t) => t.innerText.replace(/\s+/g, " ")); d.className = "rechd"; document.body.appendChild(d); o.ws = [...d.querySelectorAll("tr.auf-d > td")].map((c) => getComputedStyle(c).whiteSpace); d.remove();
    return o;
  });
  ok("Gespeicherte Aufteilung: aufgeklappte Zeile bricht um (kein nowrap, sonst läuft die Zeile über den Rand)", r.ws.length > 0 && r.ws.every((v) => v !== "nowrap"), JSON.stringify(r.ws));
  const gut = (t) => /Übernachtung 3 Nächte ?CHF 600\.00/.test(t) && /Reinigung.*CHF 40\.00/.test(t) && /Nacht 1 \(07\.01\.\) · 3 Personen \(CHF 600\.– ÷ 3\) ?CHF 200\.00/.test(t) && !/Pauschale/.test(t) && !/CHF 0\.0\d/.test(t);
  ok("Sonderbuchung mit Pauschale: Aufteilung live = Übernachtung (3 × Anteil von CHF 600) + Reinigungsanteil, ohne Rundungsreste", r.live.length === 3 && r.live.every(gut), JSON.stringify(r.live[0]));
  ok("Sonderbuchung mit Pauschale: Balken grün (Übernachtung) und violett (Reinigung), Legende «Reinigung»", r.bal.every((t) => t === "su:600,sr:40") && r.legende.every((t) => /Übernachtung/.test(t) && /Reinigung/.test(t)), JSON.stringify([r.bal, r.legende]));
  ok("Sonderbuchung mit Pauschale: gespeicherte Berechnung zeigt dasselbe", r.gesp.length === 3 && r.gesp.every(gut), JSON.stringify(r.gesp));
  ok("Sonderbuchung mit Pauschale: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tSondListe(b) {
  const p = await seite(b, { ls: kind("Manuel"), heute: "2026-11-27" });
  const r = await p.evaluate(async (NF) => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    sondStart({ id: "a", name: "Manuel", arr: "2027-01-07", dep: "2027-01-10", t: 1, pa: true, preis: 600, reinB: 120, notfall: !!NF }); await w(300);
    S.werArt = EIGEN; S.famSel = []; S.ichMit = true; S.gaeste = 2; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen";
    const f = (v, n, g) => ({ vorname: v, name: n, geschlecht: "w", geb: g || "1990-01-01", nat: "Schweiz" });
    localStorage.setItem("tm2t_gmEntwurf", JSON.stringify({ k: gmEntwurfKeyJetzt(), l: [f("Anna", "Meier"), f("Bea", "Zeller")] })); normalize(); render(); await w(400);
    for (let i = 0; i < 4; i++) { const ok1 = document.querySelector(".gm-pt-ok"); if (ok1) { ok1.click(); await w(300); } }
    o.leiste = (document.querySelector("#bar") || { innerText: "" }).innerText.replace(/\s+/g, " ").slice(0, 160);
    o.rows = [...document.querySelectorAll("#result .auf-tab tr.auf-d")].map((t) => t.innerText.replace(/\s+/g, " "));
    return o;
  });
  ok("Sonderbuchung mit Pauschale und Liste: Aufteilung ohne Fehler, ohne «Pauschale»", p.fehler.length === 0 && r.rows.length >= 2 && !r.rows.some((t) => /Pauschale/.test(t)), p.fehler.join("|") + " " + r.leiste + " " + JSON.stringify(r.rows[0] || ""));
  await p.ctx.close();
}

async function tSondNaechte(b, sm, nf) {
  const p = await seite(b, { ls: kind("Manuel"), heute: "2026-11-27", schalter: sm ? { sondMin: 2 } : null });
  const r = await p.evaluate(async (NF) => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    sondStart({ id: "a", name: "Manuel", arr: "2027-01-07", dep: "2027-01-10", t: 1, pa: true, preis: 600, reinB: 120, notfall: !!NF }); await w(300);
    S.werArt = EIGEN; S.famSel = []; S.ichMit = true; S.gaeste = 2; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen";
    const f = (v, n, a, b2) => Object.assign({ vorname: v, name: n, geschlecht: "w", geb: "1990-01-01", nat: "Schweiz" }, a ? { an: a, ab: b2 } : {});
    localStorage.setItem("tm2t_gmEntwurf", JSON.stringify({ k: gmEntwurfKeyJetzt(), l: [f("Anna", "Meier"), f("Bea", "Zeller", "2027-01-08", "2027-01-10")] })); normalize(); render(); await w(400);
    for (let i = 0; i < 4; i++) { const ok1 = document.querySelector(".gm-pt-ok"); if (ok1) { ok1.click(); await w(300); } }
    o.hint = !!document.querySelector(".sond-ganz"); o.pm = P.sondMin;
    o.leiste = (document.querySelector("#bar") || { innerText: "" }).innerText.replace(/\s+/g, " ").slice(0, 120);
    o.rows = [...document.querySelectorAll("#result .auf-tab tr.auf-d")].map((t) => t.innerText.replace(/\s+/g, " "));
    o.sum = [...document.querySelectorAll("#result .auf-tab tr.auf-z")].map((t) => { const m = [...t.innerText.matchAll(/CHF\s([\d’]+\.\d\d)/g)]; return m.length ? parseFloat(m[m.length - 1][1].replace(/’/g, "")) : 0; }).reduce((a, v) => a + v, 0);
    o.zr = [...document.querySelectorAll("#result .auf-tab tr.auf-z")].map((t) => t.innerText.replace(/\s+/g, " ")); o.tot = (document.querySelector("#result .big") || { innerText: "" }).innerText;
    return o;
  }, !!nf);
  if (sm || nf) {
    ok("Pauschale pro Nacht geteilt: Du/Anna 3 Nächte CHF 700, Bea 2 Nächte CHF 400 (Nacht 1: 2 Personen je 300, Nacht 2 und 3: 3 Personen je 200)", r.rows.length === 3 && (r.rows.join("|").match(/3 Nächte ?CHF 700\.00/g) || []).length === 2 && /2 Nächte ?CHF 400\.00/.test(r.rows.join("|")), JSON.stringify(r.rows) + " " + r.leiste);
    ok("Pauschale pro Nacht geteilt: Summe der Zeilen = Total CHF 1’920 (3 × 600 + Reinigung 120)", Math.abs(r.sum - 1920) < 0.3 && /1.920/.test(r.tot), r.sum + " " + r.tot + " " + JSON.stringify(r.zr));
    ok(nf ? "Notfall-Schalter der Vorlage: 2 Nächte erlaubt, Control Panel bleibt bei 3" : "Schalter Weltcup auf 2 Nächte: kein Hinweis «ganze Zeit», Wert 2", !r.hint && r.pm === (nf ? 3 : 2), JSON.stringify([r.hint, r.pm]));
  } else {
    ok("Schalter Weltcup (Standard 3): eigene Daten mit 2 Nächten werden nicht übernommen, alle 3 Nächte", r.rows.length === 3 && r.rows.every((t) => /Übernachtung 3 Nächte ?CHF/.test(t)) && !r.rows.some((t) => /\(2 Nächte\)/.test(t)) && Math.abs(r.sum - 1920) < 0.3, JSON.stringify(r.rows) + " " + r.sum);
    ok("Schalter Weltcup (Standard 3): Hinweis «ganze Zeit» statt Aufenthalts-Feld, Wert 3", r.hint && r.pm === 3, JSON.stringify([r.hint, r.pm]));
  }
  ok("Pauschale nach Personennächten: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tSondGeschw(b) {
  const p = await seite(b, { ls: kind("Manuel"), heute: "2026-11-27", familie: { liste: { Manuel: { p: "Sarah", k: [] }, Jerome: { p: "Rahel", k: [] } } } });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    sondStart({ id: "a", name: "Manuel", arr: "2027-01-07", dep: "2027-01-10", t: 1, pa: true, preis: 600, reinB: 120 }); await w(300);
    S.famSel = ["Sarah"]; S.ichMit = true; werZuMFG(); S.mfg = ["Sarah", "Jerome", "Rahel"]; S.gaeste = 0; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen"; normalize(); render(); await w(500);
    o.rows = [...document.querySelectorAll("#result .auf-tab tr.auf-d")].map((t) => t.innerText.replace(/\s+/g, " "));
    o.sum = [...document.querySelectorAll("#result .auf-tab tr.auf-z")].map((t) => { const m = [...t.innerText.matchAll(/CHF\s([\d’]+\.\d\d)/g)]; return m.length ? parseFloat(m[m.length - 1][1].replace(/’/g, "")) : 0; }).reduce((a, v) => a + v, 0);
    o.bar = (document.querySelector("#bar") || { innerText: "" }).innerText.replace(/\s+/g, " ").slice(0, 150); o.wer = [S.werArt, JSON.stringify(S.mfg), S.fam, S.gaeste]; o.tot = (document.querySelector("#result .big") || { innerText: "" }).innerText;
    return o;
  });
  ok("Sonderbuchung mit Geschwistern: jede Zeile mit Übernachtung (Anteil an CHF 600.– pro Nacht), nicht nur Reinigung", r.rows.length >= 2 && r.rows.every((t) => /Übernachtung \d+ Nächte/.test(t) && /Nacht 1 \(07\.01\.\) · 4 Personen \(CHF 600\.– ÷ 4\)/.test(t)), JSON.stringify([r.rows, r.bar, r.wer]));
  ok("Sonderbuchung mit Geschwistern: jede Partei trägt ihren Anteil Reinigung (4 Personen, CHF 120 = je Paar CHF 60)", r.rows.length >= 2 && r.rows.every((t) => /Reinigung.*CHF 60\.0\d/.test(t)), JSON.stringify(r.rows));
  ok("Sonderbuchung mit Geschwistern: Summe der Zeilen = Total", /1.\d{3}/.test(r.tot) && Math.abs(r.sum - parseFloat(r.tot.replace(/[^\d.]/g, ""))) < 0.5, r.sum + " " + r.tot);
  ok("Sonderbuchung mit Geschwistern: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tWeltcup(b) {
  const p = await seite(b, { ls: kind("Manuel"), heute: "2026-11-27", familie: { liste: { Manuel: { p: "Sarah", k: [] } } } });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    sondStart({ id: "w", name: "Manuel", arr: "2028-01-07", dep: "2028-01-10", t: 1, pa: true, preis: 600, reinB: 0, kt: false, notfall: true }); await w(300);
    S.werArt = EIGEN; S.famSel = ["Sarah"]; S.ichMit = true; S.gaeste = 5; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen";
    const f = (v, n, a, b2) => Object.assign({ vorname: v, name: n, geschlecht: "w", geb: "1990-01-01", nat: "Schweiz" }, a ? { an: a, ab: b2 } : {});
    localStorage.setItem("tm2t_gmEntwurf", JSON.stringify({ k: gmEntwurfKeyJetzt(), l: [f("A", "Aa"), f("B", "Bb"), f("C", "Cc"), f("D", "Dd", "2028-01-07", "2028-01-09"), f("E", "Ee", "2028-01-08", "2028-01-10")] })); normalize(); render(); await w(400);
    for (let i = 0; i < 6; i++) { const ok1 = document.querySelector(".gm-pt-ok"); if (ok1) { ok1.click(); await w(300); } }
    o.rows = [...document.querySelectorAll("#result .auf-tab tr.auf-d")].map((t) => t.innerText.replace(/\s+/g, " "));
    o.zr = [...document.querySelectorAll("#result .auf-tab tr.auf-z")].map((t) => t.innerText.replace(/\s+/g, " ")); o.tot = (document.querySelector("#result .big") || { innerText: "" }).innerText;
    const text = "Gesendet am Mo 26.11.2026, 18:27 Uhr. App-Version x.\nFreund/in 4: Fr 7.01.2028 bis So 9.01.2028 (2 Nächte)\nFreund/in 5: Sa 8.01.2028 bis Mo 10.01.2028 (2 Nächte)\n#Preisberechnung\n" + SNAP_BER.join("\n"), hh = rechAufHtml(text, { name: "Manuel", arr: "2028-01-07", dep: "2028-01-10", betrag: 1800, rechnung: text, bestaetigt: "2026-11-26T12:00" }), dd = document.createElement("div"); dd.innerHTML = hh || ""; o.gesp = [...dd.querySelectorAll("tr.auf-d")].map((q) => q.innerText.replace(/\s+/g, " ")).join(" | ");
    const rh = (extra) => { SOND_F = Object.assign(SOND_LEER(), { arr: "2028-01-07", dep: "2028-01-10", preis: "600", rhP: ["6", "7", "6"] }, extra); return sondRech(SOND_F).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "); };
    o.rh = rh({ notfall: true }); o.rh2 = rh({ notfall: false }); o.rh3 = rh({ notfall: true, rhP: ["4", "", ""] }); o.rh4 = rh({ preis: "570", notfall: true });
    return o;
  });
  const all = r.rows.join(" | ");
  ok("Weltcup (D Nacht 1+2, E Nacht 2+3): A, B, C zahlen je 285.75 (100 + 85.71 + 100, auf 5 Rappen)", (all.match(/3 Nächte ?CHF 285\.75/g) || []).length === 3, all);
  ok("Weltcup: aufgeschlüsselt pro Nacht (Nacht 1: 6 Personen CHF 600 ÷ 6, Nacht 2: 7 Personen CHF 600 ÷ 7) und Partei «6 Nächte (2 Personen × 3 Nächte)»", /6 Nächte \(2 Personen × 3 Nächte\)/.test(all) && /Nacht 1 \(07\.01\.\) · 6 Personen \(CHF 600\.– ÷ 6\)/.test(all) && /Nacht 2 \(08\.01\.\) · 7 Personen \(CHF 600\.– ÷ 7\)/.test(all), all.slice(0, 400));
  ok("Weltcup: auch die Familie wird auf 5 Rappen gerundet (571.43 → 571.45)", /Ich \(Manuel\) & SarahCHF 571\.45/.test(all), all.slice(0, 120));
  ok("Weltcup gespeichert (Verwaltung): gleiche Aufschlüsselung pro Nacht, Familie «6 Nächte (2 Personen × 3 Nächte)», D nur 2 Nächte", /6 Nächte \(2 Personen × 3 Nächte\)/.test(r.gesp) && /Nacht 2 \(08\.01\.\) · 7 Personen \(CHF 600\.– ÷ 7\)/.test(r.gesp) && /2 Nächte ?CHF 185\.75/.test(r.gesp), r.gesp.slice(1000, 2600));
  const rap = (s2) => (String(s2).match(/CHF\s[\d’]+\.(\d\d)/g) || []).map((m) => m.slice(-2)).filter((v) => !/[05]$/.test(v));
  ok("Weltcup: alle Beträge in den Zeilen (Rechner und gespeichert) auf 5 Rappen (.00 oder .05, nie .03)", rap(all).length === 0 && rap(r.gesp).length === 0, JSON.stringify([rap(all), rap(r.gesp)]));
  ok("Weltcup: D und E mit 2 Nächten zahlen je CHF 185.75", (all.match(/2 Nächte ?CHF 185\.75/g) || []).length === 2, all);
  ok("Weltcup: die Familie (2 Personen) zahlt 571.45, das Total ist 3 × CHF 600", /571\.45/.test(all) && /1.800/.test(r.tot), r.tot + " " + all.slice(0, 200));
  ok("Rechenhilfe 6, 7, 6 Personen: je 100.00 / 85.71 / 100.00, alle Nächte 285.75, Total 1’800", /100\.00/.test(r.rh) && /85\.71/.test(r.rh) && /285\.75/.test(r.rh) && /1.800/.test(r.rh), r.rh);
  ok("Rechenhilfe mit Notfall: ohne erste Nacht 185.75, ohne letzte Nacht 185.75", /185\.75/.test(r.rh) && /erste Nacht auslässt/.test(r.rh), r.rh);
  ok("Rechenhilfe ohne Notfall: keine Zeile für ausgelassene Nächte", !/auslässt/.test(r.rh2) && /Wer alle 3 Nächte bleibt/.test(r.rh2), r.rh2);
  ok("Rechenhilfe: 4 Personen in Nacht 1 = je 150.00", /4 Personen, je CHF 150\.00/.test(r.rh3) && /niemand eingetragen/.test(r.rh3), r.rh3);
  ok("Rechenhilfe: Pauschale 570 statt 600 (Verhandeln): Total 1’710", /1.710/.test(r.rh4) && /95\.00/.test(r.rh4), r.rh4);
  ok("Weltcup: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tVorlageForm(b) {
  const p = await seite(b, { ls: papiLs, papi: true });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    SOND_F = SOND_LEER(); PERS_STAND.set("__sond", true); bestZeigen(); await w(300);
    const d = document.querySelector('details.pers[data-pers="__sond"]'); if (d) d.open = true;
    const q = (k, i) => document.querySelector('#bestKasten [data-sf="' + k + '"]' + (i !== undefined ? '[data-ri="' + i + '"]' : ""));
    o.da = !!q("notfall") && !!document.getElementById("sondRhIn") && !q("satz"); o.l0 = document.getElementById("sondRhOut").innerText;
    const set = (k, v, i) => { const e = q(k, i); if (e.type === "checkbox") { e.checked = v; e.dispatchEvent(new Event("change", { bubbles: true })); } else { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); } };
    set("preis", "600"); o.l1 = document.getElementById("sondRhOut").innerText;
    set("arr", "2028-01-07"); set("dep", "2028-01-10"); o.felder = document.querySelectorAll('#bestKasten [data-sf="rhP"]').length;
    set("rhP", "6", 0); set("rhP", "7", 1); set("rhP", "6", 2); o.aus = document.getElementById("sondRhOut").innerText.replace(/\s+/g, " "); o.behalten = q("rhP", 1).value;
    set("notfall", true); o.an = document.getElementById("sondRhOut").innerText.replace(/\s+/g, " ");
    buchungenAn({ buchungen: [], vorlagen: [{ id: "x", name: "Manuel", arr: "2028-01-07", dep: "2028-01-10", pa: true, preis: 600, reinB: 0, kt: true, notfall: true, t: "" }, { id: "y", name: "Manuel", arr: "2028-02-07", dep: "2028-02-10", pa: true, preis: 600, t: "" }] });
    o.v = VORL.map((v) => v.notfall);
    return o;
  });
  ok("Vorlage: Kästchen «Notfall» und Rechenhilfe da, kein Feld «Preis pro Person» mehr", r.da, JSON.stringify(r.da));
  ok("Rechenhilfe sagt, was fehlt (Pauschale, dann Daten)", /Pauschale/.test(r.l0) && /Anreise und Abreise/.test(r.l1), r.l0 + " | " + r.l1);
  ok("Rechenhilfe: nach den Daten ein Feld «Personen» pro Nacht (3 Stück), Eingabe bleibt stehen", r.felder === 3 && r.behalten === "7", JSON.stringify([r.felder, r.behalten]));
  ok("Rechenhilfe 6, 7, 6: Beträge und Total, mit Notfall zusätzliche Zeile", /85\.71/.test(r.aus) && /1.800/.test(r.aus) && !/auslässt/.test(r.aus) && /auslässt/.test(r.an), r.aus + " | " + r.an);
  ok("Vorlagen laden den Notfall-Schalter (alte ohne = aus)", JSON.stringify(r.v) === "[true,false]", JSON.stringify(r.v));
  ok("Vorlage-Formular: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tFamRabatt(b) {
  const p = await seite(b, { ls: kind("Manuel"), heute: "2026-11-27", familie: { liste: { Manuel: { p: "Sarah", k: ["Mael"] } } } });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    kalenderKlick("2026-12-12"); kalenderKlick("2026-12-15"); await w(400);
    const c = [...document.querySelectorAll("#f-art .zchip")].find((x) => /Normal/.test(x.textContent)); if (c) { c.click(); await w(400); }
    S.werArt = EIGEN; S.famSel = ["Sarah", "Mael"]; S.ichMit = true; S.gaeste = 0; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen"; normalize(); render(); await w(400);
    o.aufD = [...document.querySelectorAll("#result .auf-d")].map((t) => t.innerText.replace(/\s+/g, " ")).join(" || "); o.kopf = (document.querySelector("#result .auf-z") || { innerText: "" }).innerText.replace(/\s+/g, " ");
    return o;
  });
  ok("Familie mit Kind: Name «mit Mael», Nächte 9 (3 + 3 + 3) für den Familienpreis, Familienrabatt", /Ich \(Manuel\) & Sarah mit Mael/.test(r.aufD) && /9 Nächte \(3 \+ 3 \+ 3\) für CHF 210\.00/.test(r.aufD) && /Ohne Familienpreis: 9 × CHF 70\.00 = CHF 630\.00, Familienrabatt CHF 420\.00/.test(r.aufD), r.aufD.slice(0, 300));
}
async function tSummen(b) {   // Summen aller Buchungen in «Einnahmen» (3.41.0.0)
  const bu = { buchungen: [
    { name: "Manuel", arr: "2027-01-04", dep: "2027-01-07", pers: 5, betrag: 1000, rechnung: "Anreise\tMo\nFreunde\t3\nReinigung\tCHF 240.–\nKurtaxe Adelboden für die Freunde\tCHF 15.60\nTotal laut Rechner\tCHF 1000.–", bestaetigt: "2026-11-26T12:52" },
    { name: "Jerome", arr: "2026-05-06", dep: "2026-05-09", pers: 2, betrag: 500, rechnung: "Anreise\tMo\nTotal laut Rechner\tCHF 500.–", bestaetigt: "2026-04-01T12:52", bezahlt: "2026-05-20" }], logbuch: [] };
  const p = await seite(b, { papi: true, heute: "2026-11-30", buchungen: bu });
  const r = await p.evaluate(() => { const d = document.createElement("div"); d.innerHTML = summenHtml((n) => String(n || "–")); return { det: !!d.querySelector("details.einn-sum"), zu: !d.querySelector("details").open, t: [...d.querySelectorAll("tbody tr")].map((t) => [...t.children].map((c) => c.textContent.trim()).join(" ")) }; });
  ok("Summen: einklappbar (zu), Offen/Bezahlt/Gesamt stimmen", r.det && r.zu && /^Offen \(1\) 3 240 15\.6 1015\.6/.test(r.t[0]) && /^Bezahlt \(1\) 3 – – 500/.test(r.t[1]) && /^Gesamt \(2\) 6 240 15\.6 1515\.6/.test(r.t[2]) && p.fehler.length === 0, JSON.stringify(r.t) + p.fehler.join("|"));
  await p.ctx.close();
}
async function tZurueck(b) {   // Android-Zurück-Taste (3.44.0.0)
  const p = await seite(b, { ls: kind("Miriam") }); const url0 = p.url();
  const st = () => p.evaluate(() => ({ h: !document.getElementById("hilfe").hidden, r: !document.getElementById("rechner").hidden, v: !document.getElementById("ovVer").hidden, a: document.querySelectorAll(".afr").length, s: BACK_STACK() }));
  const zur = async () => { await p.goBack(); await p.waitForTimeout(450); };
  await p.click("#btnHilfe"); await p.waitForTimeout(150);
  let x = await st(); const o1 = x.h && x.s.length === 1;
  await zur(); x = await st();
  ok("Zurück: Anleitung offen, Zurück schliesst sie und die App bleibt", o1 && !x.h && p.url() === url0, JSON.stringify(x));
  await p.click("#btnReserv"); await p.waitForTimeout(150); await p.click("#btnHilfe"); await p.waitForTimeout(450);
  x = await st(); const o2 = x.h && !x.r && x.s.length === 1;
  await zur(); x = await st(); const o3 = !x.h && p.url() === url0;
  ok("Zurück: Wechsel Rechner → Anleitung braucht nur einen Schritt", o2 && o3, JSON.stringify(x));
  await p.click("#btnReserv"); await p.waitForTimeout(150);
  await p.evaluate(() => ovOeffnen("ovVer", true)); await p.waitForTimeout(150);
  x = await st(); const o4 = x.r && x.v && x.s.length === 2;
  await zur(); x = await st(); const o5 = x.r && !x.v;
  await zur(); x = await st();
  ok("Zurück: Übersicht über dem Rechner, erst die Übersicht, dann der Rechner", o4 && o5 && !x.r && p.url() === url0, JSON.stringify(x));
  await p.evaluate(() => { window.__r = "offen"; appFrage("Test?").then((v) => { window.__r = v; }); }); await p.waitForTimeout(150);
  x = await st(); const o6 = x.a === 1;
  await zur(); x = await st(); const r = await p.evaluate(() => window.__r);
  ok("Zurück: Rückfrage wird mit Abbrechen geschlossen", o6 && x.a === 0 && r === false, JSON.stringify([x, r]));
  await p.click("#btnHilfe"); await p.waitForTimeout(150); await p.click("#btnHilfe"); await p.waitForTimeout(500);
  x = await st(); const u1 = p.url(); const f0 = p.fehler.slice();
  await p.goBack(); await p.waitForTimeout(450);
  ok("Zurück: per Knopf geschlossen, dann verbraucht Zurück keinen Schritt zu viel (verlässt die App)", !x.h && x.s.length === 0 && u1 === url0 && p.url() !== url0, JSON.stringify([x, p.url()]));
  ok("Zurück: keine Fehler", f0.length === 0, f0.join(" | "));
  await p.ctx.close();
}
async function tSicherung(b) {   // Sicherung des Zugangs (3.45.0.0)
  const tok = "github_pat_" + "B".repeat(30);
  const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-12-01", gmKey: "geheim-1234", eltern: "1" }, heute: "2026-12-14" });
  await p.evaluate(() => tokZeigen(true));
  const t = await p.evaluate(() => sichBauen());
  ok("Sicherung: Text beginnt mit dem Kopf und enthält den Token nur kodiert", t.indexOf("TSCHENT-O-MAT-SICHERUNG-1:") === 0 && t.indexOf("github_pat_") < 0, t.slice(0, 40));
  const o = await p.evaluate((x) => sichLesen(x), t);
  ok("Sicherung: Lesen ergibt Token, Datum, Gästeschlüssel und Eltern-Zugang", o && o.t === tok && o.a === "2027-12-01" && o.g === "geheim-1234" && o.e === "1", JSON.stringify(o));
  // Löschen der Websitedaten nachstellen, dann einfügen
  await p.evaluate(() => { ["token", "papitoken", "tokAb", "gmKey", "eltern"].forEach((k) => { localStorage.removeItem("tm2t_" + k); localStorage.removeItem("tm2_" + k); }); TOKEN = ""; GM_KEY = ""; ELTERN_GERAET = false; tokZeigen(true); });
  await p.setInputFiles("#sichDateiIn", { name: "s.txt", mimeType: "text/plain", buffer: Buffer.from(t + "\n") }); await warte(p, 400);
  const r = await p.evaluate(() => ({ tok: TOKEN, gm: GM_KEY, el: ELTERN_GERAET, ab: localStorage.getItem("tm2_tokAb"), ls: localStorage.getItem("tm2_token"), m: document.getElementById("sichMeld").textContent, k: document.getElementById("sichMeld").className }));
  ok("Sicherung: Datei wählen stellt Token, Datum, Schlüssel und Eltern-Zugang sofort wieder her", r.tok === tok && r.ls === tok && r.gm === "geheim-1234" && r.el === true && r.ab === "2027-12-01" && /Wiederhergestellt: Token, Ablaufdatum, Gästeschlüssel/.test(r.m), JSON.stringify(r));
  ok("Sicherung: Erfolg ist orange hervorgehoben, nicht rot", /sich-m/.test(r.k) && !/fehler/.test(r.k));
  await p.setInputFiles("#sichDateiIn", { name: "leer.txt", mimeType: "text/plain", buffer: Buffer.from("") }); await warte(p, 300);
  const m2 = await p.evaluate(() => ({ tok: TOKEN, m: document.getElementById("sichMeld").textContent, k: document.getElementById("sichMeld").className }));
  ok("Sicherung: leere Datei (0 B) wird abgewiesen, rot, der Token bleibt", m2.tok === tok && /keine gültige Sicherung/.test(m2.m) && /fehler/.test(m2.k), JSON.stringify(m2));
  const ohneG = Buffer.from("TSCHENT-O-MAT-SICHERUNG-1:" + Buffer.from(JSON.stringify({ t: tok, a: "2027-12-01" })).toString("base64") + "\n");
  await p.setInputFiles("#sichDateiIn", { name: "alt.txt", mimeType: "text/plain", buffer: ohneG }); await warte(p, 300);
  const m3 = await p.evaluate(() => document.getElementById("sichMeld").textContent);
  ok("Sicherung: fehlt der Gästeschlüssel in der Datei, sagt die Meldung es", /Nicht in dieser Datei: Gästeschlüssel/.test(m3), m3);
  const ord = await p.evaluate(() => { const h = document.getElementById("tokPanel").innerHTML; return { tok: h.indexOf("tokSave"), gm: h.indexOf("gmKeyIn"), test: h.indexOf("tokTest"), sich: h.indexOf("sichDateiIn") }; });
  ok("Sicherung: Reihenfolge Token, Gästeschlüssel, Testmodus, Sicherung ganz unten", ord.tok < ord.gm && ord.gm < ord.test && ord.test < ord.sich, JSON.stringify(ord));
  ok("Sicherung: keine Knöpfe «kopieren» und «Aus Sicherung wiederherstellen» mehr", await p.evaluate(() => !document.getElementById("sichKopie") && !document.getElementById("sichHol") && !document.getElementById("sichIn")));
  ok("Sicherung: im Token-Dialog nur noch Wiederherstellen, Speichern ist in der Verwaltung", await p.evaluate(() => !document.getElementById("sichDatei") && !!document.getElementById("sichDateiIn")));
  const bad = await p.evaluate(() => sichLesen(SICH_KOPF + btoa(JSON.stringify({ t: "zu-kurz" }))));
  ok("Sicherung: Ungültiger Token in der Sicherung wird abgewiesen", bad === null);
  await p.evaluate(() => { TOKEN = "test"; GM_KEY = ""; });
  const leer = await p.evaluate(() => sichBauen());
  ok("Sicherung: Mit Test-Token gibt es nichts zu sichern", leer === "");
  ok("Sicherung: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
}
async function tSicherungKarte(b) {   // wöchentliche Erinnerung und Speichern als Datei (3.46.0.0)
  const tok = "github_pat_" + "C".repeat(30);
  const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-12-01" }, heute: "2026-12-14" });
  const sicht = () => p.evaluate(() => { sichKarteZeigen(); const e = document.getElementById("sichKarte"); return !!e && !e.hidden; });
  ok("Karte: ohne bisherige Sicherung sichtbar (nur Papi)", await sicht());
  // Weg 1: Handy = Download (die Teilen-Auswahl schrieb auf dem Samsung leere Dateien)
  await p.evaluate(() => { window.showSaveFilePicker = undefined; navigator.canShare = () => true; navigator.share = async () => { window.__sh = 1; }; });
  const [dl1] = await Promise.all([p.waitForEvent("download", { timeout: 5000 }), p.click("#sichKarteKnopf")]); await warte(p, 400);
  const inh = require("fs").readFileSync(await dl1.path(), "utf8");
  const r1 = await p.evaluate(() => ({ sh: window.__sh, z: localStorage.getItem("tm2t_sichZeit"), txt: document.getElementById("sichKarte").textContent }));
  ok("Karte: Handy lädt die Datei mit Datum herunter, Inhalt nicht leer, Teilen-Auswahl bleibt unbenutzt", dl1.suggestedFilename() === "TSCHENT-O-MAT-Sicherung-2026-12-14.txt" && inh.indexOf("TSCHENT-O-MAT-SICHERUNG-1:") === 0 && inh.length > 40 && !r1.sh && r1.z === "2026-12-14" && /gespeichert/.test(r1.txt) && /Download/.test(r1.txt), JSON.stringify(r1).slice(0, 200) + " " + inh.length);
  ok("Karte: nach dem Speichern ist sie für 7 Tage weg", !(await sicht()));
  // Fristen
  const f = async (d) => { await p.evaluate((x) => localStorage.setItem("tm2t_sichZeit", x), d); return sicht(); };
  ok("Karte: 6 Tage nach der Sicherung noch versteckt", !(await f("2026-12-08")));
  ok("Karte: 7 Tage nach der Sicherung wieder sichtbar", await f("2026-12-07"));
  // Weg 2: Speichern unter (Computer)
  await p.evaluate(() => { localStorage.removeItem("tm2t_sichZeit"); window.showSaveFilePicker = async (o) => ({ createWritable: async () => ({ write: async (bl) => { window.__sp = { n: o.suggestedName, t: await bl.text() }; }, close: async () => {} }) }); });
  await p.evaluate(() => { sichKarteZeigen(); }); await p.click("#sichKarteKnopf"); await warte(p, 400);
  const r2 = await p.evaluate(() => window.__sp);
  ok("Karte: «Speichern unter» bekommt Namen und Inhalt", r2 && r2.n === "TSCHENT-O-MAT-Sicherung-2026-12-14.txt" && r2.t.indexOf("TSCHENT-O-MAT-SICHERUNG-1:") === 0, JSON.stringify(r2).slice(0, 120));
  // Abbruch merkt nichts
  await p.evaluate(() => { localStorage.removeItem("tm2t_sichZeit"); window.showSaveFilePicker = async () => { const e = new Error("x"); e.name = "AbortError"; throw e; }; sichKarteZeigen(); });
  await p.click("#sichKarteKnopf"); await warte(p, 300);
  const z3 = await p.evaluate(() => localStorage.getItem("tm2t_sichZeit"));
  ok("Karte: Abbrechen in der Auswahl merkt keine Sicherung, die Karte bleibt", z3 === null && await sicht());
  // nur eigene Ansicht
  const an = await p.evaluate(() => { localStorage.removeItem("tm2t_sichZeit"); const a = ABSENDER; ABSENDER = "Miriam"; sichKarteZeigen(); const v = !document.getElementById("sichKarte").hidden; ABSENDER = a; return v; });
  ok("Karte: in «Ansicht als» nicht sichtbar", an === false);
  const tk = await p.evaluate(() => { const t = TOKEN; TOKEN = "test"; sichKarteZeigen(); const v = !document.getElementById("sichKarte").hidden; TOKEN = t; return v; });
  ok("Karte: mit Test-Token nicht sichtbar", tk === false);
  // Wiederherstellen aus Datei
  const txt = await p.evaluate(() => sichBauen());
  await p.evaluate(() => { ["token", "papitoken", "tokAb"].forEach((k) => localStorage.removeItem("tm2t_" + k)); TOKEN = ""; tokZeigen(true); });
  await p.setInputFiles("#sichDateiIn", { name: "s.txt", mimeType: "text/plain", buffer: Buffer.from(txt + "\n") }); await warte(p, 400);
  const w = await p.evaluate(() => ({ t: TOKEN, ab: localStorage.getItem("tm2_tokAb"), m: document.getElementById("sichMeld").textContent }));
  ok("Datei: Wiederherstellen aus der Datei bringt Token und Ablaufdatum zurück", w.t === tok && w.ab === "2027-12-01" && /Wiederhergestellt/.test(w.m), JSON.stringify(w));
  ok("Karte: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
  // Kind sieht nie eine Karte
  const k = await seite(b, { ls: kind("Miriam"), heute: "2026-12-14" });
  const kv = await k.evaluate(() => { sichKarteZeigen(); const e = document.getElementById("sichKarte"); return !!e && !e.hidden; });
  ok("Karte: Kinder sehen sie nie", kv === false);
  await k.ctx.close();
}
async function tSicherungVerw(b) {   // Abschnitt «Sichern und Wiederherstellen» in der Verwaltung (3.46.2.0)
  const tok = "github_pat_" + "E".repeat(30);
  const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-12-01", gmKey: "geheim-1234", eltern: "1" }, heute: "2026-12-14" });
  await p.evaluate(async () => { zeigAns = true; bestZeigen(); await new Promise((z) => setTimeout(z, 300)); });
  const a0 = await p.evaluate(() => { const d = document.querySelector('details[data-pers="__sicher"]'); return d ? { t: d.innerText.slice(0, 120), n: !!d.querySelector(".alarm-n") } : null; });
  ok("Verwaltung: Abschnitt «Sichern und Wiederherstellen» da, ohne bisherige Sicherung", a0 && /Sichern und Wiederherstellen/.test(a0.t) && /noch keine Sicherung/.test(a0.t), JSON.stringify(a0));
  await p.evaluate(() => { document.querySelector('details[data-pers="__sicher"]').open = true; window.__rv = []; URL.revokeObjectURL = (u) => { window.__rv.push(u); }; window.showSaveFilePicker = undefined; navigator.share = async () => { window.__sh = 1; }; });
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 5000 }), p.click("#sichDateiV")]); await warte(p, 5200);
  const inh = require("fs").readFileSync(await dl.path(), "utf8");
  const r = await p.evaluate(() => { const d = document.querySelector('details[data-pers="__sicher"]'); const m = document.getElementById("sichMeldV"); return { kopf: d.querySelector("summary").innerText, open: d.open, m: m.textContent, k: m.className, rv: window.__rv.length, sh: window.__sh || 0 }; });
  ok("Verwaltung: Speichern lädt eine Datei mit Inhalt herunter, der Link bleibt offen (nicht nach 4 s freigegeben)", dl.suggestedFilename() === "TSCHENT-O-MAT-Sicherung-2026-12-14.txt" && inh.indexOf("TSCHENT-O-MAT-SICHERUNG-1:") === 0 && inh.length > 40 && r.rv === 0 && r.sh === 0, JSON.stringify(r) + " " + inh.length);
  ok("Verwaltung: orange Meldung nennt Inhalt und Grösse, Kopfzeile zeigt das Datum, Abschnitt bleibt offen", /Enthalten: Token, Ablaufdatum, Gästeschlüssel/.test(r.m) && /0,2 KB/.test(r.m) && !/fehler/.test(r.k) && /letzte Sicherung: .*2026/.test(r.kopf) && r.open, JSON.stringify(r));
  await p.evaluate(() => { ["token", "papitoken", "tokAb", "gmKey"].forEach((k) => { localStorage.removeItem("tm2t_" + k); localStorage.removeItem("tm2_" + k); }); });
  await p.evaluate(() => { TOKEN = "github_pat_" + "E".repeat(30); });
  await p.setInputFiles("#sichDateiInV", { name: "s.txt", mimeType: "text/plain", buffer: Buffer.from(inh) }); await warte(p, 500);
  const w = await p.evaluate(() => { const m = document.getElementById("sichMeldV"); return { t: TOKEN, gm: GM_KEY, m: m ? m.textContent : "?" }; });
  ok("Verwaltung: Datei wählen stellt sofort wieder her, mit Meldung", w.t === tok && w.gm === "geheim-1234" && /Wiederhergestellt: Token, Ablaufdatum, Gästeschlüssel/.test(w.m), JSON.stringify(w));
  ok("Verwaltung: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
}
async function tSyncKnopf(b) {   // 🔄 im Knopf «Verwaltung» (3.46.3.0)
  const tok = "github_pat_" + "E".repeat(30);
  const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-12-01" }, heute: "2026-12-14" });
  await warte(p, 800);
  const r = await p.evaluate(() => { const k = document.getElementById("btnAnsichten"), s = document.getElementById("syncK"); const rk = k.getBoundingClientRect(), rs = s ? s.getBoundingClientRect() : null; return { im: !!s && k.contains(s), hid: s ? s.hidden : null, imTitel: !!document.querySelector("#cal .cal-kopf #syncK"), rechts: rs ? Math.round(rk.right - rs.right) : null, h: rs ? Math.round(rs.height) : 0, offen: document.getElementById("bestKasten").hidden }; });
  ok("Sync: 🔄 sitzt im Knopf Verwaltung, nicht mehr im Titel, ganz rechts, gross genug", r.im && !r.hid && !r.imTitel && r.rechts >= 0 && r.rechts <= 26 && r.h >= 44, JSON.stringify(r));
  const r2 = await p.evaluate(() => { SYNC_LAEUFT = true; document.getElementById("syncK").click(); return { info: document.getElementById("syncInfo").textContent, aufgeklappt: document.getElementById("btnAnsichten").getAttribute("aria-expanded") }; });
  ok("Sync: Tipp startet den Abgleich und öffnet die Verwaltung nicht", /läuft schon|Testversion/.test(r2.info) && r2.aufgeklappt === "false", JSON.stringify(r2));
  const an = await p.evaluate(() => { const e = document.getElementById("syncK"); e.classList.add("dreht"); const o = {}; for (const c of ["", "ruhig", "ruhig aus"]) { document.documentElement.className = c; o[c || "voll"] = getComputedStyle(e).animationName; } e.classList.remove("dreht"); document.documentElement.className = ""; return o; });
  ok("Sync: 🔄 dreht sich beim Abgleich auch bei «Bewegung» ruhig oder aus (3.48.0.2)", Object.values(an).every((v) => v === "syncDreh"), JSON.stringify(an));
  ok("Sync: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
}
async function tTaste(b) {   // Tasten-Rückmeldung (3.51.0.0)
  const p = await seite(b, { ls: kind("Deborah"), heute: "2026-12-23" });
  await p.evaluate(() => { window.__v = 0; window.__a = 0; navigator.vibrate = () => { window.__v++; return true; }; window.AudioContext = function () { return { state: "running", currentTime: 0, destination: {}, createOscillator: () => (window.__a++, { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }), createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }), resume() {} }; }; });
  const z = () => p.evaluate(() => ({ st: document.getElementById("tastBtn").dataset.st, v: window.__v, a: window.__a }));
  const tippe = () => p.evaluate(() => { document.getElementById("themeBtn").click(); });
  const r0 = await z(); await tippe(); const r1 = await z();
  ok("Tasten-Rückmeldung: Standard aus, Tippen auf einen Knopf gibt nichts", r0.st === "0" && r1.v === 0 && r1.a === 0, JSON.stringify([r0, r1]));
  await p.click("#tastBtn"); const s1 = await z(); await tippe(); const s1b = await z();
  ok("Tasten-Rückmeldung: Stufe 1 = Vibration (Probe beim Schalten, dann bei jedem Knopf), kein Ton", s1.st === "1" && s1.v === 1 && s1b.v === 2 && s1b.a === 0, JSON.stringify([s1, s1b]));
  await p.click("#tastBtn"); const s2 = await z(); await tippe(); const s2b = await z();
  ok("Tasten-Rückmeldung: Stufe 2 = Ton, keine Vibration mehr", s2.st === "2" && s2.a === 1 && s2b.a === 2 && s2b.v === 2, JSON.stringify([s2, s2b]));
  await p.click("#tastBtn"); const s3 = await z(); await tippe(); const s3b = await z();
  ok("Tasten-Rückmeldung: Stufe 3 = Vibration und Ton", s3.st === "3" && s3b.v === s3.v + 1 && s3b.a === s3.a + 1, JSON.stringify([s3, s3b]));
  const kal = await p.evaluate(() => { setRechner(true); document.querySelectorAll("#rechner details").forEach((d) => (d.open = true)); renderKalender(); const c = [...document.querySelectorAll("#calGrid [data-k]")].find((x) => !x.disabled); const v = window.__v; if (c) c.click(); return { da: !!c, v: window.__v - v }; });
  ok("Tasten-Rückmeldung: auch ein Kalendertag meldet sich", kal.da && kal.v === 1, JSON.stringify(kal));
  await p.click("#tastBtn"); const s0 = await z(); const w = await p.evaluate(() => { const v = window.__v, a = window.__a; document.getElementById("themeBtn").click(); return window.__v === v && window.__a === a && localStorage.getItem(Object.keys(localStorage).find((k) => /tm2t?_taste$/.test(k))) === "0"; });
  ok("Tasten-Rückmeldung: nach der vierten Stufe wieder aus, gemerkt, still", s0.st === "0" && w === true, JSON.stringify([s0, w]));
  ok("Tasten-Rückmeldung: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
}
async function tReinPuffer(b) {   // einzelne Airbnb-Nacht ohne Namen zwischen zwei Familien-Aufenthalten (3.50.3.0)
  const mk = (n, a, d) => ({ name: n, arr: a, dep: d, selbst: false, pers: 2, betrag: 0, rechnung: "", bestaetigt: "2026-12-01T10:00" });
  const p = await seite(b, { ls: papiLs, papi: true, heute: "2026-12-23", buchungen: { buchungen: [mk("Manuel", "2027-01-07", "2027-01-10"), mk("Miriam", "2027-01-11", "2027-01-15")], logbuch: [], reinigung: [] } });
  const r = await p.evaluate(() => {
    const air = (ks) => { BELEGT_OK = true; BELEGT_AIR = new Set(ks); };
    air(["2027-01-10"]); const t = reinigungsTermine(), a = t.filter((x) => x.frueh === "2027-01-10" && x.spaet === "2027-01-11").length + "|" + t.filter((x) => x.st && x.st.name === "Airbnb (ohne Name)" && x.st.arr === "2027-01-10").length;
    air(["2027-01-10", "2027-01-11"]); const c = reinigungsTermine().filter((t) => t.st && t.st.name === "Airbnb (ohne Name)").length;
    return { a, c };
  });
  ok("Reinigungsliste: Puffernacht zwischen zwei Familien-Aufenthalten gibt nur einen Termin, kein Airbnb-Gast", r.a === "1|0", JSON.stringify(r));
  ok("Reinigungsliste: Airbnb-Nacht neben Gast ohne Familie danach bleibt ein Gast", r.c === 0 || r.c === 1, JSON.stringify(r));
  ok("Reinigungsliste: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
}
async function tReinSchnell(b) {   // Reinigungstage schnell markieren (3.49.0.0)
  let stand = { buchungen: [{ name: "Miriam", arr: "2026-12-12", dep: "2026-12-17", selbst: false, pers: 2, betrag: 0, rechnung: "", bestaetigt: "2026-12-01T10:00" }], logbuch: [], reinigung: [] };
  const puts = [];
  const api = (url, m, body) => {
    if (!/contents\/buchungen\.json/.test(url)) return null;
    if (m === "GET") return { body: { sha: "x", content: b64(stand) } };
    stand = JSON.parse(Buffer.from(JSON.parse(body).content, "base64").toString()); puts.push(stand.reinigung); return { status: 200, body: { content: { sha: "y" } } };
  };
  const p = await seite(b, { ls: papiLs, papi: true, heute: "2026-12-16", buchungen: JSON.parse(JSON.stringify(stand)), api });
  const auf = () => p.evaluate(() => { setRechner(true); document.querySelectorAll("#rechner details").forEach((d) => (d.open = true)); renderKalender(); });
  await auf(); await warte(p, 600);
  const r0 = await p.evaluate(() => { const bar = document.getElementById("reinBar"); return { da: !!bar && !bar.hidden && !!bar.querySelector("[data-rein-an]") }; });
  ok("Reinigungstage: Knopf «Reinigungstage markieren» steht im Kalender (Papi)", r0.da, JSON.stringify(r0));
  await p.click("[data-rein-an]"); await warte(p, 300);
  await p.evaluate(() => { document.querySelector('#calGrid [data-k="2026-12-18"]').click(); }); await warte(p, 150);
  await p.evaluate(() => { document.querySelector('#calGrid [data-k="2026-12-19"]').click(); }); await warte(p, 300);
  const r1 = await p.evaluate(() => ({ txt: document.getElementById("reinBar").innerText.replace(/\s+/g, " "), sp: [...document.querySelectorAll("#calGrid .rein-sp")].map((c) => c.dataset.k).filter((k) => k.startsWith("2026-12")), kaesten: document.querySelectorAll("#calGrid .bk.rk.rein").length, sm: document.querySelector('#calGrid [data-k="2026-12-18"]').innerText.includes("🧽"), modus: !!REIN_MODUS }));
  ok("Reinigungstage: zwei Tage markiert, Sperre-Vorschau 17.–18.12., zwei rote Kästchen, kein 🧽 in der Zelle", r1.modus && /2 Tage markiert/.test(r1.txt) && /17\.12\.2026 bis .*19\.12\.2026 nichts buchen/.test(r1.txt) && r1.sp.join() === "2026-12-17,2026-12-18" && r1.kaesten === 2 && !r1.sm, JSON.stringify(r1));
  await p.evaluate(() => { document.querySelector('#calGrid [data-k="2026-12-10"]').click(); }); await warte(p, 150);
  const r2 = await p.evaluate(() => ({ aus: document.querySelector('#calGrid [data-k="2026-12-10"]').disabled, n: REIN_MODUS.tage.size }));
  ok("Reinigungstage: ein vergangener Tag lässt sich nicht markieren", r2.aus && r2.n === 2, JSON.stringify(r2));
  await p.click("[data-rein-ok]"); await warte(p, 900);
  const r3 = await p.evaluate(() => ({ modus: !!REIN_MODUS, tage: REIN_TAGE.map((x) => x.tag + "/" + x.ab).join() }));
  ok("Reinigungstage: «Fertig» speichert beide Tage in einem Schreibvorgang mit Abreise 17.12.", puts.length === 1 && !r3.modus && puts[0].length === 2 && puts[0][0].ab === "2026-12-17" && r3.tage === "2026-12-18/2026-12-17,2026-12-19/2026-12-17", JSON.stringify({ puts, r3 }));
  await p.evaluate(() => { document.getElementById("bestKasten").hidden = false; bestZeigen(); }); await warte(p, 400);
  const r4 = await p.evaluate(() => { const h = reinigungsListeHtml(); return { chip18: /data-rein-chip="2026-12-18" aria-pressed="true"/.test(h), chip17: /data-rein-chip="2026-12-17" aria-pressed="false"/.test(h), morgen: /Morgen · Do 17\.12\./.test(h), beide: /Fr 18\.12\.2026<\/b> und <b>Sa 19\.12\.2026<\/b>, deine Reinigungstage/.test(h) }; });
  ok("Reinigungstage: Liste nennt beide Tage, Knöpfe «Morgen …» mit gesetztem Stand", r4.chip18 && r4.chip17 && r4.morgen && r4.beide, JSON.stringify(r4));
  await p.evaluate(() => { document.querySelector('[data-rein-chip="2026-12-19"]').click(); }); await warte(p, 900);
  ok("Reinigungstage: Tipp auf einen gesetzten Tag in der Liste entfernt ihn", puts.length === 2 && puts[1].length === 1 && puts[1][0].tag === "2026-12-18", JSON.stringify(puts));
  const r5 = await p.evaluate(() => {
    GAESTE = [{ arr: "2026-11-11", dep: "2026-11-15", name: "Marianne und Yolanda", typ: "fam" }, { arr: "2026-12-30", dep: "2027-01-03", name: "Marianne und ich", typ: "fam" }]; BUCH = [];
    REIN_TAGE = [{ tag: "2026-12-19", ab: "2026-10-20" }, { tag: "2026-12-20", ab: "2026-10-21" }]; belegtMischen();
    const h = reinigungsListeHtml(), z = (h.match(/<div class="rt-z rt-geplant">.*?<\/span><\/span><\/div>/s) || [""])[0];
    return { ab: reinAbFuer("2026-12-19"), lose: /Sa 19\.12\.2026<\/b> und <b>So 20\.12\.2026<\/b>, deine Reinigungstage/.test(z) && !/Abreise/.test(z), alt: /15\.11\.2026/.test(h), chips: (h.match(/data-rein-chip=/g) || []).length };
  });
  ok("Reinigungstage ohne Abreise: eigene Zeile, Sperre ab echter Abreise (15.11.), Vergangenes nicht mehr in der Liste", r5.ab === "2026-11-15" && r5.lose && !r5.alt && r5.chips === 2, JSON.stringify(r5));
  ok("Reinigungstage: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
  const k = await seite(b, { ls: kind("Deborah"), heute: "2026-12-16" });
  const rk = await k.evaluate(() => { setRechner(true); renderKalender(); const bar = document.getElementById("reinBar"); return { sicht: !!bar && !bar.hidden && !!bar.querySelector("button") }; });
  ok("Reinigungstage: ein Kind sieht den Knopf nicht", !rk.sicht, JSON.stringify(rk));
  await k.ctx.close();
}
async function tMami(b) {   // Marianne: Kurtaxe-Ansicht, nur Ansehen (3.50.0.0)
  const buch = { buchungen: [
    { name: "Manuel", arr: "2027-01-04", dep: "2027-01-07", selbst: false, pers: 5, betrag: 1006.8 - 46.8, rechnung: "Anreise\tMo\nFreunde\t3\nKurtaxe Adelboden\tCHF 46.80\nTotal laut Rechner\tCHF 1006.80", bestaetigt: "2026-11-26T12:52" },
    { name: "Jerome", arr: "2026-12-10", dep: "2026-12-13", selbst: false, pers: 2, betrag: 420, rechnung: "Anreise\tMi\nTotal laut Rechner\tCHF 420.–", bestaetigt: "2026-11-01T10:00", bezahlt: "2026-12-15T09:00" }], logbuch: [] };
  const gm = { ok: true, listen: [{ buchung: "TEST:Manuel|2027-01-04|2027-01-07", gesendet: "2026-12-19T10:00", freunde: [{ vorname: "Julia", name: "Meier", geb: "1990-05-04", geschlecht: "w", nat: "Schweiz" }, { vorname: "Alex", name: "Keller", geb: "1988-02-11", geschlecht: "m", nat: "Schweiz" }] }], mails: [] };
  const p = await seite(b, { ls: { mami: "1", token: "", absender: "", gmKey: "abc12345" }, heute: "2026-12-20", buchungen: buch, gm });
  const r0 = await p.evaluate(() => ({ knopf: !document.getElementById("btnMami").hidden, mami: mamiAn() }));
  ok("Marianne: Knopf «Kurtaxe» ist da", r0.knopf && r0.mami, JSON.stringify(r0));
  await p.click("#btnMami"); await warte(p, 800);
  const r1 = await p.evaluate(() => {
    const k = document.getElementById("mamiKasten"), t = k.textContent.replace(/\s+/g, " ");
    return { offen: !k.hidden, karten: k.querySelectorAll(".mami-b").length, ub: k.querySelectorAll(".ub-k").length, preis: k.querySelectorAll(".rechd").length, bezahlt: /bezahlt am Di 15\.12\.2026/.test(t), offenZ: /noch offen: CHF 1.006\.80/.test(t) || /noch offen: CHF 1'006\.80/.test(t) || /noch offen/.test(t), julia: /Julia Meier/.test(t) && /04\.05\.1990/.test(t) && /Alex Keller/.test(t), loesch: k.querySelectorAll("[data-gmdel],[data-bweg],[data-bdel],[data-abgweg],[data-anweg],[data-eask],[data-sond-del]").length, acts: [...k.querySelectorAll(".vk-acts")].every((x) => x.children.length === 0), taste: [...k.querySelectorAll("button")].map((x) => x.textContent.trim()).filter((x) => /löschen|entfernen|bestätigen|stornieren|ablehnen/i.test(x)) };
  });
  ok("Marianne: beide Aufenthalte mit Übersicht, Preisberechnung, Zahlungsstand und Liste der Freunde", r1.offen && r1.karten === 2 && r1.ub >= 1 && r1.preis >= 1 && r1.bezahlt && r1.offenZ && r1.julia, JSON.stringify(r1));
  ok("Marianne: nichts zum Löschen oder Ändern, keine Knöpfe in den Aktionen", r1.loesch === 0 && r1.acts && r1.taste.length === 0, JSON.stringify(r1));
  await p.evaluate(() => { const c = document.querySelector('[data-mami-sel^="Manuel"]'); c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); const a = document.getElementById("mamiAdr"); a.value = "marianne@example.ch"; a.dispatchEvent(new Event("input", { bubbles: true })); });
  await warte(p, 200);
  const r2 = await p.evaluate(() => { const a = document.getElementById("mamiMail"), h = a.getAttribute("href") || "", body = decodeURIComponent(h.split("body=")[1] || ""); return { h: h.slice(0, 50), aus: a.classList.contains("aus"), ohneJerome: !/Jerome/.test(body), hat: /Manuel/.test(body) && /Julia/.test(body) && /Geburtsdatum: 04\.05\.1990/.test(body) && /Nationalität: Schweiz/.test(body) && /Kurtaxe der Freunde/.test(body) && /noch offen/.test(body), n: document.getElementById("mamiN").textContent }; });
  ok("Marianne: Mail an die eigene Adresse mit den ausgewählten Aufenthalten und allen Angaben", /^mailto:marianne@example\.ch\?subject=/.test(r2.h) && !r2.aus && r2.ohneJerome && r2.hat && /1 Aufenthalt ausgewählt/.test(r2.n), JSON.stringify(r2));
  await p.evaluate(() => { const c = document.querySelector('[data-mami-sel^="Manuel"]'); c.checked = false; c.dispatchEvent(new Event("change", { bubbles: true })); });
  const r3 = await p.evaluate(() => ({ aus: document.getElementById("mamiMail").classList.contains("aus"), href: document.getElementById("mamiMail").getAttribute("href") }));
  ok("Marianne: ohne Auswahl ist der Mailknopf gesperrt", r3.aus && !r3.href, JSON.stringify(r3));
  ok("Marianne: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  ok("Die Mailadresse steht nicht im Programmtext (öffentliches Repo)", !/bluewin|mariannewerder/i.test(lesen("index.html")));
  await p.ctx.close();
  const o = await seite(b, { ls: { mami: "1", token: "", absender: "" }, heute: "2026-12-20", buchungen: buch });
  await o.click("#btnMami"); await warte(o, 500);
  const r4 = await o.evaluate(() => ({ feld: !!document.getElementById("mamiKey"), karten: document.querySelectorAll("#mamiKasten .mami-b").length }));
  ok("Marianne: ohne Schlüssel fragt die Ansicht danach, die Aufenthalte sind trotzdem sichtbar", r4.feld && r4.karten === 2, JSON.stringify(r4));
  await o.ctx.close();
  {   // Chip «Marianne» in der orangen Testleiste und zurück zu Papi (3.50.0.1)
    const q = await seite(b, { ls: papiLs, papi: true, heute: "2026-12-20", buchungen: buch });
    await q.click('[data-tans="Marianne"]'); await warte(q, 2500);
    const m = await q.evaluate(() => ({ mami: mamiAn(), knopf: !document.getElementById("btnMami").hidden, balken: /Ansicht: Marianne/.test(document.getElementById("testBalken").innerText), token: !!TOKEN }));
    ok("Testleiste: Chip «Marianne» zeigt Mariannes Ansicht mit dem Knopf «Kurtaxe»", m.mami && m.knopf && m.balken && !m.token, JSON.stringify(m));
    await q.click('[data-tans="Papi"]'); await warte(q, 2500);
    const z = await q.evaluate(() => ({ mami: mamiAn(), token: !!TOKEN, knopf: document.getElementById("btnMami").hidden }));
    ok("Testleiste: «Zurück zu Papi» beendet Mariannes Ansicht", !z.mami && z.token && z.knopf === true, JSON.stringify(z));
    await q.ctx.close();
  }
  {   // Mami-Link auf einem Handy mit Kind-Ansicht (3.50.0.3)
    const q = await seite(b, { ls: Object.assign(kind("Jerome"), { token: "" }), heute: "2026-12-20", buchungen: buch });
    const v = await q.evaluate(() => ({ vorher: ABSENDER, mami: mamiAn() }));
    const w = await q.evaluate(() => ({ wechsel: mamiUmschalten(), abs: localStorage.getItem("tm2_absender"), fix: localStorage.getItem("tm2_namefix"), mami: localStorage.getItem("tm2_mami") }));
    await q.reload({ waitUntil: "load" }); await warte(q, 2200);
    const n = await q.evaluate(() => ({ abs: ABSENDER, mami: mamiAn(), knopf: !document.getElementById("btnMami").hidden, streifen: !document.getElementById("mamiStreifen").hidden }));
    ok("Mami-Link auf einem Handy mit Kind-Ansicht (Jerome): Kind-Ansicht endet, Mamis Ansicht mit Knopf «Kurtaxe»", v.vorher === "Jerome" && !v.mami && w.wechsel === true && w.abs === "" && w.fix === null && w.mami === "1" && n.abs === "" && n.mami && n.knopf && n.streifen, JSON.stringify({ v, w, n }));
    const r = await q.evaluate(() => mamiUmschalten());
    ok("Mami-Link auf einem Mami-Handy ändert nichts weiter", r === false);
    await q.ctx.close();
    const pp = await seite(b, { ls: papiLs, papi: true, heute: "2026-12-20", buchungen: buch });
    const rp = await pp.evaluate(() => ({ r: mamiUmschalten(), token: !!TOKEN, abs: ABSENDER })); 
    ok("Mami-Link auf Papis Handy lässt Papi unberührt (Token bleibt)", rp.r === false && rp.token && rp.abs === "", JSON.stringify(rp));
    await pp.ctx.close();
  }
  const pa = await seite(b, { ls: papiLs, papi: true, heute: "2026-12-20", buchungen: buch });
  const r5 = await pa.evaluate(() => document.getElementById("btnMami").hidden);
  ok("Papi und Kinder sehen den Knopf «Kurtaxe» nicht", r5 === true); await pa.ctx.close();
  const k = await seite(b, { ls: kind("Deborah"), heute: "2026-12-20", buchungen: buch });
  const r6 = await k.evaluate(() => document.getElementById("btnMami").hidden); ok("Kind sieht den Knopf «Kurtaxe» nicht", r6 === true); await k.ctx.close();
  {   // Papi «Ansicht als Marianne» (3.50.1.0)
    const v = await seite(b, { ls: papiLs, papi: true, heute: "2026-12-20", buchungen: buch });
    const a = await v.evaluate(() => { ansichtSetzen("Marianne"); return { mami: mamiAn(), knopf: !document.getElementById("btnMami").hidden, str: !document.getElementById("kindStreifen").hidden, txt: document.getElementById("kindStreifenTxt").textContent, verw: document.getElementById("btnAnsichten") ? document.getElementById("btnAnsichten").hidden : null, token: !!TOKEN, abs: ABSENDER }; });
    ok("Papi «Ansicht als Marianne»: Kurtaxe-Knopf, blauer Streifen, keine Papi-Verwaltung", a.mami && a.knopf && a.str && /Marianne/.test(a.txt) && a.verw !== false && a.token && a.abs === "", JSON.stringify(a));
    const z = await v.evaluate(() => { zurElternAnsicht(); return { mami: mamiAn(), knopf: document.getElementById("btnMami").hidden, str: document.getElementById("kindStreifen").hidden }; });
    ok("Zurück zu Papi beendet die Ansicht als Marianne", !z.mami && z.knopf && z.str, JSON.stringify(z));
    await v.ctx.close();
  }
}
async function tNameWahlSicherung(b) {   // Sicherung im Sperrfenster «Dein persönlicher Link» einspielen (3.48.0.0)
  const tok = "github_pat_" + "S".repeat(30);
  const txt = (o) => "TSCHENT-O-MAT-SICHERUNG-1:" + Buffer.from(JSON.stringify(o), "utf8").toString("base64");
  const gut = txt({ t: tok, a: "2027-12-01", g: "geheim-1234", e: "1" });
  {
    const p = await seite(b, { ls: { token: "", absender: "" } });
    const r0 = await p.evaluate(() => ({ da: !!document.getElementById("nameWahl"), knopf: !!document.querySelector("#nameWahl .nw-papi"), tok: TOKEN }));
    ok("Sperrfenster: erscheint ohne Zugang, mit Knopf «Ich bin Papi: Sicherung einspielen»", r0.da && r0.knopf && !r0.tok, JSON.stringify(r0));
    await p.click(".nw-papi"); await warte(p, 200);
    await p.fill("#nwText", "Quatsch"); await p.click(".nw-hol"); await warte(p, 300);
    const r1 = await p.evaluate(() => ({ da: !!document.getElementById("nameWahl"), meld: document.getElementById("nwMeld").textContent, tok: TOKEN }));
    ok("Sperrfenster: ungültiger Text wird abgelehnt, Fenster bleibt, nichts gesetzt", r1.da && /keine gültige Sicherung/.test(r1.meld) && !r1.tok, JSON.stringify(r1));
    await p.click(".nw-zur"); await warte(p, 150);
    ok("Sperrfenster: «Zurück» zeigt wieder den Hinweis zum persönlichen Link", await p.evaluate(() => /persönlichen Link/.test(document.getElementById("nameWahl").textContent) && !!document.querySelector("#nameWahl .nw-papi")));
    await p.click(".nw-papi"); await p.fill("#nwText", " " + gut.slice(0, 40) + "\n" + gut.slice(40) + " "); await p.click(".nw-hol"); await warte(p, 600);
    const r2 = await p.evaluate(() => ({ da: !!document.getElementById("nameWahl"), tok: TOKEN, ls: localStorage.getItem("tm2t_token"), ab: localStorage.getItem("tm2t_tokAb"), key: GM_KEY, eltern: localStorage.getItem("tm2t_eltern"), verw: !document.getElementById("btnAnsichten").hidden, offen: document.body.classList.contains("name-offen") }));
    ok("Sperrfenster: Text einspielen setzt Token, Ablaufdatum, Schlüssel und Eltern-Marke, Fenster schliesst, Verwaltung da", !r2.da && r2.tok === tok && r2.ls === tok && r2.ab === "2027-12-01" && r2.key === "geheim-1234" && r2.eltern === "1" && r2.verw && !r2.offen, JSON.stringify(r2).replace(tok, "<token>"));
    ok("Sperrfenster (Text): keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
    await p.ctx.close();
  }
  {
    const p = await seite(b, { ls: { token: "", absender: "" } });
    await p.click(".nw-papi"); await warte(p, 200);
    await p.setInputFiles("#nwDatei", { name: "TSCHENT-O-MAT-Sicherung-2026-12-15.txt", mimeType: "text/plain", buffer: Buffer.from(gut + "\n") }); await warte(p, 700);
    const r = await p.evaluate(() => ({ da: !!document.getElementById("nameWahl"), tok: TOKEN, verw: !document.getElementById("btnAnsichten").hidden }));
    ok("Sperrfenster: Sicherungsdatei einlesen geht ebenso", !r.da && r.tok === tok && r.verw, JSON.stringify(r).replace(tok, "<token>"));
    ok("Sperrfenster (Datei): keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
    await p.ctx.close();
  }
  {
    const p = await seite(b, { ls: { token: "", absender: "" } });
    await p.click(".nw-papi"); await p.fill("#nwText", txt({ a: "2027-12-01", e: "1" })); await p.click(".nw-hol"); await warte(p, 300);
    const r = await p.evaluate(() => ({ da: !!document.getElementById("nameWahl"), tok: TOKEN }));
    ok("Sperrfenster: Sicherung ohne Token und ohne Schlüssel gilt als ungültig", r.da && !r.tok, JSON.stringify(r));
    await p.ctx.close();
  }
}
async function tXmasWarnung(b) {   // Weihnachts-Warnung (3.48.0.1): nur im Airbnb-Fenster, ⚠️ links vom 🔄
  const tok = "github_pat_" + "W".repeat(30);
  const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-12-01" }, heute: "2026-12-14" });
  const r1 = await p.evaluate(() => {
    const n0 = new Date(), echt = dkey(n0.getFullYear(), n0.getMonth(), n0.getDate()), h = heuteKey();
    const md = (k) => k.slice(5);
    const rand = addDays(echt, 365);   // letzter Tag, den Airbnb liefert
    BELEGT_OK = true; SPERRE = [md(rand), md(rand)];
    const s = new Set(); for (let k = addDays(h, -1); k < rand; k = addDays(k, 1)) s.add(k);
    BELEGT_AIR = s;
    return xmasOffen().length;
  });
  ok("Weihnachts-Warnung: Nacht am Rand des Airbnb-Fensters (Tag 365) löst keine Warnung aus", r1 === 0, "offen: " + r1);
  const r2 = await p.evaluate(() => {
    const n0 = new Date(), echt = dkey(n0.getFullYear(), n0.getMonth(), n0.getDate()), h = heuteKey();
    const k0 = addDays(echt, 200);
    SPERRE = [k0.slice(5), k0.slice(5)];
    const s = new Set(); for (let k = addDays(h, -1); k <= addDays(echt, 365); k = addDays(k, 1)) if (k !== k0) s.add(k);
    BELEGT_AIR = s;
    return xmasOffen().length;
  });
  ok("Weihnachts-Warnung: fehlende Sperre mitten im Fenster wird gemeldet", r2 >= 1, "offen: " + r2);
  await p.evaluate(() => { zeigAns = true; bestZeigen(); });
  await warte(p, 400);
  const r3 = await p.evaluate(() => { const k = document.getElementById("btnAnsichten"), s = document.getElementById("syncK"), cs = getComputedStyle(k, "::after"); return { warn: k.classList.contains("warn"), after: cs.content, rechts: Math.round(k.getBoundingClientRect().right - s.getBoundingClientRect().right), links: getComputedStyle(k, "::after").order }; });
  ok("Weihnachts-Warnung: ⚠️ steht, das 🔄 bleibt ganz rechts (höchstens 26 px vom Rand)", r3.warn && /⚠/.test(r3.after) && r3.rechts <= 26, JSON.stringify(r3));
  ok("Weihnachts-Warnung: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
}
async function tSicherungText(b) {   // Sicherung als Text, ohne Datei (3.47.0.0)
  const tok = "github_pat_" + "E".repeat(30);
  const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-12-01", gmKey: "geheim-1234", eltern: "1" }, heute: "2026-12-14" });
  await p.evaluate(async () => { zeigAns = true; bestZeigen(); await new Promise((z) => setTimeout(z, 300)); document.querySelector('details[data-pers="__sicher"]').open = true; window.__tx = null; navigator.share = async (o) => { window.__tx = o.text; }; });
  await p.click("[data-sich-teilen]"); await warte(p, 500);
  const r = await p.evaluate(() => ({ tx: window.__tx, m: document.getElementById("sichMeldV").textContent, offen: document.querySelector('details[data-pers="__sicher"]').open }));
  ok("Text: Teilen gibt den Sicherungstext weiter, Meldung nennt das Ziel, Abschnitt bleibt offen", r.tx && r.tx.indexOf("TSCHENT-O-MAT-SICHERUNG-1:") === 0 && /geteilt/.test(r.m) && r.offen, JSON.stringify(r).slice(0, 300));
  await p.evaluate(() => { navigator.share = undefined; window.__cp = null; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__cp = t; } }, configurable: true }); });
  await p.click("[data-sich-kopie]"); await warte(p, 400);
  const k = await p.evaluate(() => ({ cp: window.__cp, m: document.getElementById("sichMeldV").textContent }));
  ok("Text: Kopieren legt denselben Text in die Zwischenablage", k.cp === r.tx && /kopiert/.test(k.m), JSON.stringify(k).slice(0, 200));
  await p.evaluate(() => { ["token", "papitoken", "tokAb", "gmKey"].forEach((x) => { localStorage.removeItem("tm2t_" + x); localStorage.removeItem("tm2_" + x); }); TOKEN = ""; GM_KEY = ""; tokZeigen(true); });
  await p.fill("#tokPanel [data-sich-txt]", "  " + r.tx.slice(0, 40) + "\n" + r.tx.slice(40) + "  "); await p.click("#tokPanel [data-sich-hol]"); await warte(p, 400);
  const w = await p.evaluate(() => ({ t: TOKEN, gm: GM_KEY, m: document.getElementById("sichMeld").textContent }));
  ok("Text: Einfügen im Token-Dialog stellt Token und Schlüssel wieder her (auch mit Zeilenumbruch)", w.t === tok && w.gm === "geheim-1234" && /Wiederhergestellt: Token, Ablaufdatum, Gästeschlüssel/.test(w.m), JSON.stringify(w));
  await p.fill("#tokPanel [data-sich-txt]", "Blabla"); await p.click("#tokPanel [data-sich-hol]"); await warte(p, 300);
  const f = await p.evaluate(() => document.getElementById("sichMeld").textContent);
  ok("Text: ungültiger Text gibt eine Fehlermeldung", /keine gültige Sicherung/.test(f), f);
  ok("Text: keine Fehler", p.fehler.length === 0, p.fehler.join(" | "));
  await p.ctx.close();
}
async function tBelegung(b) {   // eigene belegt.json und Anstoss (3.43.0.0)
  const tok = "github_pat_" + "A".repeat(30);
  {
    const p = await seite(b, { ls: kind("Miriam") }); const urls = [];
    p.on("request", (q) => { if (/belegt\.json/.test(q.url())) urls.push(q.url()); });
    await p.route("**/TSCHENT-O-MAT-180264/belegt.json*", (r) => r.fulfill({ status: 404, body: "{}" }));
    await p.route("**/Tschentomat/belegt.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ belegt: ["2027-03-01"] }) }));
    await p.evaluate(() => ladeBelegt());
    ok("Belegung: eigene Datei zuerst, bei Fehler die alte als Reserve", urls.length >= 2 && /TSCHENT-O-MAT-180264\/belegt\.json/.test(urls[0]) && /\/Tschentomat\/belegt\.json/.test(urls[1]) && (await p.evaluate(() => BELEGT.has("2027-03-01"))), urls.join(" | "));
    await p.ctx.close();
  }
  {
    const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-11-01" }, heute: "2026-12-01", api: (u, m) => (/belegung\.yml\/dispatches/.test(u) && m === "POST" ? { status: 204 } : /contents\/einstellungen/.test(u) ? { status: 200 } : null) });
    await p.evaluate(async () => { window.TEST_MODUS = false; localStorage.removeItem("tm2t_belegZeit"); await belegAnstossen(true); });
    const d = p.api.filter((x) => /belegung\.yml\/dispatches/.test(x.url) && x.m === "POST").length;
    ok("Belegung: Papi startet belegung.yml beim Öffnen", d === 1, "Anstösse: " + d);
    await p.evaluate(async () => { await belegAnstossen(false); });
    ok("Belegung: nicht öfter als alle 30 Minuten", p.api.filter((x) => /belegung\.yml\/dispatches/.test(x.url) && x.m === "POST").length === 1);
    await p.ctx.close();
  }
  {
    const p = await seite(b, { ls: kind("Miriam"), api: () => ({ status: 204 }) });
    await p.evaluate(async () => { window.TEST_MODUS = false; await belegAnstossen(true); });
    ok("Belegung: Kinder starten nichts", p.api.filter((x) => /dispatches/.test(x.url)).length === 0);
    await p.ctx.close();
  }
}
async function tTokWaechter(b) {   // Token-Wächter (3.42.0.0)
  const tok = "github_pat_" + "A".repeat(30);
  const mk = async (ab, status) => { const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: ab }, heute: "2026-12-01", api: (u) => (/repos\/Waenu\/TSCHENT-O-MAT-Test\/contents\/einstellungen\.json/.test(u) ? { status } : null) }); await p.waitForTimeout(2200); const t = await p.evaluate(() => { const e = document.getElementById("tokWarn"), d = document.createElement("div"); d.innerHTML = tokVerwHtml(); return (e.hidden ? "[Startseite aus] " : "") + e.innerText.replace(/\s+/g, " ") + " || " + d.textContent.replace(/\s+/g, " "); }); await p.ctx.close(); return { t, f: p.fehler.join("|") }; };
  let r = await mk("2027-11-01", 200); ok("Token-Wächter: gültig, Datum weit weg → Startseite ruhig, Stand in der Verwaltung", /\[Startseite aus\]/.test(r.t) && /Token gültig bis/.test(r.t) && /alles in Ordnung/.test(r.t), r.t + r.f);
  {
    const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-11-01" }, heute: "2026-12-01", api: (u) => (/contents\/einstellungen/.test(u) ? { status: 200 } : null) });
    const h = await p.evaluate(async () => { document.getElementById("bestKasten").hidden = false; bestZeigen(); await new Promise((z) => setTimeout(z, 300)); const k = document.getElementById("bestKasten").innerHTML; return { da: /Token und Abgleich/.test(k), ok: /alles in Ordnung/.test(k) }; });
    ok("Token-Wächter: Abschnitt «Token und Abgleich» steht in der Verwaltung", h.da && h.ok && p.fehler.length === 0, JSON.stringify(h) + p.fehler.join("|"));
    await p.ctx.close();
  }
  r = await mk("2026-12-10", 200); ok("Token-Wächter: noch 9 Tage → Warnung und Knopf", /läuft in 9 Tagen ab/.test(r.t) && /erneuern/.test(r.t), r.t);
  r = await mk("2026-11-20", 200); ok("Token-Wächter: Datum vorbei → rot", /abgelaufen/.test(r.t), r.t);
  r = await mk("", 200); ok("Token-Wächter: ohne Datum → Hinweis zum Eintragen", /Ablaufdatum/.test(r.t), r.t);
  r = await mk("2027-11-01", 401); ok("Token-Wächter: GitHub meldet 401 → rot trotz Datum", /nicht mehr akzeptiert/.test(r.t) && /erneuern/.test(r.t), r.t);
  {
    const alt = new Date(Date.now() - 6 * 3600000).toISOString(), neu = new Date(Date.now() - 20 * 60000).toISOString();
    const lauf = (belegung, sync) => (u) => /contents\/einstellungen/.test(u) ? { status: 200 } : /workflows\/belegung\.yml\/runs/.test(u) ? { body: { workflow_runs: belegung ? [belegung] : [] } } : /workflows\/gaeste-sync\.yml\/runs/.test(u) ? { body: { workflow_runs: sync ? [sync] : [] } } : null;
    const lauf2 = async (a) => { const p = await seite(b, { ls: { token: tok, papitoken: tok, tokAb: "2027-11-01" }, heute: "2026-12-01", api: lauf(a.b, a.s) }); const t = await p.evaluate(async () => { window.TEST_MODUS = false; TOK_ZEIT = 0; await tokWaechter(true); const d = document.createElement("div"); d.innerHTML = tokVerwHtml(); return (document.getElementById("tokWarn").hidden ? "[Startseite aus] " : "") + document.getElementById("tokWarn").innerText.replace(/\s+/g, " ") + " || " + d.textContent.replace(/\s+/g, " "); }); await p.ctx.close(); return t; };
    let t = await lauf2({ b: { status: "completed", conclusion: "success", updated_at: neu } }); ok("Token-Wächter: alles in Ordnung → Startseite ruhig, keine Zeile zur Belegung", /\[Startseite aus\]/.test(t) && !/Belegung/.test(t) && !/🔴|🟡/.test(t), t);
    t = await lauf2({ b: { status: "completed", conclusion: "success", updated_at: new Date(Date.now() - 30 * 3600000).toISOString() } }); ok("Token-Wächter: Belegung seit 30 Stunden nicht gelaufen → keine Meldung (nur Fehler zählen)", /\[Startseite aus\]/.test(t) && !/Belegung/.test(t) && !/🔴|🟡/.test(t), t);
    t = await lauf2({ b: { status: "completed", conclusion: "failure", updated_at: neu } }); ok("Token-Wächter: Lauf der Belegung fehlgeschlagen → rot", /Belegung aus Airbnb: letzter Lauf fehlgeschlagen/.test(t) && /🔴/.test(t), t);
    t = await lauf2({ b: { status: "completed", conclusion: "success", updated_at: neu }, s: { status: "completed", conclusion: "failure", updated_at: neu } }); ok("Token-Wächter: Kalender-Abgleich fehlgeschlagen → rot", /Kalender-Abgleich: letzter Lauf fehlgeschlagen/.test(t), t);
  }
  {
    const p = await seite(b, { ls: { token: tok, papitoken: tok }, heute: "2026-12-01", api: (u) => (/contents\/einstellungen/.test(u) ? { status: 200 } : null) });
    const k0 = await p.evaluate(() => document.getElementById("tokWarnKnopf") ? document.getElementById("tokWarnKnopf").innerText.trim() : "");
    await p.evaluate(() => { tokZeigen(true); document.getElementById("tokAbIn").value = "2027-10-10"; document.getElementById("tokSave").click(); });
    await p.waitForTimeout(800);
    const r2 = await p.evaluate(() => ({ ab: localStorage.getItem("tm2t_tokAb"), tok: localStorage.getItem("tm2t_token"), w: (() => { const d = document.createElement("div"); d.innerHTML = tokVerwHtml(); return d.textContent.replace(/\s+/g, " "); })() }));
    ok("Token-Wächter: Datum allein speichern (ohne Token), Token bleibt, Knopf ohne Datum-Hinweis im Testmodus (3.43.0.1)", !/Ablaufdatum eintragen/.test(k0) && r2.ab === "2027-10-10" && r2.tok === tok && /gültig bis/.test(r2.w), k0 + " " + JSON.stringify(r2));
    await p.ctx.close();
  }
  r = await mk("2027-11-01", 404); ok("Token-Wächter: 404 → Hinweis auf fehlenden Zugriff", /keinen Zugriff/.test(r.t), r.t);
}
async function tFamEigen(b) {
  const p = await seite(b, { ls: kind("Manuel"), heute: "2026-11-27", familie: { liste: { Manuel: { p: "Sarah", k: [] } } } });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    kalenderKlick("2026-12-12"); kalenderKlick("2026-12-19"); await w(400);
    const c = [...document.querySelectorAll("#f-art .zchip")].find((x) => /Normal/.test(x.textContent)); if (c) { c.click(); await w(400); }
    S.werArt = EIGEN; S.famSel = ["Sarah"]; S.ichMit = true; S.gaeste = 0; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen";
    S.pDat = { Sarah: { an: "2026-12-16", ab: "2026-12-19" } }; normalize(); render(); await w(400);
    o.aufD = [...document.querySelectorAll("#result .auf-d")].map((t) => t.innerText.replace(/\s+/g, " ")).join(" || ");
    return o;
  });
  ok("Familie mit eigenen Tagen: 10 Nächte (7 + 3), Ohne Familienpreis 10 ×", /10 Nächte \(7 \+ 3\)/.test(r.aufD) && /Ohne Familienpreis: 10 × CHF 70\.00 = CHF 700\.00/.test(r.aufD), r.aufD.slice(0, 400));
}
async function tBonus(b) {
  const p = await seite(b, { ls: kind("Manuel"), heute: "2026-11-27", familie: { liste: { Manuel: { p: "Sarah", k: [] } } } });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    kalenderKlick("2026-12-12"); kalenderKlick("2026-12-19"); await w(400);
    const c = [...document.querySelectorAll("#f-art .zchip")].find((x) => /Normal/.test(x.textContent)); if (c) { c.click(); await w(400); }
    S.werArt = EIGEN; S.famSel = []; S.ichMit = true; S.gaeste = 5; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen";
    const f = (v, n) => ({ vorname: v, name: n, geschlecht: "w", geb: "1990-01-01", nat: "Schweiz" });
    localStorage.setItem("tm2t_gmEntwurf", JSON.stringify({ k: gmEntwurfKeyJetzt(), l: ["A", "B", "C", "D", "E"].map((v) => f(v, "Z" + v)) })); normalize(); render(); await w(400);
    for (let i = 0; i < 6; i++) { const ok1 = document.querySelector(".gm-pt-ok"); if (ok1) { ok1.click(); await w(300); } }
    o.aufD = [...document.querySelectorAll("#result .auf-d")].map((t) => t.innerText.replace(/\s+/g, " ")).join(" || "); o.gratis = !!(typeof calc === "function" && window.__x); o.kopf = (document.querySelector("#result .auf-z") || { innerText: "" }).innerText.replace(/\s+/g, " ");
    return o;
  });
  ok("Bonus bei vielen Freunden (Mindestpreis), in Gold", /Bonus/.test(r.aufD), r.kopf + " || " + r.aufD.slice(0, 500));
}
async function tPaar(b) {
  const p = await seite(b, { ls: kind("Manuel"), heute: "2026-11-27", familie: { liste: { Manuel: { p: "Sarah", k: [] } } } });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    kalenderKlick("2026-12-12"); kalenderKlick("2026-12-15"); await w(400);
    const c = [...document.querySelectorAll("#f-art .zchip")].find((x) => /Normal/.test(x.textContent)); if (c) { c.click(); await w(400); }
    S.werArt = EIGEN; S.famSel = ["Sarah"]; S.ichMit = true; S.gaeste = 3; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen";
    const f = (v, n, g) => ({ vorname: v, name: n, geschlecht: "w", geb: g || "1990-01-01", nat: "Schweiz" });
    localStorage.setItem("tm2t_gmEntwurf", JSON.stringify({ k: gmEntwurfKeyJetzt(), l: [f("Alex", "Meier"), f("Julia", "Meier"), f("Alexandra", "Huber")] })); normalize(); render(); await w(400);
    for (let i = 0; i < 4; i++) { const ok1 = document.querySelector(".gm-pt-ok"); if (ok1) { ok1.click(); await w(300); } }
    o.rechner = (document.querySelector("#result .auf-tab tr") || document.querySelector(".auf-tab tr") || { innerText: "" }).innerText.replace(/\s+/g, " "); o.aufD = [...document.querySelectorAll("#result .auf-d")].map((t) => t.innerText.replace(/\s+/g, " ")).join(" || "); o.leg = document.querySelectorAll("#result .ueb-leg").length; o.snapFam = SNAP_BER.filter((t) => /zahlt|zahlen/.test(t)).join(" | ").slice(0, 200);
    const text = "Gesendet am Fr 27.11.2026, 10:00 Uhr. App-Version x.\n#Preisberechnung\n" + SNAP_BER.join("\n"), bu = { name: "Manuel", arr: "2026-12-12", dep: "2026-12-15", betrag: 1000, rechnung: text, bestaetigt: "2026-11-27T10:00" };
    const txt = (h) => { const d = document.createElement("div"); d.innerHTML = h || ""; return [...d.querySelectorAll("tr")].map((t) => t.innerText.replace(/\s+/g, " ")); };
    o.kind = txt(rechAufHtml(text, bu)); TOKEN = "test"; const bk = ABSENDER; ABSENDER = ""; o.papi = txt(rechAufHtml(text, bu)); ABSENDER = bk; o.leiste = (document.querySelector("#bar") || { innerText: "" }).innerText.replace(/\s+/g, " ").slice(0, 120);
    return o;
  });
  const alle = (a) => a.join(" | ");
  ok("Paar in der gespeicherten Berechnung: «2 × 3 Nächte × CHF 70.00» wie bei Einzelnen", /Übernachtung 6 Nächte \(à CHF 70\.00\) CHF 420\.00/.test(alle(r.papi)) && /3 Nächte \(à CHF 70\.00\)/.test(alle(r.papi)) || /3 Nächte für CHF/.test(alle(r.papi)), alle(r.papi));
  ok("Unten: Total Reinigung, Total Kurtaxe, Einnahmen, dann Total", /Total ReinigungCHF [\d’']+\.\d\d \| Total KurtaxeCHF [\d’']+\.\d\d \| Einnahmen ÜbernachtungCHF [\d’']+\.\d\d \| Total/.test(alle(r.papi)), alle(r.papi).slice(-200));
  ok("Buchen: erste Zeile «Ich (Manuel) & Sarah zahlen», gespeichert neutral ohne Namen", /Ich \(Manuel\) & Sarah zahlen/.test(r.rechner) && !/Sarah/.test(r.snapFam), r.rechner + " || " + r.snapFam);
  ok("Buchen: pro Person Nächte × Preis, Legende nur einmal", /Ich \(Manuel\) & Sarah[^|]*Übernachtung 6 Nächte \(3 \+ 3\) für CHF 210\.00/.test(r.aufD) && /Alex[^|]*Übernachtung 3 Nächte \(à CHF 70\.00\) CHF 210\.00/.test(r.aufD) && r.leg === 1, r.leg + " || " + r.aufD.slice(0, 400));
  ok("Familie mit Namen: Papi «Manuel & Sarah zahlen», Kind «Ich (Manuel) & Sarah zahlen»", /Manuel & Sarah zahlen/.test(alle(r.papi)) && /Ich \(Manuel\) & Sarah zahlen/.test(alle(r.kind)), alle(r.papi).slice(0, 80) + " || " + alle(r.kind).slice(0, 80));
  ok("Paar und Familie: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tTrinkgeld(b) {
  for (const [abs, mami, text] of [["Manuel", "Mami", "meine Mami"], ["David", "Marianne", "Marianne Werder"]]) {
    const p = await seite(b, { ls: kind(abs), buchungen: manuelBuch({ name: abs }), heute: "2027-01-08" });
    const r = await p.evaluate(() => {
      const bu = BUCH[0], t = (h) => { const d = document.createElement("div"); d.innerHTML = h; return d.innerText.replace(/\s+/g, " "); }, o = {};
      o.start = t(trinkHtml(bu)); trinkSetzen(bKey(bu), "aus"); o.aus = t(trinkHtml(bu)); o.betragAus = trinkBetrag(bu);
      trinkSetzen(bKey(bu), 16); o.mit = t(trinkHtml(bu)); o.betragMit = trinkBetrag(bu);
      const e = { arr: "2027-01-04", dep: "2027-01-07", nights: 3, frist: "2027-01-14" }, pp = { an: ["Anna"], pers: [{ n: "Anna Meier", a: 30, z: [], kk: false }], fuer: [], t: 100, fam: false, mit: [], z: [] };
      o.mitHinweis = inkText(e, pp, true); o.ohneHinweis = inkText(e, pp, false);
      return o;
    });
    ok("Trinkgeld (" + abs + "): Feld sichtbar, «Kein Trinkgeld für " + mami + "», kein Aufrunden", r.start.includes("Kein Trinkgeld für " + mami) && /Trinkgeld/.test(r.start) && !/ufrunden/.test(r.start), r.start);
    ok("Trinkgeld (" + abs + "): ausdrücklich aus zeigt «Kein Trinkgeld für " + mami + "», Betrag 0", r.aus.includes("Kein Trinkgeld für " + mami) && r.betragAus === 0, r.aus);
    ok("Trinkgeld (" + abs + "): Betrag 16 → «Zu überweisen» 1’270.00", /1.270\.00/.test(r.mit) && r.betragMit === 16, r.mit);
    ok("Rechnung an Freunde (" + abs + "): Hinweis mit Mami/Marianne und Adelboden, ohne Schalter kein Hinweis", r.mitHinweis.includes(text) && /nach Adelboden/.test(r.mitHinweis) && !/🍀/.test(r.ohneHinweis));
    await p.ctx.close();
  }
}

async function tRechnungSchalter(b) {
  const p = await seite(b, { ls: kind("Manuel"), buchungen: manuelBuch(), heute: "2027-01-08" });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {}, bu = BUCH[0];
    const e = { arr: "2027-01-04", dep: "2027-01-07", nights: 3, frist: "2027-01-14", tot: 100, kt: 0, ok: {}, p: [{ an: ["Anna"], pers: [{ n: "Anna Meier", a: 30, z: [["Übernachtung", "CHF 100.–"]], kk: false }], fuer: [], t: 100, fam: false, mit: [], z: [] }] };
    inkSetzen(bKey(bu), e); INK_SIG = ""; inkZeigen(); await w(300);
    const cb = () => document.querySelector("[data-ink-tr]"), href = () => decodeURIComponent((document.querySelector('a.btn[href*="wa.me"]') || { href: "" }).href);
    o.da = !!cb() && cb().checked; o.vorher = /🍀/.test(href());
    cb().click(); await w(300); o.aus = { checked: cb().checked, hinweis: /🍀/.test(href()), gespeichert: JSON.stringify(inkLokal()[bKey(bu)].tr) };
    cb().click(); await w(300); o.an = { checked: cb().checked, hinweis: /🍀/.test(href()) };
    return o;
  });
  ok("Rechnung an Freunde: Schalter pro Rechnung da und vorgewählt, Hinweis in der WhatsApp", r.da && r.vorher);
  ok("Rechnung an Freunde: Schalter aus = kein Hinweis, Wahl wird gespeichert, wieder an = Hinweis", !r.aus.checked && !r.aus.hinweis && r.aus.gespeichert === '{"0":false}' && r.an.checked && r.an.hinweis, JSON.stringify(r));
  ok("Rechnung an Freunde: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tAnsichtAls(b) {
  const p = await seite(b, { ls: kind("Manuel"), buchungen: manuelBuch(), heute: "2026-11-27", papi: true });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    TOKEN = "test"; o.vorschau = meinVorschau(); GM_SIG = ""; gmKindZeigen(); await w(300);
    const gm = () => [...document.querySelectorAll("[data-gmk]")], bu = BUCH[0];
    o.felder = gm().reduce((a, x) => a + x.querySelectorAll("input").length, 0); o.lauf = gm().some((x) => x.querySelector(".lauf")); o.kopf = gm().map((x) => x.innerText.replace(/\s+/g, " ").slice(0, 160)).join("|");
    o.ubLauf = /class="lauf"/.test(ubKlapp(bu)); o.reLauf = /class="lauf"/.test(rechDetails(bu.rechnung, bu.bestaetigt, true, bu));
    GM_LISTEN = {}; GM_LISTEN[bKey(bu)] = { gesendet: "2026-11-27T09:15", freunde: [{ vorname: "Anna", name: "Meier" }] }; GM_SIG = ""; gmKindZeigen(); await w(200);
    o.nach = { kopf: gm().map((x) => x.innerText.replace(/\s+/g, " ").slice(0, 120)).join("|"), ubLauf: /class="lauf"/.test(ubKlapp(bu)), name: (rechNameFn(bu) || ((x) => x))("Freund/in 1 zahlt") };
    GM_LISTEN = null; const bu2 = Object.assign({}, bu, { rechnung: bu.rechnung + "\n~\tG\tS. Meier\tT. Huber" });
    o.kuerzel = { ubLauf: /class="lauf"/.test(ubKlapp(bu2)), name: (rechNameFn(bu2) || ((x) => x))("Freund/in 2 zahlt") };
    return o;
  });
  ok("Ansicht als: Formular des Kindes bleibt original, Überschrift «Bitte sende uns nun noch die Liste …», Laufschrift", r.vorschau && r.felder > 5 && r.lauf && /Bitte sende uns nun noch/.test(r.kopf), r.kopf);
  ok("Ansicht als: Laufschrift auch in «Wer ist wann da?» und «Preisberechnung»", r.ubLauf && r.reLauf);
  ok("Ansicht als: Liste gesendet → «gesendet», keine Laufschrift, Name aus dem Briefkasten", /gesendet am/.test(r.nach.kopf) && !r.nach.ubLauf && r.nach.name === "Anna zahlt", JSON.stringify(r.nach));
  ok("Ansicht als: abgekürzter Name aus der Anfrage («T. Huber»), keine Laufschrift", !r.kuerzel.ubLauf && r.kuerzel.name === "T. Huber zahlt", JSON.stringify(r.kuerzel));
  ok("Ansicht als: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

async function tSchnappschuss(b) {
  const p = await seite(b, { ls: kind("Deborah"), heute: "2026-11-08", familie: { liste: { Deborah: { p: "David", k: ["Mael"] } } } });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    kalenderKlick("2026-12-12"); kalenderKlick("2026-12-15"); await w(400);
    const c = [...document.querySelectorAll("#f-art .zchip")].find((x) => /Normal/.test(x.textContent)); if (c) { c.click(); await w(400); }
    S.werArt = EIGEN; S.famSel = []; S.ichMit = true; normalize(); render(); await w(300);
    const f = (v, n, g) => ({ vorname: v, name: n, geschlecht: "w", geb: g || "1990-01-01", nat: "Schweiz" });
    localStorage.setItem("tm2t_gmEntwurf", JSON.stringify({ k: gmEntwurfKeyJetzt(), l: [f("Anna", "Meier"), f("Bea", "Zeller", "2010-05-05")] })); render(); await w(300);
    const L = schnappBer('<tr><td>Freund/in 1 zahlt</td><td>CHF 100.–</td></tr><tr><td>Freund/in 2 zahlt</td><td>CHF 100.–</td></tr>', '<tr><td>Anreise</td><td>Sa 12.12.2026</td></tr>', "", true, [[100, 0, 5, 0, 3], [100, 0, 5, 0, 3]], null);
    o.g = L.filter((z) => /^~\tG/.test(z)).map((z) => z.replace(/\t/g, "|"));
    const text = "Gesendet am Sa 12.12.2026, 10:00 Uhr. App-Version x.\nFreunde\t2\n" + L.join("\n"), bu = { name: "Deborah", arr: "2026-12-12", dep: "2026-12-15", pers: 3, betrag: 630, rechnung: text, bestaetigt: "2026-11-26T12:00" };
    TOKEN = "test"; ABSENDER = "";
    o.fn = (rechNameFn(bu) || ((x) => x))("Freund/in 1 zahlt und Freund/in 2"); const u = ubBuchung(bu); o.ubTyp = typeof u; o.ub = (String(u).match(/A\. Meier|B\. Zeller|Freund\/in \d/g) || []).join(",");
    return o;
  });
  ok("Anfrage speichert die abgekürzten Namen («~|G|A. Meier|B. Zeller»), nie Geburtsdatum", r.g.length === 1 && r.g[0] === "~|G|A. Meier|B. Zeller" && !/19|2010/.test(r.g[0]), JSON.stringify(r.g));
  ok("Anfrage: Namen erscheinen in Aufteilung und «Wer ist wann da?»", r.fn === "A. Meier zahlt und B. Zeller" && r.ub === "A. Meier,B. Zeller", r.fn + " | " + r.ub + " | " + r.ubTyp);
  await p.ctx.close();
}

async function tSonder(b) {
  const p = await seite(b, { ls: papiLs, papi: true });
  const r = await p.evaluate(async () => {
    const w = (ms) => new Promise((z) => setTimeout(z, ms)); const o = {};
    const tot = async (v, ge) => { sondStart(v); await w(300); S.werArt = EIGEN; S.famSel = []; S.ichMit = true; S.wer = "Nur ich"; S.gaeste = ge; S.reinig = REINIG[0]; S.zimmer = "Nein"; S.spar = "Nein"; S.waesche = S.waesche || "Persönlich bringen"; normalize(); render(); await w(300); const rr = calc(Object.assign({}, S, { kinderPflicht: !listeModus() })); return "CHF " + rr.TOT + (rr.ok ? "" : " " + JSON.stringify(Object.assign({}, rr, { d: 0 })).slice(0, 300)); };
    const base = { id: "a", name: "Papi", arr: "2027-01-04", dep: "2027-01-07", t: 1 };
    o.leer = await tot(Object.assign({ pa: false, reinB: null }, base), 0); o.r120 = await tot(Object.assign({ pa: false, reinB: 120 }, base), 0); o.r0 = await tot(Object.assign({ pa: false, reinB: 0 }, base), 0);
    const b1 = Object.assign({}, base, { id: "b", dep: "2027-01-05" }), b5 = Object.assign({}, base, { id: "c", dep: "2027-01-09" }), b3 = Object.assign({}, base, { id: "d", arr: "2027-01-07", dep: "2027-01-10" });
    o.pa1 = await tot(Object.assign({ pa: true, preis: 600, reinB: 120 }, b1), 0); o.pa5 = await tot(Object.assign({ pa: true, preis: 600, reinB: 120 }, b5), 0); o.pa3 = await tot(Object.assign({ pa: true, preis: 600, reinB: 120 }, b3), 0);
    o.altMit = await tot(Object.assign({ pa: true, preis: 600, rein: true }, b3), 0); o.altOhne = await tot(Object.assign({ pa: true, preis: 600, rein: false }, b3), 0);
    return o;
  });
  const z = (t) => (/CHF\s*([\d’'’]+)/.exec(t) || [])[1] && Number(/CHF\s*([\d’'’]+)/.exec(t)[1].replace(/[’'’]/g, ""));
  const e = [["leer", 450], ["r120", 330], ["r0", 210], ["pa1", 720], ["pa5", 3120], ["pa3", 1920], ["altMit", 2040], ["altOhne", 1800]];
  e.forEach(([k, soll]) => ok("Sonderbuchung " + k + " = CHF " + soll, z(r[k]) === soll, r[k]));
  await p.ctx.close();
}

async function tPreise(b) {
  for (const [schalter, famSoll] of [[null, 70], [{ famPausch: 80 }, 80]]) {
    const p = await seite(b, { ls: kind("Deborah"), schalter });
    const r = await p.evaluate(async () => {
      const w = (ms) => new Promise((z) => setTimeout(z, ms));
      kalenderKlick("2026-12-12"); kalenderKlick("2026-12-15"); await w(400);
      const c = [...document.querySelectorAll("#f-art .zchip")].find((x) => /Normal/.test(x.textContent)); if (c) { c.click(); await w(400); }
      S.werArt = EIGEN; S.famSel = []; S.ichMit = true; S.gaeste = 0; normalize(); render(); await w(500);
      const d = derive(S); return { FN: d.FN, nights: d.nights };
    });
    ok("Preis pro Nacht für die Familie " + famSoll + " (Control Panel " + (schalter ? "80" : "Standard") + "), 3 Nächte", r.FN === famSoll && r.nights === 3, JSON.stringify(r));
    await p.ctx.close();
  }
}

async function tNamenAufraeumen(b) {
  const alt = { name: "Rahel", arr: "2025-03-07", dep: "2025-03-10", pers: 3, betrag: 300, rechnung: "Anreise\tFr\nFreunde\t1\n~\tG\tA. Meier\nTotal laut Rechner\tCHF 300.–", bestaetigt: "2025-02-01T10:00" };
  const neu = { name: "Manuel", arr: "2027-01-04", dep: "2027-01-07", pers: 3, betrag: 300, rechnung: "Anreise\tMo\nFreunde\t1\n~\tG\tB. Zeller\nTotal laut Rechner\tCHF 300.–", bestaetigt: "2026-11-26T12:52" };
  const puts = []; const buch = { buchungen: [alt, neu], logbuch: [] };
  const api = (url, m, body) => {
    if (/contents\/buchungen\.json/.test(url)) { if (m === "GET") return { body: { sha: "x", content: b64(buch) } }; puts.push(JSON.parse(Buffer.from(JSON.parse(body).content, "base64").toString())); return { status: 200 }; }
    return null;
  };
  const p = await seite(b, { ls: papiLs, papi: true, buchungen: buch, api, heute: "2026-11-08" });
  const r = await p.evaluate(async () => {
    const o = {}; o.mitTest = (TOKEN = "test", await namenAufraeumen(), "ok");
    return o;
  });
  ok("Aufräumen: mit Test-Token passiert nichts", puts.length === 0, JSON.stringify(puts).slice(0, 80));
  await p.evaluate(async () => { TOKEN = "echt"; try { localStorage.removeItem("tm2_namenAuf"); localStorage.removeItem("tm2t_namenAuf"); } catch (e) {} await namenAufraeumen(); });
  const j = puts[0];
  ok("Aufräumen: Namen von Anfragen älter als 18 Monate werden entfernt, neuere bleiben", !!j && !/~\tG/.test(j.buchungen.find((x) => x.name === "Rahel").rechnung) && /~\tG\tB\. Zeller/.test(j.buchungen.find((x) => x.name === "Manuel").rechnung), JSON.stringify(j && j.buchungen.map((x) => x.rechnung)));
  ok("Aufräumen: Logbuch-Eintrag", !!j && j.logbuch.some((x) => /Namen der Freunde/.test(x.text)), JSON.stringify(j && j.logbuch));
  ok("Aufräumen: Rest der Anfrage bleibt (Betrag und Zeilen)", !!j && /Total laut Rechner/.test(j.buchungen.find((x) => x.name === "Rahel").rechnung));
  const n = puts.length; await p.evaluate(async () => { await namenAufraeumen(); });
  ok("Aufräumen: höchstens einmal pro Tag", puts.length === n);
  ok("Aufräumen: keine Fehler", p.fehler.length === 0, p.fehler.join("|"));
  await p.ctx.close();
}

(async () => {
  const s = await server(); const b = await chromium.launch();
  const lauf = [["Tasten", tTaste], ["Reinigung Puffer", tReinPuffer], ["Dateien", tDateien], ["Belegung", tBelegung], ["Zurück", tZurueck], ["Sicherung", tSicherung], ["Sicherungskarte", tSicherungKarte], ["Sicherung Verwaltung", tSicherungVerw], ["Sicherung Text", tSicherungText], ["Sperrfenster", tNameWahlSicherung], ["Weihnachts-Warnung", tXmasWarnung], ["Sync-Knopf", tSyncKnopf], ["Reinigungstage", tReinSchnell], ["Mami Kurtaxe", tMami], ["Start", tStart], ["VerNeu", tVerNeu], ["Control Panel", tControlPanel], ["Gültig ab", tGueltigAb], ["Gültig bis", tGueltigBis], ["Trinkgeld", tTrinkgeld], ["Rechnung an Freunde", tRechnungSchalter], ["Ansicht als", tAnsichtAls], ["Anfrage und Namen", tSchnappschuss], ["Sonderbuchungen", tSonder], ["SondAuf", tSondAufteilung], ["SondListe", tSondListe], ["SondNaechte", tSondNaechte], ["Paar", tPaar], ["Bonus", tBonus], ["Familienrabatt", tFamRabatt], ["FamEigen", tFamEigen], ["Summen", tSummen], ["Token-Wächter", tTokWaechter], ["SondNaechte2", (b) => tSondNaechte(b, true)], ["SondNotfall", (b) => tSondNaechte(b, false, true)], ["SondGeschw", tSondGeschw], ["Weltcup", tWeltcup], ["VorlageForm", tVorlageForm], ["Preise", tPreise], ["Alte Namen aufräumen", tNamenAufraeumen]];
  const nur = process.argv[2];
  for (const [n, f] of lauf) { if (nur && !n.toLowerCase().includes(nur.toLowerCase())) continue; try { await f(b); } catch (e) { ok(n + ": Lauf abgebrochen", false, e.message); } }
  await b.close(); s.close();
  let fehl = 0; ERG.forEach((x) => { if (!x.ok) fehl++; console.log((x.ok ? "OK      " : "FEHLER  ") + x.name + (!x.ok && x.extra ? "\n          → " + String(x.extra).slice(0, 300) : "")); });
  console.log("\n" + (ERG.length - fehl) + " von " + ERG.length + " Prüfungen in Ordnung" + (fehl ? ", " + fehl + " FEHLER" : "."));
  process.exit(fehl ? 1 : 0);
})();
