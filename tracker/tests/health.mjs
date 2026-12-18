// BERMO Tracker health check. One command, one verdict.
//
//   node tracker/tests/health.mjs            run everything
//   node tracker/tests/health.mjs --live     only the live checks (fast)
//
// What it checks:
//   1. the code: every test suite in this repo (app, week plan, ChatGPT
//      link, accounts in a real browser, database access rules, sync)
//   2. the live app: every address in LIVE below answers and serves the
//      files the app needs
//   3. the database (only once tracker/cloud-config.js is filled in):
//      Supabase answers, sign-in service is up, and a signed-out visitor
//      still cannot read or write anything
//
// It writes tracker/tests/health-report/last.txt and last.json (both
// ignored by git) and exits 1 if anything failed. It never changes the
// app, the database or any account. It sends no email itself: the weekly
// scheduled task reads the report and files the email.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const OUT = path.join(HERE, "health-report");
const LIVE_ONLY = process.argv.includes("--live");

// Where the app is served. Add the Vercel address here once it exists.
const LIVE = (() => {
  // HEALTH_LIVE_FILE lets a test point the check at a different list (used to prove a dead address is caught).
  try{ return JSON.parse(fs.readFileSync(process.env.HEALTH_LIVE_FILE || path.join(HERE, "health-live.json"), "utf8")); }
  catch(e){ return []; }
})();
const FILES = ["index.html", "app.js", "styles.css", "theme.js", "cloud-core.js", "cloud-config.js", "sw.js", "manifest.json", "vendor/supabase.js"];

const checks = [];   // { group, name, ok, note }
const add = (group, name, ok, note) => { checks.push({ group, name, ok: !!ok, note: note || "" }); };
const localVersion = (() => { const v = />v(\d+)</.exec(fs.readFileSync(path.join(ROOT, "tracker", "index.html"), "utf8")); return v ? "v" + v[1] : "v?"; })();

function run(cmd, args, opts){
  return new Promise((resolve) => {
    const p = spawn(cmd, args, Object.assign({ cwd: ROOT, env: process.env }, opts || {}));
    let out = "";
    p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
    const timer = setTimeout(() => { out += "\n[timed out after 10 minutes]"; p.kill("SIGKILL"); }, 10 * 60 * 1000);
    p.on("close", (code) => { clearTimeout(timer); resolve({ code, out }); });
    p.on("error", (e) => { clearTimeout(timer); resolve({ code: 1, out: String(e) }); });
  });
}
const portOpen = (port) => new Promise((resolve) => {
  const s = net.connect(port, "127.0.0.1");
  s.on("connect", () => { s.destroy(); resolve(true); });
  s.on("error", () => resolve(false));
});
const lastLines = (text, n) => text.trim().split("\n").slice(-n).join("\n");

