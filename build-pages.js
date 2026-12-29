#!/usr/bin/env node
/* ExactRole — static country page builder + Zorky CSV importer
   Usage:
     node build-pages.js                      # regenerate pages/ from countries.json
     node build-pages.js --csv <file.csv>     # import Zorky CSV -> countries.json, then build
*/
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const PAGES_DIR = path.join(ROOT, "pages");
const TEMPLATE = path.join(PAGES_DIR, "country.html");
const DATA_FILE = path.join(ROOT, "countries.json");

/* ------------------------------------------------------------------ */
/* CSV parsing                                                        */
/* ------------------------------------------------------------------ */
function parseCSV(text){
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++){
    const ch = text[i];
    if (inQuotes){
      if (ch === '"'){
        if (text[i+1] === '"'){ field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ","){ row.push(field); field = ""; }
      else if (ch === "\n"){ row.push(field); rows.push(row); row = []; field = ""; }
      else if (ch === "\r"){ /* skip */ }
      else field += ch;
    }
  }
  if (field !== "" || row.length){ row.push(field); rows.push(row); }
  return rows.filter(r => r.length && r.some(c => c.trim() !== ""));
}

function toObject(rows){
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim().toLowerCase().replace(/[^a-z0-9]+/g,"_"));
  return rows.slice(1).map(r => {
    const o = {};
    head.forEach((h,i)=>{ o[h] = (r[i] !== undefined ? r[i] : "").trim(); });
    return o;
  });
}

/* Accepts many plausible Zorky CSV column names. */
function pick(o, names, fallback){
  for (const n of names){
    if (o[n] !== undefined && o[n] !== "") return o[n];
  }
  return fallback;
}
function toNum(v, fallback){
  if (v === undefined || v === null || v === "") return fallback;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g,""));
  return Number.isFinite(n) ? n : fallback;
}
function toPct(v, fallback){
  if (v === undefined || v === null || v === "") return fallback;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g,""));
  if (!Number.isFinite(n)) return fallback;
  return n > 1 ? n : n * 100;
}

const FLAG_FALLBACK = {
  DE:"🇩🇪", PL:"🇵🇱", NL:"🇳🇱", ES:"🇸🇪", PT:"🇵🇹", CZ:"🇨🇿", CA:"🇨🇦",
  AE:"🇦🇪", JP:"🇯🇵", GE:"🇬🇪", IE:"🇮🇪", SG:"🇸🇬", US:"🇺🇸", GB:"🇬🇧",
  FR:"🇫🇷", IT:"🇮🇹", AT:"🇦🇹", CH:"🇨🇭", SE:"🇸🇪", NO:"🇳🇴", DK:"🇩🇰",
  FI:"🇫🇮", EE:"🇪🇪", LV:"🇱🇻", LT:"🇱🇹", HR:"🇭🇷", SI:"🇸🇮", SK:"🇸🇰",
  HU:"🇭🇺", RO:"🇷🇴", BG:"🇧🇬", GR:"🇬🇷", IL:"🇮🇱", IN:"🇮🇳", BR:"🇧🇷",
  MX:"🇲🇽", AR:"🇦🇷", CO:"🇨🇴", AU:"🇦🇺", NZ:"🇳🇿", ZA:"🇿🇦", TR:"🇹🇷",
  UA:"🇺🇦", KZ:"🇰🇿", TH:"🇹🇭", VN:"🇻🇳", MY:"🇲🇾", ID:"🇮🇩", PH:"🇵🇭",
  CN:"🇨🇳", HK:"🇭🇰", TW:"🇹🇼"
};

