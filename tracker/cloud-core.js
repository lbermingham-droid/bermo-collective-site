/* BERMO TRACKER — cloud sync core.
   Pure logic only: no DOM, no network, no storage. The app (app.js, CLOUD
   block) and the tests (tracker/tests/cloud-core.mjs, supabase/tests/) both
   load this file. Everything that decides what gets sent, what gets kept
   and how two devices are merged lives here so it can be tested.

   Model: the saved state is split into small documents.
     personal  day:<YYYY-MM-DD>      one day of the log
               meta:<key>            one settings block (profile, goals, ...)
               meta:plan/<week>      one planned week
     gym       member:<id>           one roster entry
               workout:<id>          one saved workout
               plan:<date>           the class workout for a date
               mday:<member>|<date>  one member's rows + attendance for a date
   Each document has a server revision. A device only overwrites the
   server copy when it last saw the same revision; otherwise the two
   copies are merged, and the merge never drops a logged item. */
(function(root, factory){
  const api = factory();
  if(typeof module === "object" && module.exports) module.exports = api;
  else root.BERMO_CLOUD_CORE = api;
})(typeof self !== "undefined" ? self : this, function(){
"use strict";

// Never leave the device: other people's data, device prefs, big photos.
const LOCAL_ONLY = { days:1, coach:1, gpt:1, ai:1, exPhotos:1, ui:1, schema:1, cloud:1 };
// Top-level objects that are stored one document per sub-key.
const SPLIT = { plan:1 };
const MAX_DOC_CHARS = 500000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function stable(v){
  if(v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
  if(Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  const keys = Object.keys(v).filter(k => v[k] !== undefined).sort();
  return "{" + keys.map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
}
// cyrb53: fast, well-distributed 53-bit string hash.
function hash(str){
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for(let i = 0; i < str.length; i++){
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
const docHash = (data) => hash(stable(data));
const idOf = (d) => d.kind + ":" + d.key;
const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

// ---------------------------------------------------------------- personal
function isEmptyDay(d){
  if(!d || typeof d !== "object") return true;
  for(const k of Object.keys(d)){
    const v = d[k];
    if(k === "meals"){
      if(v && Object.values(v).some(a => Array.isArray(a) && a.length)) return false;
    } else if(Array.isArray(v)){ if(v.length) return false; }
    else if(v && typeof v === "object"){ if(Object.keys(v).length) return false; }
    else if(v) return false;
  }
  return true;
}

function stateToUserDocs(state){
  const out = {};
  const put = (kind, key, v) => { out[kind + ":" + key] = { kind, key, data: { v: clone(v) } }; };
  const days = (state && state.days) || {};
  for(const k of Object.keys(days)){ if(DAY_RE.test(k) && !isEmptyDay(days[k])) put("day", k, days[k]); }
  for(const k of Object.keys(state || {})){
    if(LOCAL_ONLY[k] || k[0] === "_" || k.length > 40 || k.includes("/")) continue;
    const v = state[k];
    if(v === undefined || typeof v === "function") continue;
    if(SPLIT[k] && v && typeof v === "object" && !Array.isArray(v)){
      for(const sub of Object.keys(v)){ if(sub.length <= 30 && !sub.includes("/")) put("meta", k + "/" + sub, v[sub]); }
    } else put("meta", k, v);
  }
  return out;
}

// Open screens hold references to pieces of the state (today's day object,
// the profile). Replacing those objects would leave the screen writing to
// a copy nobody saves, so server data is written INTO the existing object.
function assignInPlace(holder, key, v){
  const cur = holder[key];
  if(Array.isArray(cur) && Array.isArray(v)){ cur.length = 0; v.forEach(x => cur.push(x)); return; }
  if(cur && v && typeof cur === "object" && typeof v === "object" && !Array.isArray(cur) && !Array.isArray(v)){
    Object.keys(cur).forEach(k => { if(!(k in v)) delete cur[k]; });
    Object.keys(v).forEach(k => assignInPlace(cur, k, v[k]));
    return;
  }
  holder[key] = v;
}

function applyUserDoc(state, doc){
  const v = doc.deleted ? undefined : clone(doc.data && doc.data.v);
  if(doc.kind === "day"){
    if(!DAY_RE.test(doc.key)) return;
    if(!state.days) state.days = {};
    if(v === undefined) delete state.days[doc.key]; else assignInPlace(state.days, doc.key, v);
    return;
  }
  if(doc.kind !== "meta") return;
  const parts = doc.key.split("/");
  if(LOCAL_ONLY[parts[0]]) return;
  if(parts.length === 2 && SPLIT[parts[0]]){
    if(!state[parts[0]] || typeof state[parts[0]] !== "object") state[parts[0]] = {};
    if(v === undefined) delete state[parts[0]][parts[1]]; else assignInPlace(state[parts[0]], parts[1], v);
  } else if(parts.length === 1){
    if(v === undefined) delete state[parts[0]]; else assignInPlace(state, parts[0], v);
  }
}

// ---------------------------------------------------------------- gym
function coachToGymDocs(coach){
  const out = {};
  const put = (kind, key, v) => { out[kind + ":" + key] = { kind, key, data: { v: clone(v) } }; };
  const c = coach || {};
  const ids = {};
  (c.members || []).forEach(m => { if(m && m.id && !String(m.id).includes("|")){ ids[m.id] = 1; put("member", String(m.id), m); } });
  (c.workouts || []).forEach(w => { if(w && w.id) put("workout", String(w.id), w); });
  Object.keys(c.plan || {}).forEach(date => { if(DAY_RE.test(date) && c.plan[date]) put("plan", date, c.plan[date]); });
  const seen = {};
  Object.keys(c.logs || {}).forEach(mid => { if(!ids[mid]) return;
    Object.keys(c.logs[mid] || {}).forEach(date => { if(DAY_RE.test(date)) seen[mid + "|" + date] = 1; }); });
  Object.keys(c.att || {}).forEach(date => { if(!DAY_RE.test(date)) return;
    Object.keys(c.att[date] || {}).forEach(mid => { if(ids[mid] && c.att[date][mid]) seen[mid + "|" + date] = 1; }); });
  Object.keys(seen).forEach(k => {
    const [mid, date] = k.split("|");
    const rows = ((c.logs || {})[mid] || {})[date] || [];
    const present = !!((c.att || {})[date] || {})[mid];
    if(rows.length || present) put("mday", k, { rows, present });
  });
  return out;
}

function applyGymDoc(coach, doc){
  const v = doc.deleted ? undefined : clone(doc.data && doc.data.v);
  coach.members = coach.members || []; coach.workouts = coach.workouts || [];
  coach.logs = coach.logs || {}; coach.plan = coach.plan || {}; coach.att = coach.att || {};
  if(doc.kind === "member" || doc.kind === "workout"){
    const list = doc.kind === "member" ? coach.members : coach.workouts;
    const i = list.findIndex(x => x && String(x.id) === doc.key);
    if(v === undefined){
      if(i >= 0) list.splice(i, 1);
      if(doc.kind === "member"){
        delete coach.logs[doc.key];
        Object.keys(coach.att).forEach(date => { if(coach.att[date]) delete coach.att[date][doc.key]; });
      }
    } else {
      v.id = doc.key;
      if(i >= 0) assignInPlace(list, i, v); else list.push(v);
      if(doc.kind === "member") list.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    }
  } else if(doc.kind === "plan"){
    if(v === undefined) delete coach.plan[doc.key]; else coach.plan[doc.key] = v;
  } else if(doc.kind === "mday"){
    const [mid, date] = doc.key.split("|");
    if(!mid || !DAY_RE.test(date || "")) return;
    const rows = v && Array.isArray(v.rows) ? v.rows : [];
    if(rows.length){ if(!coach.logs[mid]) coach.logs[mid] = {}; assignInPlace(coach.logs[mid], date, rows); }
    else if(coach.logs[mid]) delete coach.logs[mid][date];
    if(v && v.present){ if(!coach.att[date]) coach.att[date] = {}; coach.att[date][mid] = true; }
    else if(coach.att[date]) delete coach.att[date][mid];
  }
}

// ---------------------------------------------------------------- merge
// Two devices changed the same document. Rule: never drop a logged item.
// "mine" is this device's copy and wins field-by-field; anything only the
// server has is kept.
function unionBy(mine, theirs, keyFn){
  const a = Array.isArray(mine) ? mine : [], b = Array.isArray(theirs) ? theirs : [];
  const seen = new Set(a.map(keyFn));
  return a.concat(b.filter(x => { const k = keyFn(x); if(seen.has(k)) return false; seen.add(k); return true; }));
}
const itemKey = (x) => (x && typeof x === "object" && x.id != null) ? "id:" + x.id : "j:" + stable(x);

function mergeDay(mine, theirs){
  const a = mine || {}, b = theirs || {};
  const out = Object.assign({}, clone(b), clone(a));
  const slots = new Set(Object.keys((a.meals || {})).concat(Object.keys(b.meals || {})));
  out.meals = {};
  slots.forEach(s => { out.meals[s] = unionBy((a.meals || {})[s], (b.meals || {})[s], itemKey); });
  Object.keys(out).forEach(k => {
    if(k === "meals") return;
    if(Array.isArray(a[k]) || Array.isArray(b[k])) out[k] = unionBy(a[k], b[k], itemKey);
  });
  out.water = Math.max(+a.water || 0, +b.water || 0);
  return out;
}

function mergeMeta(key, mine, theirs){
  if(Array.isArray(mine) && Array.isArray(theirs)){
    const byDate = (x) => (x && typeof x === "object" && x.date) ? "d:" + x.date + "|" + (x.type || "") + "|" + (x.id || "") : itemKey(x);
    const out = unionBy(mine, theirs, byDate);
    if(out.every(x => x && x.date)) out.sort((x, y) => x.date < y.date ? -1 : x.date > y.date ? 1 : 0);
    return out;
  }
  if(key === "prs" && mine && theirs && typeof mine === "object" && typeof theirs === "object"){
    const out = clone(theirs);
    Object.keys(mine).forEach(k => {
      const m = mine[k], t = theirs[k];
      const mv = m && typeof m === "object" ? +m.val || 0 : +m || 0, tv = t && typeof t === "object" ? +t.val || 0 : +t || 0;
      if(t == null || mv >= tv) out[k] = clone(m);
    });
    return out;
  }
  if(mine && theirs && typeof mine === "object" && typeof theirs === "object" && !Array.isArray(mine) && !Array.isArray(theirs)){
    return Object.assign({}, clone(theirs), clone(mine));
  }
  return clone(mine);
}

function mergeUserDoc(kind, key, mine, theirs){
  const a = mine && mine.v, b = theirs && theirs.v;
  return { v: kind === "day" ? mergeDay(a, b) : mergeMeta(key.split("/")[0], a, b) };
}

function mergeGymDoc(kind, key, mine, theirs){
  const a = mine && mine.v, b = theirs && theirs.v;
  if(kind === "mday"){
    const rows = unionBy((a || {}).rows, (b || {}).rows, (r) => "n:" + String((r && r.name) || "").toLowerCase());
    return { v: { rows, present: !!((a && a.present) || (b && b.present)) } };
  }
  if(kind === "plan") return { v: a };
  if(a && b && typeof a === "object" && typeof b === "object") return { v: Object.assign({}, clone(b), clone(a)) };
  return { v: clone(a) };
}

// ---------------------------------------------------------------- engine
// shadow[id] = { r: last server revision seen, h: hash at that revision, d: deleted }
function planPush(docs, shadow, schema){
  const out = [], skipped = [];
  for(const id of Object.keys(docs)){
    const d = docs[id], s = shadow[id];
    const str = stable(d.data);
    if(str.length > MAX_DOC_CHARS){ skipped.push(id); continue; }
    const h = hash(str);
    if(s && s.frozen) continue;
    if(!s || s.d || s.h !== h) out.push({ kind: d.kind, key: d.key, data: d.data, deleted: false, base_rev: s ? s.r : 0, schema, _h: h });
  }
  for(const id of Object.keys(shadow)){
    const s = shadow[id];
    if(docs[id] || s.d || s.frozen) continue;
    const i = id.indexOf(":");
    out.push({ kind: id.slice(0, i), key: id.slice(i + 1), data: {}, deleted: true, base_rev: s.r, schema, _h: "" });
  }
  return { out, skipped };
}

// One server document meets the local copy. Returns "applied" | "merged" |
// "kept" | "skip".
function reconcile(sd, docs, shadow, apply, merge){
  const id = idOf(sd), s = shadow[id], local = docs[id];
  if(s && s.frozen) return "skip";
  if(s && sd.rev <= s.r) return "skip";
  const localHash = local ? docHash(local.data) : null;
  const clean = (!s && !local) || (s && s.d && !local) || (s && !s.d && local && s.h === localHash);
  const serverShadow = { r: sd.rev, h: sd.deleted ? "" : docHash(sd.data), d: !!sd.deleted };
  if(clean){
    apply({ kind: sd.kind, key: sd.key, data: sd.data, deleted: !!sd.deleted });
    shadow[id] = serverShadow;
    return "applied";
  }
  if(local && sd.deleted){            // changed here, deleted there: keep it
    shadow[id] = { r: sd.rev, h: "", d: true };
    return "kept";
  }
  if(!local){                         // deleted here, changed there: keep it
    if(!sd.deleted) apply({ kind: sd.kind, key: sd.key, data: sd.data, deleted: false });
    shadow[id] = serverShadow;
    return "applied";
  }
  // First contact (this device has never synced this document): the saved
  // copy wins field by field, and anything only this device has is added.
  // Without this, a fresh install's blank defaults overwrote the account.
  const merged = s ? merge(sd.kind, sd.key, local.data, sd.data) : merge(sd.kind, sd.key, sd.data, local.data);
  apply({ kind: sd.kind, key: sd.key, data: merged, deleted: false });
  shadow[id] = serverShadow;          // if merged differs, the next push sends it
  return "merged";
}

/* Run one full sync for a space.
   sp = {
     getDocs(): map of id -> {kind,key,data}      (rebuilt from the live state)
     applyDoc(doc): write one document into the live state
     merge(kind,key,mine,theirs)
     shadow, cursor                                (persisted by the caller)
     pull(since, limit) -> { now, docs:[...] }
     push(batch) -> [{kind,key,rev,ok,data?,deleted?,newer_schema?}]
     schema, canPush (false for a gym member: read only)
   } */
async function syncSpace(sp){
  const stats = { applied: 0, merged: 0, pushed: 0, conflicts: 0, skipped: [], needsUpdate: false };
  const LIMIT = sp.pageSize || 500;
  // SAFETY NET 1. This device has synced before but now holds a blank,
  // never-set-up state: its storage was cleared or a save was lost. Treat
  // it as a brand new device (take the saved copy), never as "the person
  // deleted everything".
  if(!sp.allowMassDelete && !sp._restoring && typeof sp.lostLocal === "function"
     && Object.keys(sp.shadow).length && sp.lostLocal()){
    Object.keys(sp.shadow).forEach(id => { delete sp.shadow[id]; });
    sp.cursor = null;
    stats.restored = true;
  }
  for(let page = 0; page < 400; page++){
    const res = await sp.pull(sp.cursor || null, LIMIT);
    const list = (res && res.docs) || [];
    if(list.length){
      const docs = sp.getDocs();
      for(const sd of list){
        const r = reconcile(sd, docs, sp.shadow, sp.applyDoc, sp.merge);
        if(r === "applied") stats.applied++; else if(r === "merged"){ stats.merged++; stats.applied++; }
      }
    }
    const last = list.length ? list[list.length - 1].updated_at : null;
    if(list.length < LIMIT || !last || last === sp.cursor){ if(last) sp.cursor = last; break; }
    sp.cursor = last;
  }
  stats.cursor = sp.cursor;
  if(sp.canPush === false) return stats;
  for(let round = 0; round < 5; round++){
    const plan = planPush(sp.getDocs(), sp.shadow, sp.schema || 3);
    stats.skipped = plan.skipped;
    // SAFETY NET 2. If this device suddenly wants to delete a large share of
    // what is saved (its storage was cleared, a save was corrupted, someone
    // tapped "clear"), that is far more likely a broken device than a real
    // wish. Do not delete: forget the bookkeeping and take the saved copy
    // back instead. A deliberate wipe passes allowMassDelete.
    if(round === 0 && !sp.allowMassDelete){
      const live = Object.keys(sp.shadow).filter(id => !sp.shadow[id].d).length;
      const dels = plan.out.filter(o => o.deleted).length;
      if(dels >= 3 && dels > live * 0.3){
        Object.keys(sp.shadow).forEach(id => { delete sp.shadow[id]; });
        sp.cursor = null;
        const again = await syncSpace(Object.assign({}, sp, { allowMassDelete: true, _restoring: true }));
        if(again.cursor !== undefined) sp.cursor = again.cursor;
        again.restored = true;
        return again;
      }
    }
    if(!plan.out.length) break;
    let conflicts = 0;
    for(let i = 0; i < plan.out.length; i += 100){
      const batch = plan.out.slice(i, i + 100);
      const results = await sp.push(batch.map(b => ({ kind: b.kind, key: b.key, data: b.data, deleted: b.deleted, base_rev: b.base_rev, schema: b.schema })));
      const byId = {}; batch.forEach(b => { byId[idOf(b)] = b; });
      let docs = null;
      for(const r of (results || [])){
        const id = idOf(r), sent = byId[id];
        if(!sent) continue;
        if(r.ok){ sp.shadow[id] = { r: r.rev, h: sent._h, d: sent.deleted }; stats.pushed++; continue; }
        conflicts++; stats.conflicts++;
        if(r.newer_schema){ stats.needsUpdate = true; sp.shadow[id] = { r: r.rev, h: sent._h, d: false, frozen: true }; continue; }
        docs = docs || sp.getDocs();
        const out = reconcile({ kind: r.kind, key: r.key, rev: r.rev, data: r.data, deleted: r.deleted }, docs, sp.shadow, sp.applyDoc, sp.merge);
        if(out === "merged" || out === "applied") stats.applied++;
        if(out === "merged") stats.merged++;
      }
    }
    if(!conflicts) break;
  }
  return stats;
}

// ------------------------------------------------- a member's own class log
// Which of my coach-entered class days should be (re)written into my own
// log. applied = { [key]: hash } of what was written last time.
function planMemberApply(gymDocs, memberId, applied, today){
  const out = [];
  for(const id of Object.keys(gymDocs)){
    const d = gymDocs[id];
    if(d.kind !== "mday") continue;
    const [mid, date] = d.key.split("|");
    if(mid !== memberId || !DAY_RE.test(date || "") || (today && date > today)) continue;
    const v = (d.data && d.data.v) || {};
    const rows = (Array.isArray(v.rows) ? v.rows : []).filter(r => r && r.name && !r.planned && (+r.reps || 0) > 0);
    const h = docHash({ rows, present: !!v.present });
    if(applied[d.key] === h) continue;
    out.push({ key: d.key, date, rows: v.present ? rows : [], hash: h });
  }
  for(const key of Object.keys(applied)){
    if(!gymDocs["mday:" + key] && key.split("|")[0] === memberId) out.push({ key, date: key.split("|")[1], rows: [], hash: null });
  }
  return out;
}

return {
  LOCAL_ONLY, MAX_DOC_CHARS, stable, hash, docHash, idOf, isEmptyDay, assignInPlace,
  stateToUserDocs, applyUserDoc, coachToGymDocs, applyGymDoc,
  mergeDay, mergeMeta, mergeUserDoc, mergeGymDoc, unionBy,
  planPush, reconcile, syncSpace, planMemberApply,
};
});