// ---------------------------------------------------------------- 1. code
async function codeSuites(){
  const tdir = path.join(ROOT, "supabase", "tests");
  if(!fs.existsSync(path.join(tdir, "node_modules", "playwright"))){
    add("code", "test tools installed", false, "Run: cd supabase/tests && npm install");
    return;
  }
  const env = Object.assign({}, process.env, { CI: "1", NODE_PATH: path.join(tdir, "node_modules") });
  let server = null;
  if(!(await portOpen(8901))){
    server = spawn("python3", ["-m", "http.server", "8901", "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
    for(let i = 0; i < 40 && !(await portOpen(8901)); i++) await new Promise(r => setTimeout(r, 250));
  }
  const suites = [
    ["app: every screen opens and logs (smoke)", "node", ["tracker/tests/smoke.js"], {}],
    ["app: week plan", "node", ["tracker/tests/week.js"], {}],
    ["ChatGPT link rules", "node", ["tracker/tests/gpt-core.mjs"], {}],
    ["accounts in a real browser: sign in, new phone, shared device, gym", "node", ["tracker/tests/cloud.js"], {}],
    ["database: who can read and write what", "node", ["rls.mjs"], { cwd: tdir }],
    ["database: sync between devices and coaches", "node", ["e2e.mjs"], { cwd: tdir }],
  ];
  try{
    for(const [name, cmd, args, opts] of suites){
      const r = await run(cmd, args, Object.assign({ env }, opts));
      const tallies = lastLines(r.out, 6).match(/\b\d+\s*\/\s*\d+\b/g) || [];
      const tally = (tallies[tallies.length - 1] || "").replace(/\s/g, "");
      const fails = r.out.split("\n").filter(l => /^FAIL/.test(l)).slice(0, 8).join("\n");
      add("code", name, r.code === 0, r.code === 0 ? tally : (tally + "\n" + (fails || lastLines(r.out, 12))).trim());
    }
  } finally {
    if(server) server.kill();   // only the server this script started
  }
}

// ---------------------------------------------------------------- 2. live
async function get(url, init){
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try{ const res = await fetch(url, Object.assign({ signal: ctl.signal, redirect: "follow" }, init || {})); const text = await res.text(); return { status: res.status, text }; }
  catch(e){ return { status: 0, text: String(e && e.message || e) }; }
  finally{ clearTimeout(timer); }
}
async function liveChecks(){
  if(!LIVE.length){ add("live", "an address to check", false, "tracker/tests/health-live.json lists no addresses"); return; }
  for(const site of LIVE){
    const base = site.url.replace(/\/?$/, "/");
    const page = await get(base);
    const v = (/>v(\d+)</.exec(page.text) || [])[1];
    add("live", `${site.name}: opens`, page.status === 200 && /BERMO/.test(page.text), page.status === 200 ? "v" + (v || "?") : "HTTP " + page.status + " " + page.text.slice(0, 120));
    if(page.status !== 200) continue;
    if(site.expectCurrent && v && "v" + v !== localVersion) add("live", `${site.name}: is the current version`, false, `live is v${v}, this folder is ${localVersion}`);
    const missing = [];
    for(const f of FILES){
      if(site.since && (f === "cloud-core.js" || f === "cloud-config.js" || f === "vendor/supabase.js") && Number(v || 0) < site.since) continue;
      const r = await get(base + f);
      if(r.status !== 200 || r.text.length < 20) missing.push(f + " (" + (r.status || "no answer") + ")");
    }
    add("live", `${site.name}: serves every file the app needs`, !missing.length, missing.join(", "));
  }
}

// ---------------------------------------------------------------- 3. database
function cloudConfig(){
  const src = fs.readFileSync(path.join(ROOT, "tracker", "cloud-config.js"), "utf8");
  const url = (/url:\s*"([^"]*)"/.exec(src) || [])[1] || "";
  const anonKey = (/anonKey:\s*"([^"]*)"/.exec(src) || [])[1] || "";
  return { url: url.replace(/\/$/, ""), anonKey };
}
async function databaseChecks(){
  const { url, anonKey } = cloudConfig();
  if(!url || !anonKey){ add("database", "nothing to check yet", true, "accounts are not switched on: tracker/cloud-config.js is empty, so there is no database"); return; }
  if(/service_role/.test(Buffer.from((anonKey.split(".")[1] || ""), "base64").toString("utf8"))){
    add("database", "the key in the app is the public one", false, "cloud-config.js holds a service_role key. Remove it now and rotate the key in Supabase.");
    return;
  }
  const h = { apikey: anonKey, authorization: "Bearer " + anonKey, "content-type": "application/json" };
  const health = await get(url + "/auth/v1/health", { headers: h });
  add("database", "sign-in service answers", health.status === 200, health.status === 200 ? "" : "HTTP " + health.status + " " + health.text.slice(0, 160));
  const settings = await get(url + "/auth/v1/settings", { headers: h });
  if(settings.status === 200){
    let s = {}; try{ s = JSON.parse(settings.text); }catch(e){ s = {}; }
    add("database", "email sign-up is on", s.external && s.external.email === true, s.external && s.external.email === true ? "" : "Email provider is off in Supabase, Authentication, Providers");
  }
  // A signed-out visitor must get nothing from any table, and no function may run for them.
  const leaks = [];
  for(const t of ["profiles", "user_docs", "gyms", "gym_memberships", "gym_docs", "gym_member_links", "gym_invites", "gym_join_failures"]){
    const r = await get(url + "/rest/v1/" + t + "?select=*&limit=1", { headers: h });
    let rows = null; try{ rows = JSON.parse(r.text); }catch(e){ rows = null; }
    if(r.status === 0) leaks.push(t + ": no answer (" + r.text.slice(0, 60) + ")");
    else if(r.status === 404) leaks.push(t + ": table is missing, the migration has not been run");
    else if(Array.isArray(rows) && rows.length) leaks.push(t + ": a signed-out visitor can read rows");
  }
  add("database", "a signed-out visitor can read nothing", !leaks.length, leaks.join("; "));
  const w = await get(url + "/rest/v1/user_docs", { method: "POST", headers: h, body: JSON.stringify({ user_id: "00000000-0000-0000-0000-000000000000", kind: "day", key: "health-check", data: {} }) });
  add("database", "a signed-out visitor can write nothing", w.status >= 400 || w.status === 0 ? w.status !== 0 : false, w.status >= 400 ? "" : "HTTP " + w.status + ": a write was accepted");
  const f = await get(url + "/rest/v1/rpc/my_gyms", { method: "POST", headers: h, body: "{}" });
  add("database", "functions refuse a signed-out visitor", f.status >= 400 || f.text.trim() === "[]" || f.text.trim() === "null", f.status >= 400 ? "" : f.text.slice(0, 120));
}

// ---------------------------------------------------------------- report
const started = new Date();
if(!LIVE_ONLY) await codeSuites();
await liveChecks();
await databaseChecks();

const failed = checks.filter(c => !c.ok);
const lines = [];
lines.push(`BERMO Tracker health check, ${started.toISOString().slice(0, 16).replace("T", " ")} UTC`);
lines.push(failed.length ? `RESULT: ${failed.length} of ${checks.length} checks FAILED` : `RESULT: all ${checks.length} checks passed`);
lines.push(`This folder is ${localVersion}.${LIVE_ONLY ? " Live checks only." : ""}`);
for(const group of ["code", "live", "database"]){
  const g = checks.filter(c => c.group === group); if(!g.length) continue;
  lines.push("", group.toUpperCase());
  for(const c of g){ lines.push(`  ${c.ok ? "ok  " : "FAIL"}  ${c.name}`); if(c.note) c.note.split("\n").forEach(n => lines.push("          " + n)); }
}
const text = lines.join("\n") + "\n";
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "last.txt"), text);
fs.writeFileSync(path.join(OUT, "last.json"), JSON.stringify({ at: started.toISOString(), ok: !failed.length, version: localVersion, liveOnly: LIVE_ONLY, failed: failed.map(c => c.group + ": " + c.name), checks }, null, 2));
process.stdout.write(text);
process.exit(failed.length ? 1 : 0);