function csvToCountries(rows){
  return rows.map(function(o){
    const code = String(pick(o,["code","iso","iso2","country_code","alpha2","alpha_2"],"")).trim().toUpperCase();
    const name = pick(o,["name","country","country_name","title"], code);
    const office = toNum(pick(o,["office","office_count","onsite","on_site","onsite_count"],0),0);
    const hybrid = toNum(pick(o,["hybrid","hybrid_count"],0),0);
    const remote = toNum(pick(o,["remote","remote_count","remote_jobs"],0),0);
    const jobs   = toNum(pick(o,["jobs","vacancies","job_count","openings","total","count"],0),0);
    const remotePct = toPct(pick(o,["remote_pct","remote_percent","remote_percentage"], remote), 0);
    const salary = toNum(pick(o,["median_salary","median_salary_usd","median_salary_local","salary"],0),0);

    const c = {
      code: code,
      name: name,
      flag: pick(o,["flag","flag_emoji","emoji"], FLAG_FALLBACK[code] || "🌍"),
      jobs: jobs, office: office, hybrid: hybrid,
      remoteCount: remote, remotePct: remotePct,
      medianSalaryUsd: salary,
      currency: pick(o,["currency","currency_code","curr"],"USD"),
      topRoles: String(pick(o,["top_roles","roles","top_role"],"")).split(/[,;|]/).map(s=>s.trim()).filter(Boolean),
      topStack: String(pick(o,["top_stack","stack","tech_stack","technologies"],"")).split(/[,;|]/).map(s=>s.trim()).filter(Boolean),
      demand:      toNum(pick(o,["demand","demand_score"],70),70),
      salary:      toNum(pick(o,["salary_score","salary"],70),70),
      remote:      toNum(pick(o,["remote_score"],remotePct||70),70),
      visa:        toNum(pick(o,["visa","visa_score"],70),70),
      tech:        toNum(pick(o,["tech","tech_score","technology_score"],70),70),
      english:     toNum(pick(o,["english","english_score"],70),70),
      costOfLiving:toNum(pick(o,["cost_of_living","costofliving","col"],70),70),
      demandNote:  pick(o,["demand_note","note","description"],""),
      weights: {
        demand:0.25, visa:0.2, salary:0.2, remote:0.15,
        tech:0.1, english:0.05, costOfLiving:0.05
      }
    };
    return c;
  }).filter(function(c){ return c.code && c.code.length === 2; });
}

/* ------------------------------------------------------------------ */
/* Country data loading                                               */
/* ------------------------------------------------------------------ */
function readCountries(){
  const raw = JSON.parse(fs.readFileSync(DATA_FILE,"utf8"));
  let list;
  if (Array.isArray(raw)) list = raw;
  else if (Array.isArray(raw.countries)) list = raw.countries;
  else if (raw.countries && typeof raw.countries === "object") list = Object.values(raw.countries);
  else list = [];
  if (!list.length) throw new Error("countries.json has no countries");
  return list;
}

/* ------------------------------------------------------------------ */
/* Build                                                               */
/* ------------------------------------------------------------------ */
function build(){
  if (!fs.existsSync(PAGES_DIR)) fs.mkdirSync(PAGES_DIR, { recursive:true });
  if (!fs.existsSync(TEMPLATE)) {
    console.error("Missing template: " + TEMPLATE);
    process.exit(1);
  }
  const tpl = fs.readFileSync(TEMPLATE,"utf8");
  const countries = readCountries();

  let n = 0;
  countries.forEach(function(raw){
    const code = String(raw.code||"").toLowerCase();
    if (!code) return;
    const c = Object.assign({}, raw);
    if (!c.weights) c.weights = { demand:0.25, visa:0.2, salary:0.2, remote:0.15, tech:0.1, english:0.05, costOfLiving:0.05 };
    const html = tpl
      .split("__TITLE__").join(String(c.name||code))
      .split("__CODE__").join(code)
      .split("__COUNTRY_JSON__").join(JSON.stringify(c));
    fs.writeFileSync(path.join(PAGES_DIR, "country-"+code+".html"), html, "utf8");
    n++;
  });
  console.log("Wrote " + n + " country pages to pages/");
  return n;
}

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */
const args = process.argv.slice(2);
const csvIdx = args.indexOf("--csv");

if (csvIdx !== -1){
  const file = args[csvIdx+1];
  if (!file){ console.error("--csv needs a file path"); process.exit(1); }
  const rows = toObject(parseCSV(fs.readFileSync(file,"utf8")));
  const countries = csvToCountries(rows);
  if (!countries.length){ console.error("No country rows parsed from " + file); process.exit(1); }
  const out = {
    source: "Zorky country CSV: " + path.basename(file),
    updated: new Date().toISOString().slice(0,10),
    countries: countries
  };
  fs.writeFileSync(DATA_FILE, JSON.stringify(out,null,2), "utf8");
  console.log("Imported " + countries.length + " countries into countries.json");
}

build();
