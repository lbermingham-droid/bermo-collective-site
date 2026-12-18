/* BERMO TRACKER — application logic */
(function(){
// Colours come from the theme (tracker/theme.js). Never write an accent or surface hex here; use TC.<key>.
const TC = window.BERMO_TC;
"use strict";

const DATA = window.BERMO_DATA;
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));

// Single-init pipeline: modules queue their setup with onReady(); ONE
// DOMContentLoaded listener (registered at the bottom of this file) runs the
// queue in file order, each step isolated so one failure can't kill the rest.

/* =====================================================================
   CODE MAP (major blocks, in file order)
   ---------------------------------------------------------------------
    1. Init helpers (onReady / on) + storage + state
    2. Onboarding wizard + gate
    3. Tabs (goBase) + renderAll dispatch + toast/modal helpers
    4. Nutrition: totals, water, food modal (search/quicklog/templates/
       AI/barcode), meal render, quick chips
    5. Dashboard base render + activity (autoComputeActivity, rings)
    6. Activity log modal (Apple Watch snap) + macro calculator
    7. Fitness: WODs, lift modal, PRs (1/2/3/5RM), session lists
    8. Plan: weekly planner, plan-day modal (exercise schemes), programs
    9. Detail overlay (Day/Week/Month/90D/Year drill-down)
   10. Settings, AI setup (BYOK legacy), history/export
   11. Brain Dump (server ai-parse) + review/apply
   12. Workout Session overlay (live set logger + rest timer)
   13. Body Part Coverage + trends/insight engine + symptoms + cycle
   14. Reminders + smart banners + accountability callouts
   15. IRON deck (4-ring today/week + hit/fail strips)
   16. Cardio logger (MET) · Workout Library (builder/assign/start)
   17. Home cards (Today's Nutrition, Workouts This Week) · Goals view
   18. Muscle Map v2 + partsForExercise + sub-navs (fitness/nutrition)
   19. v9: section rings, training-volume progress, nutrients table,
       body composition
   20. PIPELINES (composed renders — extend HERE) + single init runner
   ===================================================================== */

const INIT_QUEUE = [];
function onReady(fn){ INIT_QUEUE.push(fn); }

// Bind an event to an element if it exists; warn (don't crash) if it doesn't.
// Static UI evolves — a removed element must never take down the whole init.
function on(sel, evt, fn){
  const el = document.querySelector(sel);
  if(el) el.addEventListener(evt, fn);
  else console.warn("[bermo] missing element for binding:", sel);
  return el;
}


// ---------- STORAGE ----------
// DEMO MODE (v64): /tracker/?demo=gym is the public showcase on the
// marketing site. It uses its own storage key, starts from a made-up gym
// on every load, and never reads or writes the real tracker's data.
const DEMO = /[?&]demo=gym\b/.test(location.search);
// ACCOUNTS (v69): when someone is signed in on this device their log lives
// under their own key, so two people sharing a phone or a front-desk tablet
// never see each other's data. Signed out = the original key, unchanged.
const CLOUD_UID = DEMO ? "" : (() => { try{ return localStorage.getItem("bermo.cloud.uid") || ""; }catch(e){ return ""; } })();
const KEY = DEMO ? "bermo.tracker.demo" : (CLOUD_UID ? "bermo.tracker.u." + CLOUD_UID : "bermo.tracker.v1");
const SCHEMA = 3;
// Every saved shape change gets a migration here. Without this, an old
// phone opening a new build got silently wrong numbers, not an error.
function migrate(st){
  if(!st || typeof st !== "object") return defaultState();
  const from = st.schema || 1;
  if(from < 2){
    // v2: plan days carry lines[]; exercises carry sets[] (v42/v45)
    Object.values(st.plan || {}).forEach(wk => Object.values(wk || {}).forEach(d => {
      if(!d || typeof d !== "object") return;
      if(Array.isArray(d.exercises)) d.exercises.forEach(e => { if(e && !Array.isArray(e.sets)) e.sets = []; });
    }));
  }
  if(from < 3){
    // v3: every day has the four meal slots and a sessions array
    Object.values(st.days || {}).forEach(d => {
      if(!d || typeof d !== "object") return;
      d.meals = d.meals || {}; ["breakfast","lunch","dinner","snacks"].forEach(m => { if(!Array.isArray(d.meals[m])) d.meals[m] = []; });
      if(!Array.isArray(d.sessions)) d.sessions = [];
    });
    st.ui = st.ui || {}; st.profile = st.profile || {}; st.goals = st.goals || {};
  }
  st.schema = SCHEMA;
  return st;
}
function load(){
  if(DEMO){ const st = migrate(defaultState()); st.profile = Object.assign(st.profile, { name:"Maya", sex:"female", onboarded:true }); st.ui = Object.assign(st.ui || {}, { mmSex:"female", hmPeriod:"month" }); return st; }
  try{ const raw = localStorage.getItem(KEY); if(raw) return migrate(JSON.parse(raw)); }
  catch(e){ _report("load", e); }
  return migrate(defaultState());
}
let state = load();

// ---- ERROR REPORTING: never silent. Last 30 errors are kept on the
// state and shown in Settings → Diagnostics, so "it broke" has a trace.
function _report(where, err){
  try{
    const list = (window.__errs = window.__errs || []);
    list.push({ t: Date.now(), where, msg: String(err && err.message || err).slice(0, 300) });
    if(list.length > 30) list.shift();
    console.warn("[bermo]", where, err);
  }catch(x){}
}
window.addEventListener("error", (e) => _report("window", e.error || e.message));
window.addEventListener("unhandledrejection", (e) => _report("promise", e.reason));
// A bare setItem was the single most dangerous line in this app. Browser
// storage is 5-10MB; exercise photos are base64 inside the same blob. When
// it fills, setItem THROWS — the write is lost, the exception unwinds
// whatever render was in flight, and the user gets a half-dead screen with
// no idea their day didn't save. Now: never throw, never silently lose,
// and offer the one fix that actually frees space.
let _saveWarned = false;
function save(){
  try{
    localStorage.setItem(KEY, JSON.stringify(state));
    _saveWarned = false;
    try{ _gptSchedulePush(); }catch(e){ _report("gpt schedule", e); }
    try{ _cloudSchedule(); }catch(e){ /* cloud block not initialised yet */ }
    return true;
  }catch(err){
    const quota = err && (err.name === "QuotaExceededError"
      || err.name === "NS_ERROR_DOM_QUOTA_REACHED" || err.code === 22 || err.code === 1014);
    if(!quota){
      console.error("[bermo] save failed:", err);
      if(!_saveWarned){ _saveWarned = true; try{ toast("Couldn't save — check your browser's storage settings", "err"); }catch(e){ _report("caught", e); } }
      return false;
    }
    // Storage is full. Photos are always the cause — shed them, keep the log.
    const photos = state.exPhotos ? Object.keys(state.exPhotos).length : 0;
    if(photos){
      state.exPhotos = {};
      try{
        localStorage.setItem(KEY, JSON.stringify(state));
        try{ toast(`Storage was full — removed ${photos} exercise photo${photos===1?"":"s"} to save your log`, "pink"); }catch(e){ _report("caught", e); }
        return true;
      }catch(e2){ /* still full — fall through */ }
    }
    if(!_saveWarned){
      _saveWarned = true;
      try{ openStorageFullModal(); }catch(e){ try{ toast("Storage is full — export your data from Settings", "err"); }catch(e3){} }
    }
    return false;
  }
}

function _storageBytes(){
  try{ return new Blob([localStorage.getItem(KEY) || ""]).size; }catch(e){ return 0; }
}

function openStorageFullModal(){
  const mb = (_storageBytes() / 1048576).toFixed(1);
  openModal("Storage is full", `
    <p class="hn-intro">Your browser gives this app a fixed amount of space and it's used up (${mb} MB). <b>Today's changes did not save.</b></p>
    <p class="hn-intro">Export a backup first — that file is your whole history and it never expires. Then clear out older days to make room.</p>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Close</button>
      <button class="btn btn-cyan" id="sfExport">Export a backup</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const e = document.getElementById("sfExport");
    if(e) e.addEventListener("click", () => { try{ exportData(); }catch(err){} });
  });
}
function defaultState(){
  return {
    profile:{ name:"", units:"imperial", onboarded:false },
    goals:{ ...DATA.defaultGoals },
    customFoods:[],
    days:{},                  // days[YYYY-MM-DD] = { meals:{breakfast:[], lunch:[], dinner:[], snacks:[]}, water:0, sessions:[], wodId:null, wodResult:null }
    weights:[],               // [{date,val}]
    measurements:[],          // [{date,type,val}]
    prs:{},                   // prs[lift] = {val, date, unit}
    wodIndex: 0,
  };
}

// A page-level listener added inside a render runs again on every render,
// so after enough navigation one tap fired twice. Bind each key once.

// LOCAL date key. toISOString() is UTC, so after ~7pm Eastern "today" became
// tomorrow: evening workouts logged to the wrong day and the rings reset
// early. 51 call sites depend on this one line.
function todayKey(d){
  const x = d || new Date();
  return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
}
function dayObj(key){
  if(!state.days[key]) state.days[key] = {
    meals:{breakfast:[],lunch:[],dinner:[],snacks:[]},
    water:0, sessions:[], wodId:null, wodResult:null
  };
  return state.days[key];
}

// ---------- VIEW STATE ----------
let currentTab = "dashboard";
let currentDate = todayKey();

// ---------- INIT / GATE ----------
function init(){
  // Signed in on a new phone: get the log first, then decide (see CLOUD block).
  if(cloudNeedsFirstFetch()){
    $("#gate").classList.add("hidden"); $("#app").classList.add("hidden");
    bindGlobal();
    cloudFirstFetch().then(_initEnter, _initEnter);
    return;
  }
  _initEnter();
  bindGlobal();
}
function _initEnter(){
  if(state.profile.onboarded){ enterApp(); }
  else { showGate(); }
  // Apply preferred start tab if set
  if(state.profile.onboarded && state.profile.startTab && state.profile.startTab !== "dashboard"){
    setTimeout(() => { try{ go(state.profile.startTab); }catch(e){ _report("caught", e); } }, 0);
  }
}
function showGate(){
  $("#gate").classList.remove("hidden");
  $("#app").classList.add("hidden");
  initWizard();
}

// ---------- SETUP WIZARD (v57) ----------
// Three steps: about you -> goal, training, optional scans -> your numbers,
// every one of them editable before saving. Goals: lose / lean / gain /
// maintain. "Get lean" is NOT a crash diet: a modest deficit that never
// goes under BMR, high protein, lower fat. Eating style is her choice
// (balanced / high protein low fat / low carb / keto), not ours.
let wizStep = 1, _wizBound = false, _wizScans = [], _wizStyle = null, _wizEdited = false;
const WIZ_TOTAL = 3;
const WIZ_STYLE_DEFAULT = { lose:"highprotein", lean:"highprotein", gain:"balanced", maintain:"balanced" };

function initWizard(){
  const p = state.profile || {};
  if(p.name) $("#wizName").value = p.name;
  if(p.sex) $("#wizSex").value = p.sex;
  if(p.ageYears) $("#wizAge").value = p.ageYears;
  if(p.units) $("#wizUnits").value = p.units;
  if(p.heightIn){
    if(p.units === "metric") $("#wizHeightCm").value = Math.round(p.heightIn * 2.54);
    else { $("#wizHeightFt").value = Math.floor(p.heightIn / 12); $("#wizHeightIn").value = Math.round(p.heightIn % 12); }
  }
  if(p.weightLb) $("#wizWeight").value = p.units === "metric" ? Math.round(p.weightLb * 0.4536 * 10)/10 : Math.round(p.weightLb * 10)/10;
  if(p.goal) $("#wizGoal").value = p.goal;
  if(p.goalRateLbWk && [0.5,1,1.5].includes(+p.goalRateLbWk)) $("#wizRate").value = p.goalRateLbWk;
  if(p.activityLevel) $("#wizActivity").value = p.activityLevel;
  if(p.experience) $("#wizExp").value = p.experience;
  if(p.daysPerWeek) $("#wizDays").value = p.doubles ? "7d" : String(Math.min(7, Math.max(2, p.daysPerWeek)));
  if(p.equipment) $("#wizEquipment").value = p.equipment;
  _wizStyle = p.macroStyle || null; _wizEdited = false;
  // scans already on file are shown so a re-run starts from the truth
  _wizScans = (state.inbodyScans || []).slice(-4).map(x => ({ id:x.id, date:x.date, weight: x.weightLb ? Math.round((p.units === "metric" ? x.weightLb * 0.4536 : x.weightLb) * 10)/10 : "", bf: x.bodyFatPct || "", smm: x.skeletalMuscleMassLb ? Math.round((p.units === "metric" ? x.skeletalMuscleMassLb * 0.4536 : x.skeletalMuscleMassLb) * 10)/10 : "", saved:true }));
  if(!_wizBound){
    _wizBound = true;
    $("#wizUnits").addEventListener("change", onWizUnitsChange);
    $("#wizPrev").addEventListener("click", () => wizGo(wizStep - 1));
    $("#wizNext").addEventListener("click", () => wizGo(wizStep + 1));
    $("#wizApply").addEventListener("click", wizApply);
    $$("#wizGoals [data-goal]").forEach(b => b.addEventListener("click", () => { $("#wizGoal").value = b.dataset.goal; _wizStyle = null; _wizEdited = false; onWizGoalChange(); }));
    $$("#wizStyles [data-style]").forEach(b => b.addEventListener("click", () => { _wizStyle = b.dataset.style; _wizEdited = false; renderWizSummary(); }));
    $("#wizAddScan").addEventListener("click", () => { wizReadScans(); _wizScans.push({ id: uid(), date: todayKey(), weight:"", bf:"", smm:"" }); renderWizScans(); });
    $("#wizCal").addEventListener("change", () => { _wizEdited = false; renderWizSummary(+$("#wizCal").value || 0); });
    ["wizP","wizC","wizF"].forEach(id => $("#" + id).addEventListener("input", () => { _wizEdited = true; wizTally(); }));
  }
  onWizUnitsChange(); onWizGoalChange(); renderWizScans(); wizGo(1, true);
}

function onWizUnitsChange(){
  const metric = $("#wizUnits").value === "metric";
  $("#wizWtUnit").textContent = metric ? "(kg)" : "(lb)";
  const imp = $("#wizHtRowImperial"), met = $("#wizHtRowMetric");
  if(imp) imp.style.display = metric ? "none" : "grid";
  if(met) met.style.display = metric ? "block" : "none";
  renderWizScans();
}
function onWizGoalChange(){
  const v = $("#wizGoal").value;
  $$("#wizGoals [data-goal]").forEach(b => b.classList.toggle("on", b.dataset.goal === v));
  $("#wizRateWrap").style.display = (v === "lose" || v === "gain") ? "block" : "none";
  $("#wizRateLabel").textContent = v === "lose" ? "Pace of loss" : "Pace of gain";
}

function renderWizScans(){
  const host = $("#wizScans"); if(!host) return;
  const u = $("#wizUnits").value === "metric" ? "kg" : "lb";
  host.innerHTML = _wizScans.map((x, i) => `<div class="ob-scan" data-i="${i}">
      <label class="ob-f"><span>Date</span><input type="date" class="sc-d" value="${escape(x.date || "")}"></label>
      <label class="ob-f"><span>Weight ${u}</span><input type="number" class="sc-w" value="${x.weight}" step="any" inputmode="decimal" min="0" max="700"></label>
      <label class="ob-f"><span>Body fat %</span><input type="number" class="sc-b" value="${x.bf}" step="any" inputmode="decimal" min="3" max="70"></label>
      <label class="ob-f"><span>Muscle ${u}</span><input type="number" class="sc-m" value="${x.smm}" step="any" inputmode="decimal" min="0" max="300"></label>
      <button type="button" class="ob-x" data-x="${i}" aria-label="Remove scan">×</button></div>`).join("");
  host.querySelectorAll("[data-x]").forEach(b => b.addEventListener("click", () => { wizReadScans(); _wizScans.splice(+b.dataset.x, 1); renderWizScans(); }));
}
function wizReadScans(){
  $$("#wizScans .ob-scan").forEach((row, i) => { const x = _wizScans[i]; if(!x) return;
    x.date = row.querySelector(".sc-d").value; x.weight = row.querySelector(".sc-w").value; x.bf = row.querySelector(".sc-b").value; x.smm = row.querySelector(".sc-m").value; });
  return _wizScans;
}

function wizGo(n, force){
  if(n < 1 || n > WIZ_TOTAL) return;
  if(!force && n > wizStep && !wizValidateCurrent()) return;
  wizStep = n;
  $$(".wiz-step").forEach(el => el.classList.toggle("active", parseInt(el.dataset.step,10) === n));
  $("#wizProgFill").style.width = ((n / WIZ_TOTAL) * 100) + "%";
  $("#wizStepLabel").textContent = `Step ${n} of ${WIZ_TOTAL}`;
  $("#wizPrev").style.display = n === 1 ? "none" : "inline-block";
  $("#wizNext").style.display = n === WIZ_TOTAL ? "none" : "inline-block";
  $("#wizApply").style.display = n === WIZ_TOTAL ? "inline-block" : "none";
  if(n === WIZ_TOTAL){ _wizEdited = false; renderWizSummary(); }
  const g = $("#gate"); if(g && g.scrollTo) g.scrollTo(0, 0);
}

function wizValidateCurrent(){
  if(wizStep === 1){
    if(!$("#wizName").value.trim()) { toast("Add your name", "err"); return false; }
    const age = parseInt($("#wizAge").value, 10);
    if(!(age >= 13 && age <= 99)) { toast("Age 13–99", "err"); return false; }
    if(!(parseFloat($("#wizWeight").value) > 0)) { toast("Add your weight", "err"); return false; }
  }
  return true;
}

function wizCollect(){
  const metric = $("#wizUnits").value === "metric";
  const toLb = (v) => metric ? v / 0.4536 : v;
  let heightIn;
  if(metric) heightIn = parseFloat($("#wizHeightCm").value) / 2.54;
  else {
    const ft = parseInt($("#wizHeightFt").value, 10) || 0; const inches = parseInt($("#wizHeightIn").value, 10) || 0;
    // A whole height typed into the INCHES box (66) is taken as the total.
    heightIn = inches > 11 ? inches : (ft * 12 + inches);
  }
  const dv = $("#wizDays").value;
  const scans = wizReadScans().map(x => ({ id:x.id, saved:!!x.saved, date: x.date || todayKey(), weightLb: +x.weight > 0 ? toLb(+x.weight) : null, bodyFatPct: +x.bf > 0 ? +x.bf : null, skeletalMuscleMassLb: +x.smm > 0 ? toLb(+x.smm) : null }))
    .filter(x => x.weightLb || x.bodyFatPct || x.skeletalMuscleMassLb).sort((a, b) => a.date < b.date ? -1 : 1);
  const goal = $("#wizGoal").value;
  return {
    name: $("#wizName").value.trim() || "Athlete",
    sex: $("#wizSex").value, ageYears: parseInt($("#wizAge").value, 10),
    units: metric ? "metric" : "imperial", heightIn,
    weightLb: toLb(parseFloat($("#wizWeight").value)),
    goal, goalRateLbWk: parseFloat($("#wizRate").value),
    activityLevel: parseFloat($("#wizActivity").value),
    experience: $("#wizExp").value,
    daysPerWeek: dv === "7d" ? 7 : parseInt(dv, 10), doubles: dv === "7d",
    equipment: $("#wizEquipment").value,
    macroStyle: _wizStyle || WIZ_STYLE_DEFAULT[goal] || "balanced",
    scans,
  };
}

// What the scans say. Latest body fat feeds the maths; a muscle drop
// between the last two scans changes the recommendation.
function wizScanRead(p){
  const sc = p.scans || []; const withBf = sc.filter(x => x.bodyFatPct); const last = withBf[withBf.length - 1] || null;
  const out = { bf: last ? last.bodyFatPct : null, muscleDrop: 0, bfDelta: null, n: sc.length };
  const m = sc.filter(x => x.skeletalMuscleMassLb);
  if(m.length >= 2) out.muscleDrop = m[m.length - 2].skeletalMuscleMassLb - m[m.length - 1].skeletalMuscleMassLb;
  else if(withBf.length >= 2){ // fall back to lean mass from weight x (1 - bf)
    const lean = (x) => x.weightLb ? x.weightLb * (1 - x.bodyFatPct / 100) : null; const a = lean(withBf[withBf.length - 2]), b = lean(withBf[withBf.length - 1]);
    if(a && b) out.muscleDrop = (a - b) * 0.5; // roughly half of lean mass is muscle
  }
  if(withBf.length >= 2) out.bfDelta = withBf[withBf.length - 1].bodyFatPct - withBf[withBf.length - 2].bodyFatPct;
  return out;
}

function computeTargets(p, calOverride){
  const kg = p.weightLb * 0.4536, cm = p.heightIn * 2.54;
  const scan = wizScanRead(p);
  const leanLb = scan.bf ? p.weightLb * (1 - scan.bf / 100) : null;
  // Katch-McArdle when body fat is known, Mifflin-St Jeor otherwise.
  const bmr = Math.round(leanLb ? 370 + 21.6 * (leanLb * 0.4536)
    : (p.sex === "male" ? 10*kg + 6.25*cm - 5*p.ageYears + 5 : 10*kg + 6.25*cm - 5*p.ageYears - 161));
  const sessions = (p.daysPerWeek || 0) + (p.doubles ? 3 : 0);
  const tdee = Math.round(bmr * (p.activityLevel + 0.025 * sessions));
  const losingMuscle = scan.muscleDrop >= 1;
  const notes = [];
  let delta = 0, floor = 1200;
  if(p.goal === "lose"){ delta = -Math.round(p.goalRateLbWk * 500); floor = Math.max(1200, Math.round(bmr * 0.85)); }
  if(p.goal === "lean"){ delta = -Math.round(tdee * (losingMuscle ? 0.08 : 0.12)); floor = bmr; }
  if(p.goal === "gain"){ delta = Math.round(p.goalRateLbWk * 500 * 0.6); }
  let cal = Math.max(floor, tdee + delta);
  if(p.goal === "lean") notes.push(`Getting lean is a small deficit, about ${Math.round((tdee - cal) / tdee * 100)}% under what you burn, and never below your resting burn of ${bmr}. Enough food to train hard and keep muscle.`);
  if(p.goal === "lose" && cal === floor && tdee + delta < floor) notes.push(`That pace would put you under ${floor} calories, so the plan holds at ${floor} and takes a little longer instead.`);
  if(calOverride > 0) cal = Math.round(calOverride);
  // protein: per lb of lean mass when we have it, else per lb bodyweight
  const style = p.macroStyle || "balanced";
  const cutting = p.goal === "lose" || p.goal === "lean";
  let gPerLb = { balanced: cutting ? 0.85 : 0.8, highprotein: 1.0, lowcarb: 0.9, keto: 0.8 }[style];
  if(losingMuscle && cutting) gPerLb += 0.1;
  let protein = Math.round(leanLb ? leanLb * (gPerLb + 0.25) : p.weightLb * gPerLb);
  protein = Math.min(protein, Math.round(cal * 0.45 / 4));
  let fat, carbs;
  const minFat = Math.round(p.weightLb * 0.3);
  if(style === "keto"){ carbs = 30; fat = Math.max(minFat, Math.round((cal - protein*4 - carbs*4) / 9)); }
  else if(style === "lowcarb"){ carbs = Math.round(cal * 0.20 / 4); fat = Math.max(minFat, Math.round((cal - protein*4 - carbs*4) / 9)); }
  else { fat = Math.max(minFat, Math.round(cal * (style === "highprotein" ? 0.22 : 0.30) / 9)); carbs = Math.max(0, Math.round((cal - protein*4 - fat*9) / 4)); }
  if(scan.bf) notes.push(`Built from your ${scan.bf}% body fat: about ${Math.round(leanLb)} lb lean mass sets your resting burn and your protein.`);
  if(losingMuscle) notes.push(`Your last two scans show muscle down about ${Math.round(scan.muscleDrop * 10) / 10} lb. Protein is set higher${p.goal === "lean" ? " and the deficit smaller" : ""}, and lifting should stay at 3+ days a week.`);
  else if(scan.bfDelta != null && scan.bfDelta < 0 && scan.muscleDrop <= 0) notes.push(`Your scans show body fat down ${Math.abs(Math.round(scan.bfDelta * 10) / 10)} points with muscle held. What you have been doing is working.`);
  return { bmr, tdee, cal, protein, carbs, fat, notes, style, losingMuscle, bf: scan.bf };
}

// Body-part splits (she does not train upper/lower or push/pull).
function suggestSplit(p, t){
  const d = p.daysPerWeek || 3;
  const S = {
    2: ["Full Body 2x", "Two full-body sessions built on the big lifts."],
    3: ["Full Body 3x", "Squat, hinge, push and pull every session."],
    4: ["4-day body-part split", "Legs · Back + biceps · Chest + triceps · Glutes + hamstrings."],
    5: ["5-day body-part split", "Legs · Back + biceps · Chest + triceps · Glutes + hamstrings · Shoulders + arms."],
    6: ["6-day body-part split", "The five-day split plus a second leg day."],
    7: ["7-day split", "Six lifting days plus one conditioning and core day. One day stays light."],
  };
  let [name, focus] = S[Math.min(7, Math.max(2, d))];
  if(p.doubles){ name = "7-day split with two-a-days"; focus += " Second sessions are for cardio, accessories or a weak point, not a second heavy lift."; }
  if(p.experience === "beginner" && d > 4) focus += " As a beginner you will grow on fewer days too; the extra days are optional.";
  if(t && t.losingMuscle && d < 3) focus += " Your scans suggest adding a third lifting day.";
  return { id: p.doubles ? "bp7d" : (d <= 3 ? "fb" + d : "bp" + d), name, days: d, focus, template: name };
}

function wizTally(){
  const cal = +$("#wizCal").value || 0, P = +$("#wizP").value || 0, C = +$("#wizC").value || 0, F = +$("#wizF").value || 0;
  const sum = P*4 + C*4 + F*9, diff = sum - cal; const el = $("#wizTally");
  const pct = (x) => sum ? Math.round(x / sum * 100) : 0;
  el.innerHTML = `<span>Protein ${pct(P*4)}% · Carbs ${pct(C*4)}% · Fat ${pct(F*9)}%</span>` +
    (Math.abs(diff) > 25 ? `<b>Macros add up to ${sum}, ${Math.abs(diff)} ${diff > 0 ? "over" : "under"} your calories.</b><button type="button" id="wizRebal">Set calories to ${sum}</button>` : "");
  const rb = document.getElementById("wizRebal"); if(rb) rb.addEventListener("click", () => { $("#wizCal").value = sum; wizTally(); });
}

function renderWizSummary(calOverride){
  const p = wizCollect(); const t = computeTargets(p, calOverride); const split = suggestSplit(p, t);
  const goalLabel = { lose:`Lose ${p.goalRateLbWk} lb a week`, lean:"Get lean", gain:"Gain muscle", maintain:"Maintain" }[p.goal];
  $("#wizSummary").innerHTML = `<div class="ob-tiles">
      <div><b>${t.bmr}</b><span>Resting burn</span></div>
      <div><b>${t.tdee}</b><span>Daily burn</span></div>
      <div><b>${escape(goalLabel)}</b><span>Goal</span></div>
    </div>`;
  $$("#wizStyles [data-style]").forEach(b => b.classList.toggle("on", b.dataset.style === t.style));
  if(!_wizEdited){ $("#wizCal").value = t.cal; $("#wizP").value = t.protein; $("#wizC").value = t.carbs; $("#wizF").value = t.fat; }
  wizTally();
  $("#wizWhy").innerHTML = t.notes.map(n => `<p>${escape(n)}</p>`).join("");
  $("#wizSplitCard").innerHTML = `<span>Training</span><b>${escape(split.name)}</b><p>${escape(split.focus)}</p>`;
}

function wizApply(){
  const p = wizCollect(); const t = computeTargets(p); const split = suggestSplit(p, t);
  const num = (id, lo, hi, fb) => { const v = Math.round(+$("#" + id).value); return isFinite(v) && v >= lo && v <= hi ? v : fb; };
  const cal = num("wizCal", 800, 6000, t.cal), protein = num("wizP", 0, 500, t.protein), carbs = num("wizC", 0, 800, t.carbs), fat = num("wizF", 0, 300, t.fat);
  const scans = p.scans; delete p.scans;
  if(p.goal === "lean") p.goalRateLbWk = Math.max(0.25, Math.round((t.tdee - cal) * 7 / 3500 * 100) / 100);
  state.profile = { ...state.profile, ...p, onboarded: true, onboardedAt: new Date().toISOString(), suggestedSplit: split.id, suggestedSplitName: split.name };
  if(t.bf) state.profile.bodyFatPct = t.bf;
  Object.assign(state.goals, { cal, protein, carbs, fat, bmr: t.bmr, tdee: t.tdee });
  // new scans go where the Body page already reads them
  const store = _ensureSection("inbodyScans", []);
  scans.filter(x => !x.saved).forEach(x => {
    store.push({ id: x.id || uid(), date: x.date, source: "setup", weightLb: x.weightLb, bodyFatPct: x.bodyFatPct, skeletalMuscleMassLb: x.skeletalMuscleMassLb });
    if(x.bodyFatPct) state.measurements.push({ date: x.date, type: "Body Fat %", val: x.bodyFatPct });
    if(x.weightLb && !state.weights.some(w => w.date === x.date)) state.weights.push({ date: x.date, val: Math.round(x.weightLb * 10) / 10, source: "inbody" });
  });
  if(!state.weights.some(w => w.date === todayKey())) state.weights.push({ date: todayKey(), val: Math.round(p.weightLb * 10) / 10 });
  state.weights.sort((a, b) => a.date < b.date ? -1 : 1);
  save();
  toast("Saved", "ok");
  enterApp();
}

// Re-run wizard from Settings
window.bermoRerunSetup = function(){
  $("#app").classList.add("hidden");
  $("#gate").classList.remove("hidden");
  initWizard();
};
function enterApp(){
  $("#gate").classList.add("hidden");
  $("#app").classList.remove("hidden");
  renderAll();
}

// ---------- TABS ----------
function goBase(tab){
  // A button pointing at a deleted view used to unmount every view and
  // leave a BLACK SCREEN with no way back. "Edit week" did exactly that —
  // view-plan was deleted in v18 and the button still said go("plan").
  // Never trust the caller: if the view is missing, fall back rather than
  // stranding her.
  if(!document.getElementById("view-" + tab)){
    console.warn("go(): no view-" + tab + " — falling back to dashboard");
    tab = document.getElementById("view-dashboard") ? "dashboard" : (($$(".view")[0] || {}).id || "").replace("view-", "");
    if(!tab) return;
  }
  currentTab = tab;
  document.body.classList.toggle("on-home", tab === "dashboard");
  $$(".view").forEach(v => v.classList.toggle("active", v.id === "view-"+tab));
  $$(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === tab));
  $$(".mtab").forEach(t => t.classList.toggle("active", t.dataset.tab === tab));
  renderAll();
}

function bindGlobal(){
  $$(".tab,.mtab").forEach(b => b.addEventListener("click", () => go(b.dataset.tab)));
  document.addEventListener("click", (e) => {
    const goBtn = e.target.closest("[data-go]");
    if(goBtn) go(goBtn.dataset.go);
  });

  // Nutrition date picker
  on("#nutDateInput", "change", (e) => { currentDate = e.target.value; renderAll(); });
  on("#nutPrev", "click", () => shiftDate(-1));
  on("#nutNext", "click", () => shiftDate(1));


  // Quick chips

  // WOD shuffle
  on("#fitShuffle", "click", shuffleWod);
  on("#fitWodPicker", "change", (e) => { dayObj(currentDate).wodId = parseInt(e.target.value,10); save(); renderAll(); });

  // Fitness logging
  // + LOG A WORKOUT is now the only header action; the rest are tabs inside it
  // + WOD removed from the header — WODs live on the WOD card at the bottom
  on("#fitLogResult", "click", openWodResultModal);

  // Body
  on("#weighInBtn", "click", openWeighInModal);
  on("#measureBtn", "click", openMeasureModal);

  // History filter
  on("#historyFilter", "change", renderHistory);
  on("#exportBtn", "click", exportData);

  // Settings forms
  on("#profileForm", "submit", saveProfile);
  on("#goalsForm", "submit", saveGoals);
  on("#customFoodForm", "submit", addCustomFood);
  on("#logoutBtn", "click", logout);
  on("#resetBtn", "click", resetAll);

  // Modal close
  $$("#modal [data-close]").forEach(b => b.addEventListener("click", closeModal));
  document.addEventListener("keydown", (e) => { if(e.key === "Escape") closeModal(); });
}

function shiftDate(dir){
  const d = new Date(currentDate); d.setDate(d.getDate() + dir);
  currentDate = todayKey(d);
  renderAll();
}

// ---------- TOAST ----------
let toastTimer;
function toast(msg, kind=""){
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show " + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
}

// ---------- MODAL ----------
function openModal(title, bodyHtml, onMount){
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = bodyHtml;
  $("#modal").classList.add("open");
  if(onMount) onMount($("#modalBody"));
}
function closeModal(){ $("#modal").classList.remove("open"); }

// ---------- NUTRITION ----------
function totalsFor(key){
  const day = dayObj(key);
  let cal=0,p=0,c=0,f=0;
  ["breakfast","lunch","dinner","snacks"].forEach(m => {
    day.meals[m].forEach(it => { cal += it.cal; p += it.p; c += it.c; f += it.f; });
  });
  return { cal:Math.round(cal), p:Math.round(p), c:Math.round(c), f:Math.round(f) };
}
function addWater(oz){
  const d = dayObj(currentDate);
  d.water = Math.max(0, Math.min(state.goals.water * 2, d.water + oz));
  save(); renderAll();
}

// ---------- FOOD MODAL ----------
let _activeFoodMeal = "lunch";
function openFoodModal(meal, forceTab){
  _activeFoodMeal = meal;
  const allFoods = [...DATA.foodDB, ...state.customFoods];
  const hasRecents = (state.recentFoods || []).length > 0;
  const hasTemplates = (state.mealTemplates || []).length > 0;
  // Smart default: if user has recents/templates, jump straight to one-tap quick log.
  const userPref = state.profile && state.profile.foodMode;
  const startMode = forceTab || userPref || ((hasRecents || hasTemplates) ? "quicklog" : "search");
  const slotPills = ["breakfast","lunch","dinner","snacks"].map(m =>
    `<button type="button" class="meal-slot ${m===meal?"on":""}" data-meal-slot="${m}">${capitalize(m)}</button>`
  ).join("");
  openModal(`Log food`, `
    <div class="meal-slot-row" role="radiogroup" aria-label="Meal slot">${slotPills}</div>
    <div class="seg seg-scroll food-tabs">
      <button type="button" class="seg-btn food-tab" data-fmode="search">Search</button>
      <button type="button" class="seg-btn food-tab" data-fmode="quicklog">Recent</button>
      <button type="button" class="seg-btn food-tab" data-fmode="favorites">Favorites</button>
      <button type="button" class="seg-btn food-tab" data-fmode="templates">My meals</button>
      <button type="button" class="seg-btn food-tab" data-fmode="barcode">Scan</button>
      <button type="button" class="seg-btn food-tab" data-fmode="byhand">By hand</button>
    </div>
    <div class="food-pane" data-pane="search">
      <div class="sfield">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" id="foodSearch" placeholder="Search foods, brands, restaurants" autocomplete="off">
      </div>
      <ul class="lrows search-results" id="searchResults"></ul>
    </div>
    <div class="food-pane" data-pane="quicklog">
      <div class="sfield">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" id="qlFilter" placeholder="Filter your foods" autocomplete="off">
      </div>
      <div class="lgroup">Recently logged</div>
      <ul class="lrows ql-list" id="qlRecents"></ul>
      <div class="lgroup">All foods</div>
      <ul class="lrows ql-list" id="qlAll"></ul>
    </div>
    <div class="food-pane" data-pane="favorites">
      <p class="ql-hint">Tap the heart on any food to keep it here.</p>
      <ul class="lrows ql-list" id="favList"></ul>
    </div>
    <div class="food-pane" data-pane="templates">
      <p class="ql-hint">Meals you've saved — a whole plate in one tap.</p>
      <ul class="lrows ql-list" id="tplList"></ul>
      <button type="button" class="btn btn-ghost btn-sm" id="tplSaveCurrent" style="margin-top:10px;width:100%">+ SAVE TODAY'S ${escape(meal.toUpperCase())} AS A MEAL</button>
    </div>
    <div class="food-pane" data-pane="ai">
      <p class="ql-hint" id="foodAIStatusHint">Use an AI key (Claude or OpenAI) to read a photo of your plate or parse a typed description.</p>
      <button type="button" class="btn btn-cyan" id="foodAIPhotoBtn" style="width:100%;margin-bottom:8px">Snap a photo of food</button>
      <button type="button" class="btn btn-ghost" id="foodAITextBtn" style="width:100%;margin-bottom:8px">Type what you ate</button>
      <button type="button" class="btn btn-ghost btn-sm" id="foodAISetupBtn" style="width:100%;font-size:11px"><span class="bi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.6 1.6 0 0 0 .32 1.77l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.6 1.6 0 0 0-1.77-.32 1.6 1.6 0 0 0-1 1.47V21a2 2 0 1 1-4 0v-.11a1.6 1.6 0 0 0-1.05-1.46 1.6 1.6 0 0 0-1.77.32l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.6 1.6 0 0 0 .32-1.77 1.6 1.6 0 0 0-1.47-1H3a2 2 0 1 1 0-4h.11A1.6 1.6 0 0 0 4.57 8.8a1.6 1.6 0 0 0-.32-1.77l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.6 1.6 0 0 0 1.77.32H9a1.6 1.6 0 0 0 1-1.47V3a2 2 0 1 1 4 0v.11a1.6 1.6 0 0 0 1 1.47 1.6 1.6 0 0 0 1.77-.32l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.6 1.6 0 0 0-.32 1.77V9a1.6 1.6 0 0 0 1.47 1H21a2 2 0 1 1 0 4h-.11a1.6 1.6 0 0 0-1.47 1Z"/></svg></span> Set up / change API key</button>
    </div>
    <div class="food-pane" data-pane="barcode">
      <button type="button" class="btn btn-cyan" id="foodBarcodeBtn" style="width:100%;margin-bottom:8px">Scan a barcode</button>
      <button type="button" class="btn btn-ghost" id="foodBarcodeManualBtn" style="width:100%;margin-bottom:14px">Type the UPC instead</button>
      <div class="lgroup">Or describe it</div>
      <button type="button" class="btn btn-ghost" id="foodAIPhotoBtn2" style="width:100%;margin-bottom:8px">Photo of the plate</button>
      <button type="button" class="btn btn-ghost" id="foodAITextBtn2" style="width:100%;margin-bottom:8px">Type what you ate</button>
      <button type="button" class="btn btn-ghost btn-sm" id="foodQuickAddBtn" style="width:100%">+ Add a food by hand</button>
    </div>
  `, () => {
    // Meal-slot pills — let user switch slot inside the modal so they don't get locked in
    document.querySelectorAll("[data-meal-slot]").forEach(b => {
      b.addEventListener("click", () => {
        _activeFoodMeal = b.dataset.mealSlot;
        document.querySelectorAll("[data-meal-slot]").forEach(x => x.classList.toggle("on", x === b));
        const tplSaveBtn = document.getElementById("tplSaveCurrent");
        if(tplSaveBtn) tplSaveBtn.textContent = `+ SAVE TODAY'S ${_activeFoodMeal.toUpperCase()} AS A MEAL`;
        if(typeof renderQuickLogPane === "function") renderQuickLogPane(_activeFoodMeal, allFoods);
        if(typeof renderFavoritesPane === "function") renderFavoritesPane(_activeFoodMeal, allFoods);
      });
    });

    // Tab switching
    const switchPane = (mode) => {
      document.querySelectorAll(".food-tab").forEach(t => t.classList.toggle("active", t.dataset.fmode === mode));
      document.querySelectorAll(".food-pane").forEach(p => p.classList.toggle("active", p.dataset.pane === mode));
    };
    document.querySelectorAll(".food-tab").forEach(t => t.addEventListener("click", () => {
      if(t.dataset.fmode === "byhand"){
        const m = _activeFoodMeal; closeModal();
        setTimeout(() => openQuickAddFood("", m), 90);
        return;
      }
      switchPane(t.dataset.fmode);
    }));
    switchPane(startMode);

    const input = $("#foodSearch");
    const list = $("#searchResults");

    // BARCODE pane
    const bc = $("#foodBarcodeBtn"); if(bc) bc.addEventListener("click", () => openBarcodeScanner(_activeFoodMeal));
    const bcm = $("#foodBarcodeManualBtn"); if(bcm) bcm.addEventListener("click", () => openBarcodeManual(_activeFoodMeal));

    // AI pane — reuse existing AI photo + text modals
    const aip = $("#foodAIPhotoBtn"); if(aip) aip.addEventListener("click", () => { closeModal(); if(typeof openAIPhotoModal === "function") openAIPhotoModal(_activeFoodMeal); });
    const ait = $("#foodAITextBtn"); if(ait) ait.addEventListener("click", () => { closeModal(); if(typeof openAITextModal === "function") openAITextModal(_activeFoodMeal); });
    const aiSetup = $("#foodAISetupBtn");
    if(aiSetup) aiSetup.addEventListener("click", () => { closeModal(); if(typeof openAIKeyPrompt === "function") openAIKeyPrompt("Set or change your AI key for photo + text food logging."); });
    // Show whether a key is already saved so the user knows what to expect
    const statusHint = $("#foodAIStatusHint");
    if(statusHint && typeof getAI === "function"){
      const ai = getAI();
      if(ai.key){
        statusHint.innerHTML = `<span style="color:var(--cyan)">✓ ${escape(ai.provider || "AI")} key saved.</span> Tap to log a photo or type a description — AI fills in calories + macros.`;
      } else {
        statusHint.innerHTML = `<span style="color:var(--pink)">No AI key yet.</span> The buttons below will walk you through setup (~2 min, free to sign up, ~$0.005 per photo).`;
      }
    }

    // QUICK LOG pane
    renderQuickLogPane(_activeFoodMeal, allFoods);
    const qlf = $("#qlFilter");
    if(qlf) qlf.addEventListener("input", () => renderQuickLogPane(_activeFoodMeal, allFoods, qlf.value));

    // FAVORITES pane
    renderFavoritesPane(_activeFoodMeal, allFoods);
    const aip2 = $("#foodAIPhotoBtn2");
    if(aip2) aip2.addEventListener("click", () => { closeModal(); if(typeof openAIPhotoModal === "function") openAIPhotoModal(_activeFoodMeal); });
    const ait2 = $("#foodAITextBtn2");
    if(ait2) ait2.addEventListener("click", () => { closeModal(); if(typeof openAITextModal === "function") openAITextModal(_activeFoodMeal); });
    const qab = $("#foodQuickAddBtn");
    if(qab) qab.addEventListener("click", () => { const m = _activeFoodMeal; closeModal(); setTimeout(() => openQuickAddFood("", m), 120); });
  // the food modal's own strip and the satellites' strip are the same control

    // SAVED MEALS pane
    renderTemplatesPane(_activeFoodMeal);
    const tplSave = $("#tplSaveCurrent");
    if(tplSave) tplSave.addEventListener("click", () => saveCurrentMealAsTemplate(_activeFoodMeal));
    let _searchAbort = null;
    let _searchSeq = 0;
    const renderRow = (x) => foodRowHtml(x, { key: x.id });
    const wireRows = (items) => wireFoodRows(list, (k) => items.find(x => String(x.id) === String(k)));
    const emptyState = (q) => `
      <li class="sr-empty">
        <div class="sr-empty-h">No match for "${escape(q)}"</div>
        <div class="sr-empty-b">Add it once with its macros and it's in your list from then on.</div>
        <button type="button" class="btn btn-cyan btn-sm" data-create="${escape(q)}">+ ADD "${escape(q.toUpperCase())}"</button>
      </li>`;
    const errorState = (q) => `
      <li class="sr-empty sr-err">
        <div class="sr-empty-h">Couldn't reach the online food database</div>
        <div class="sr-empty-b">Your connection or their server. Your ${allFoods.length} saved + built-in foods still search fine — or add this one by hand.</div>
        <div class="sr-empty-acts">
          <button type="button" class="btn btn-ghost btn-sm" data-retry="${escape(q)}">Retry</button>
          <button type="button" class="btn btn-cyan btn-sm" data-create="${escape(q)}">+ Add it</button>
        </div>
      </li>`;
    const wireEmpty = () => {
      list.querySelectorAll("[data-create]").forEach(b => b.addEventListener("click", () => {
        openQuickAddFood(b.getAttribute("data-create"), _activeFoodMeal);
      }));
      list.querySelectorAll("[data-retry]").forEach(b => b.addEventListener("click", () => {
        render(b.getAttribute("data-retry"));
      }));
    };
    const render = (q="") => {
      const term = q.trim().toLowerCase();
      const local = term
        ? allFoods.filter(x => x.name.toLowerCase().includes(term)).slice(0, 30)
        : allFoods.slice(0, 25);
      const localHtml = local.map(x => renderRow(x)).join("");

      if(!term){
        list.innerHTML = localHtml || `<li class="sr-hint">Start typing — ${allFoods.length} foods here, plus 2M+ packaged items online.</li>`;
        wireRows(local);
        return;
      }
      if(term.length < 3){
        list.innerHTML = localHtml || `<li class="sr-hint">Keep typing…</li>`;
        wireRows(local);
        return;
      }

      if(_searchAbort) _searchAbort.abort();
      _searchAbort = new AbortController();
      const seq = ++_searchSeq;
      list.innerHTML = localHtml + `<li class="sr-loading">Searching online food database…</li>`;
      wireRows(local);

      _searchOpenFoodFacts(q, _searchAbort.signal).then(off => {
        if(seq !== _searchSeq) return;
        const localNames = new Set(local.map(x => x.name.toLowerCase()));
        const offUnique = off.filter(o => !localNames.has(o.name.toLowerCase()));
        const merged = [...local, ...offUnique];
        let h = localHtml;
        if(offUnique.length){
          h += `<li class="sr-divider">Packaged foods online</li>`;
          h += offUnique.map(x => renderRow(x)).join("");
        }
        // ALWAYS end in a state the user can act on.
        if(!merged.length) h = emptyState(q);
        else h += `<li class="sr-tail"><button type="button" class="btn btn-ghost btn-sm" data-create="${escape(q)}">NOT HERE? + ADD "${escape(q.toUpperCase())}"</button></li>`;
        list.innerHTML = h;
        wireRows(merged);
        wireEmpty();
      }).catch(err => {
        if(err.name === "AbortError" || seq !== _searchSeq) return;
        // The old code removed the spinner and left an EMPTY list — a dead
        // end with no explanation. Never again.
        list.innerHTML = localHtml + errorState(q);
        wireRows(local);
        wireEmpty();
      });
    };
    render();
    input.addEventListener("input", () => render(input.value));
    if(startMode === "search") input.focus();
  });
}

// Add a food that isn't in any database, log it, and keep it. This is the
// escape hatch every search dead-end now points at.
// ONE list row for every food list in the app — search results, recents,
// favourites, saved meals. Same markup, same behaviour, everywhere.
function foodRowHtml(food, opts){
  const o = opts || {};
  const fav = isFavFood(food.name);
  const meta = [food.serving, `${Math.round(food.cal || 0)} cal`,
                `P${Math.round(food.p||0)} C${Math.round(food.c||0)} F${Math.round(food.f||0)}`]
    .filter(Boolean).join(" · ");
  return `<li class="lrow" data-key="${escape(String(o.key != null ? o.key : food.id || food.name))}">
    <div class="lrow-main">
      <div class="lrow-title">${escape(food.name)}</div>
      <div class="lrow-sub">${escape(meta)}</div>
    </div>
    ${o.noFav ? "" : `<button type="button" class="lrow-fav ${fav ? "on" : ""}" data-fav="${escape(food.name)}" aria-label="Favourite">
      <svg viewBox="0 0 24 24" fill="${fav ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8"><path d="M12 20.4 4.6 13a4.6 4.6 0 0 1 6.5-6.5l.9.9.9-.9A4.6 4.6 0 0 1 19.4 13Z"/></svg>
    </button>`}
    <button type="button" class="lrow-add" aria-label="Add">+</button>
  </li>`;
}
function isFavFood(name){
  return (state.favFoods || []).some(f => (f.name || "").toLowerCase() === String(name).toLowerCase());
}
function toggleFavFood(food){
  if(!state.favFoods) state.favFoods = [];
  const i = state.favFoods.findIndex(f => (f.name || "").toLowerCase() === (food.name || "").toLowerCase());
  if(i > -1){ state.favFoods.splice(i, 1); save(); return false; }
  state.favFoods.unshift({ name:food.name, serving:food.serving, cal:food.cal, p:food.p, c:food.c, f:food.f,
                           fiber:food.fiber, sugar:food.sugar, micros:food.micros });
  state.favFoods = state.favFoods.slice(0, 60);
  save();
  return true;
}
// Wire a rendered list: heart toggles the favourite, the rest adds the food.
function wireFoodRows(listEl, lookup, onAdded){
  if(!listEl) return;
  listEl.querySelectorAll(".lrow").forEach(li => {
    const favBtn = li.querySelector(".lrow-fav");
    if(favBtn) favBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const food = lookup(li.dataset.key);
      if(!food) return;
      const now = toggleFavFood(food);
      favBtn.classList.toggle("on", now);
      const svg = favBtn.querySelector("svg");
      if(svg) svg.setAttribute("fill", now ? "currentColor" : "none");
      toast(now ? `Saved ${food.name} to favourites` : `Removed ${food.name}`, "cyan");
    });
    li.addEventListener("click", () => {
      const food = lookup(li.dataset.key);
      if(!food) return;
      const targetMeal = (typeof _activeFoodMeal === "string") ? _activeFoodMeal : "breakfast";
      dayObj(currentDate).meals[targetMeal].push(mealItemFrom(food));
      if(typeof _trackRecent === "function") _trackRecent(food);
      save();
      if(onAdded) onAdded(food, li);
      else { closeModal(); renderAll(); toast(`Added ${food.name} to ${targetMeal}`, "cyan"); }
    });
  });
}

function renderFavoritesPane(meal, allFoods){
  const list = $("#favList");
  if(!list) return;
  const favs = state.favFoods || [];
  if(!favs.length){
    list.innerHTML = `<li class="lrow-empty">Nothing saved yet. Tap the heart on any food — in Search, Recent, or your diary — and it lands here for one-tap logging.</li>`;
    return;
  }
  list.innerHTML = favs.map((f, i) => foodRowHtml(f, { key: i })).join("");
  wireFoodRows(list, (k) => (state.favFoods || [])[parseInt(k, 10)], (food, li) => {
    const b = li.querySelector(".lrow-add");
    if(b){ b.textContent = "✓"; b.classList.add("added"); setTimeout(() => { b.textContent = "+"; b.classList.remove("added"); }, 700); }
    toast(`Added ${food.name}`, "cyan");
    renderAll();
  });
}

// The food side has the same problem the workout side had: one good tabbed
// sheet plus satellites that look nothing like it — Add a food, Scan barcode,
// Enter UPC, Snap a photo, Log macros only. Same strip on all of them.
const FOOD_TABS = [
  { id:"search",    label:"Search" },
  { id:"quicklog",  label:"Recent" },
  { id:"favorites", label:"Favorites" },
  { id:"templates", label:"My meals" },
  { id:"barcode",   label:"Scan" },
  { id:"byhand",    label:"By hand" },
];
function foodTabsHtml(active){
  return `<div class="seg seg-scroll fd-tabs">
    ${FOOD_TABS.map(t => `<button type="button" class="seg-btn fd-tab ${t.id === active ? "active" : ""}" data-fdtab="${t.id}">${t.label}</button>`).join("")}
  </div>`;
}
function bindFoodTabs(root, active, meal){
  const m = meal || _activeFoodMeal || "breakfast";
  root.querySelectorAll("[data-fdtab]").forEach(b => b.addEventListener("click", () => {
    const to = b.getAttribute("data-fdtab");
    if(to === active) return;
    closeModal();
    setTimeout(() => {
      if(to === "byhand") openQuickAddFood("", m);
      else openFoodModal(m, to);
    }, 90);
  }));
}

function openQuickAddFood(prefillName, meal){
  const slot = meal || _activeFoodMeal || "breakfast";
  openModal("Log food", `
    ${foodTabsHtml("byhand")}
    <p class="hn-intro">Straight off the label or your best estimate. It saves to your foods, so you only ever do this once.</p>
    <div class="form-grid">
      <label class="span-2"><span>Name</span><input id="qafName" type="text" maxlength="60" value="${escape(prefillName || "")}"></label>
      <label class="span-2"><span>Serving</span><input id="qafServing" type="text" maxlength="30" placeholder="1 muffin, 4 oz, 1 cup…"></label>
      <label><span>Calories</span><input id="qafCal" type="number" min="0" max="4000" inputmode="numeric"></label>
      <label><span>Protein (g)</span><input id="qafP" type="number" min="0" max="300" step="0.1" inputmode="decimal"></label>
      <label><span>Carbs (g)</span><input id="qafC" type="number" min="0" max="500" step="0.1" inputmode="decimal"></label>
      <label><span>Fat (g)</span><input id="qafF" type="number" min="0" max="300" step="0.1" inputmode="decimal"></label>
      <label><span>Fiber (g) <em>optional</em></span><input id="qafFib" type="number" min="0" max="100" step="0.1" inputmode="decimal"></label>
      <label><span>Sugar (g) <em>optional</em></span><input id="qafSug" type="number" min="0" max="300" step="0.1" inputmode="decimal"></label>
    </div>
    <div id="qafCalc" class="qaf-calc"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="qafSave">ADD TO ${escape(slot.toUpperCase())}</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    bindFoodTabs(root, "byhand", slot);
    const num = (id) => { const v = parseFloat((document.getElementById(id)||{}).value); return isNaN(v) ? 0 : v; };
    const calcEl = document.getElementById("qafCalc");
    const refresh = () => {
      const p = num("qafP"), c = num("qafC"), f = num("qafF");
      const fromMacros = Math.round(p*4 + c*4 + f*9);
      const stated = num("qafCal");
      if(!fromMacros){ calcEl.innerHTML = ""; return; }
      const off = stated ? Math.abs(stated - fromMacros) : 0;
      calcEl.innerHTML = `<span>Macros work out to <b>${fromMacros} kcal</b>${stated ? ` · you entered ${stated}` : ""}</span>
        ${!stated || off > 25 ? `<button type="button" class="btn btn-ghost btn-sm" id="qafUse">USE ${fromMacros}</button>` : ""}`;
      const u = document.getElementById("qafUse");
      if(u) u.addEventListener("click", () => { document.getElementById("qafCal").value = fromMacros; refresh(); });
    };
    ["qafCal","qafP","qafC","qafF"].forEach(id => {
      const el = document.getElementById(id);
      if(el) el.addEventListener("input", refresh);
    });
    setTimeout(() => { const n = document.getElementById("qafName"); if(n && !n.value) n.focus(); else { const s2 = document.getElementById("qafServing"); if(s2) s2.focus(); } }, 100);

    document.getElementById("qafSave").addEventListener("click", () => {
      const name = (document.getElementById("qafName").value || "").trim();
      if(!name){ toast("Give it a name", "pink"); return; }
      const p = num("qafP"), c = num("qafC"), f = num("qafF");
      let cal = num("qafCal");
      if(!cal) cal = Math.round(p*4 + c*4 + f*9);
      if(!cal){ toast("Add calories or macros", "pink"); return; }
      const fib = num("qafFib"), sug = num("qafSug");
      const food = {
        id: "f-c-" + Math.random().toString(36).slice(2,8),
        name, serving: (document.getElementById("qafServing").value || "").trim(),
        cal, p, c, f, custom: true,
      };
      if(fib) food.fiber = fib;
      if(sug) food.sugar = sug;
      state.customFoods.push(food);
      dayObj(currentDate).meals[slot].push(mealItemFrom(food));
      if(typeof _trackRecent === "function") _trackRecent(food);
      save(); closeModal(); renderAll();
      toast(`Added ${name} — saved to your foods`, "cyan");
    });
  });
}

function removeMealItem(meal, id){
  const day = dayObj(currentDate);
  day.meals[meal] = day.meals[meal].filter(x => x.id !== id);
  save(); renderAll();
}

// ---------- HELPERS ----------
function uid(){ return "x"+Math.random().toString(36).slice(2,9); }
function capitalize(s){ return s.charAt(0).toUpperCase() + s.slice(1); }
function escape(s){ return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function fmtDate(key){ const d = new Date(key+"T00:00:00"); return d.toLocaleDateString(undefined, {weekday:"short", month:"short", day:"numeric"}); }
function fmtMed(key){ const d = new Date(key+"T00:00:00"); return d.toLocaleDateString(undefined, {month:"short", day:"numeric", year:"numeric"}); }
function unit(){ return state.profile.units === "metric" ? "kg" : "lb"; }
function unitVol(){ return state.profile.units === "metric" ? "ml" : "oz"; }

// expose for inline onclicks if any
window.BERMO_TRACKER = { go, removeMealItem, getCurrentDate: () => currentDate, setCurrentDate: (d) => { currentDate = d; } };

// ---------- RENDER ROOT ----------
function renderAll(){
  // top bar
  $("#tbName").textContent = state.profile.name || "Athlete";
  $("#tbAvatar").textContent = (state.profile.name||"A").charAt(0).toUpperCase();
  $("#tbDate").textContent = new Date().toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"});

  if(currentTab === "dashboard") renderDashboard();
  else if(currentTab === "nutrition") renderNutrition();
  else if(currentTab === "fitness") renderFitness();
  else if(currentTab === "body") renderBody();
  else if(currentTab === "history") renderHistory();
  else if(currentTab === "settings") renderSettings();
  else if(currentTab === "goals") renderGoalsView();
  else if(currentTab === "library") renderLibrary();
  else if(currentTab === "lifts") renderLifts();
  else if(currentTab === "coach") renderCoach();
}

// ---------- DASHBOARD ----------
let calRingChart, weeklyChart, weightChart, fitnessHeatChartRef = null;


function renderWater(){
  const grid = $("#waterGrid");
  const cups = 8;
  const ozPerCup = state.goals.water / cups;
  const cur = dayObj(currentDate).water;
  const filled = Math.round(cur / ozPerCup);
  grid.innerHTML = "";
  for(let i=0;i<cups;i++){
    const cell = document.createElement("button");
    cell.className = "water-cell" + (i < filled ? " filled" : "");
    cell.title = `${Math.round(ozPerCup)} ${unitVol()}`;
    cell.textContent = i < filled ? "●" : "";
    cell.addEventListener("click", () => {
      // toggle: clicking sets fill up to (i+1) cups, or clears if already there
      dayObj(currentDate).water = (i+1 === filled) ? i*ozPerCup : (i+1)*ozPerCup;
      save(); renderAll();
    });
    grid.appendChild(cell);
  }
  $("#waterMeta").textContent = `${Math.round(cur)} / ${state.goals.water} ${unitVol()}`;
}

function streakDays(){
  let count = 0;
  let d = new Date();
  while(true){
    const k = todayKey(d);
    if(hasActivity(k)) count++;
    else if(k !== todayKey()) break;
    else break;
    d.setDate(d.getDate()-1);
    if(count > 365) break;
  }
  // recheck loop above needs cleaner pass
  count = 0;
  let cur = new Date();
  while(hasActivity(todayKey(cur))){
    count++;
    cur.setDate(cur.getDate()-1);
    if(count > 365) break;
  }
  return count;
}
function hasActivity(k){
  const d = state.days[k]; if(!d) return false;
  const meals = ["breakfast","lunch","dinner","snacks"].some(m => d.meals[m].length);
  return meals || d.water>0 || (d.sessions && d.sessions.length) || d.wodResult;
}


// ---------- NUTRITION VIEW ----------
function renderNutritionBase(){
  $("#nutDate").textContent = fmtMed(currentDate);
  $("#nutDateInput").value = currentDate;
}

// ---------- FITNESS VIEW ----------
function renderFitnessBase(){
  $("#fitDate").textContent = fmtMed(currentDate);

  // WOD picker / display
  const picker = $("#fitWodPicker");
  picker.innerHTML = DATA.wods.map((w,i) => `<option value="${i}">${escape(w.name)} · ${escape(w.type)}</option>`).join("");
  const day = dayObj(currentDate);
  const idx = day.wodId !== null && day.wodId !== undefined ? day.wodId : (state.wodIndex % DATA.wods.length);
  picker.value = idx;
  const wod = DATA.wods[idx];
  $("#fitWodTitle").textContent = wod.name + (wod.hero ? " ★" : "");
  $("#fitWodScript").textContent = wod.script;
  $("#fitWodType").textContent = wod.type;

  // Lift board is owned by renderLiftsList() (hooked below); nothing to do here.

  // (session list now rendered by renderSessionCard into #sessionCard)

  drawHeatmap();
}

function shuffleWod(){
  const day = dayObj(currentDate);
  let next = (day.wodId === null || day.wodId === undefined) ? state.wodIndex : day.wodId;
  next = (next + 1 + Math.floor(Math.random()*3)) % DATA.wods.length;
  day.wodId = next;
  state.wodIndex = next;
  save();
  renderAll();
}

// "Log a lift" from anywhere lands in the one workout flow. With a name it
// puts that exercise on the selected day (if not already there) and opens
// its sets screen; without one it opens the day's workout chooser.
function openLiftModal(prefillName){
  const k = currentDate || todayKey();
  if(!prefillName){ hvOpen(k, "select"); return; }
  const p = _wkGet(k);
  let idx = p.exercises.findIndex(e => e.name === prefillName);
  if(idx < 0){ p.exercises.push({ name: prefillName, sets: [] }); save(); idx = p.exercises.length - 1; }
  hvOpen(k, "sets", { idx });
}

// Shared optional timer used by lift + cardio modals

function openWodResultModal(){
  const day = dayObj(currentDate);
  const idx = day.wodId !== null && day.wodId !== undefined ? day.wodId : (state.wodIndex % DATA.wods.length);
  const wod = DATA.wods[idx];
  openModal(`Log result · ${wod.name}`, `
    <p style="font-family:var(--font);font-size:12px;color:#888;margin:0 0 8px">${escape(wod.type)}</p>
    <label><span>Score (time, rounds, or load)</span><input id="wodScore" class="search-input" placeholder="e.g. 12:34 or 8 rounds + 12" required></label>
    <label><span>Notes</span><input id="wodNotes" class="search-input" placeholder="RX'd, scaled to ring rows…"></label>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-lime" id="wodSave">Save result</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    $("#wodSave").addEventListener("click", () => {
      const score = $("#wodScore").value.trim();
      if(!score){ toast("Add a score","pink"); return; }
      day.wodResult = { score, notes: $("#wodNotes").value.trim(), wodName: wod.name };
      save(); closeModal(); renderAll();
      toast("WOD logged", "cyan");
    });
  });
}


// ---------- HEATMAP ----------
function drawHeatmap(){
  const wrap = $("#heatmap");
  if(!wrap) return;
  const weeks = 12;
  const today = new Date();
  const start = new Date(today); start.setDate(start.getDate() - weeks*7 + 1);
  // align to Sunday
  while(start.getDay() !== 0) start.setDate(start.getDate()-1);
  let html = "";
  let total = 0;
  for(let w=0; w<weeks; w++){
    html += `<div class="heat-col">`;
    for(let d=0; d<7; d++){
      const dt = new Date(start); dt.setDate(start.getDate() + w*7 + d);
      const key = todayKey(dt);
      const day = state.days[key];
      let intensity = 0;
      if(day){
        const sessCount = (day.sessions||[]).length + (day.wodResult ? 1 : 0);
        if(sessCount === 1) intensity = 1;
        else if(sessCount === 2) intensity = 2;
        else if(sessCount >= 3) intensity = 3;
        if(intensity === 0 && hasActivity(key)) intensity = 1;
      }
      total += intensity;
      html += `<div class="heat-cell h${intensity}" title="${key}"></div>`;
    }
    html += `</div>`;
  }
  wrap.innerHTML = html;
  $("#heatMeta").textContent = total + " active points · 12 wks";
}

// ---------- BODY ----------
function renderBodyBase(){
  const ws = state.weights.slice().sort((a,b)=>a.date.localeCompare(b.date));
  if(ws.length){
    const last = ws[ws.length-1];
    $("#bodyCurrent").textContent = last.val + " " + unit();
    if(ws.length > 1){
      const prev = ws[ws.length-2];
      const delta = (last.val - prev.val).toFixed(1);
      $("#bodyDelta").textContent = (delta>0?"+":"") + delta + " " + unit() + " vs last";
    } else $("#bodyDelta").textContent = "first weigh-in";

    const last7 = ws.slice(-7);
    const avg7 = last7.reduce((s,x)=>s+x.val,0)/last7.length;
    $("#body7").textContent = avg7.toFixed(1) + " " + unit();
  } else {
    $("#bodyCurrent").textContent = "—"; $("#bodyDelta").textContent = "Log first weigh-in";
    $("#body7").textContent = "—";
  }
  $("#bodyGoal").textContent = state.goals.weight ? state.goals.weight + " " + unit() : "—";
  if(state.goals.weight && ws.length){
    const last = ws[ws.length-1].val;
    const delta = (last - state.goals.weight).toFixed(1);
    $("#bodyGoalDelta").textContent = (delta>0?"+":"") + delta + " " + unit() + " from goal";
  } else $("#bodyGoalDelta").textContent = "set in settings";

  drawWeightChart();

  // weigh list
  $("#weighList").innerHTML = ws.slice().reverse().slice(0,12).map((w,i,arr) => {
    const next = arr[i+1];
    let delta = "—", cls = "flat";
    if(next){
      const d = (w.val - next.val).toFixed(1);
      delta = (d>0?"+":"") + d;
      cls = d>0?"up":(d<0?"down":"flat");
    }
    return `<li class="weigh-row">
      <div><div class="w-val">${w.val} ${unit()}</div><div class="w-date">${fmtDate(w.date)}</div></div>
      <span class="w-delta ${cls}">${delta}</span>
    </li>`;
  }).join("");

  // measurements
  $("#measList").innerHTML = state.measurements.slice().reverse().slice(0,12).map(m => `
    <li class="weigh-row">
      <div><div class="w-val">${escape(m.type)}: ${m.val}</div><div class="w-date">${fmtDate(m.date)}</div></div>
    </li>`).join("");
}

function drawWeightChart(){
  const ctx = $("#weightChart").getContext("2d");
  if(weightChart) weightChart.destroy();
  const ws = state.weights.slice().sort((a,b)=>a.date.localeCompare(b.date)).slice(-30);
  weightChart = new Chart(ctx, {
    type:"line",
    data:{
      labels: ws.map(w => fmtDate(w.date)),
      datasets:[{
        data: ws.map(w => w.val),
        borderColor:("" + TC.acc + ""), backgroundColor:("rgba(" + TC.accRgb + ",0.1)"),
        fill:true, tension:.3, pointRadius:3, pointBackgroundColor:("" + TC.acc + ""),
        borderWidth:2.5
      }]
    },
    options:{
      plugins:{legend:{display:false}},
      scales:{
        y:{grid:{color:"rgba(255,255,255,.06)"}, ticks:{color:("" + TC.txt2 + ""),font:{size:10}}},
        x:{grid:{display:false}, ticks:{color:("" + TC.txt2 + ""),font:{size:10},maxRotation:0,autoSkip:true}}
      }
    }
  });
  if(ws.length){
    $("#bodyRange").textContent = fmtDate(ws[0].date) + " → " + fmtDate(ws[ws.length-1].date);
  } else $("#bodyRange").textContent = "no data";
}

function openWeighInModal(){
  openModal("Weigh in", `
    <div class="form-grid">
      <label><span>Weight (${unit()})</span><input id="wiVal" type="number" step="0.1" required></label>
      <label><span>Date</span><input id="wiDate" type="date" value="${currentDate}"></label>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="wiSave">Log weigh-in</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    $("#wiSave").addEventListener("click", () => {
      const val = parseFloat($("#wiVal").value);
      if(isNaN(val)){ toast("Enter weight","pink"); return; }
      state.weights.push({ date: $("#wiDate").value || currentDate, val });
      save(); closeModal(); renderAll();
      toast("Weigh-in logged","cyan");
    });
  });
}
function openMeasureModal(){
  openModal("Measurement", `
    <div class="form-grid">
      <label><span>Type</span>
        <select id="mType">
          <option value="waist">Waist</option>
          <option value="chest">Chest</option>
          <option value="hips">Hips</option>
          <option value="arm">Arm</option>
          <option value="thigh">Thigh</option>
          <option value="bodyfat">Body Fat %</option>
        </select>
      </label>
      <label><span>Value</span><input id="mVal" type="number" step="0.1" required></label>
    </div>
    <label><span>Date</span><input id="mDate" type="date" value="${currentDate}"></label>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="mSave">Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    $("#mSave").addEventListener("click", () => {
      const val = parseFloat($("#mVal").value);
      if(isNaN(val)){ toast("Enter a value","pink"); return; }
      state.measurements.push({
        date: $("#mDate").value || currentDate,
        type: $("#mType").value, val
      });
      save(); closeModal(); renderAll();
      toast("Measurement saved","cyan");
    });
  });
}

// ---------- HISTORY ----------
function renderHistory(){
  const filter = $("#historyFilter").value;
  const rows = [];
  Object.keys(state.days).sort().reverse().forEach(k => {
    const day = state.days[k];
    if(filter === "all" || filter === "meal"){
      let totalCal = 0, items = 0;
      ["breakfast","lunch","dinner","snacks"].forEach(m => {
        day.meals[m].forEach(it => { totalCal += it.cal; items++; });
      });
      if(items) rows.push({ date:k, tag:"meal", body:`<strong>${items}</strong> food items · ${Math.round(totalCal)} kcal` });
    }
    if(filter === "all" || filter === "workout"){
      (day.sessions||[]).forEach(s => {
        rows.push({ date:k, tag:"workout", body:`<strong>${escape(s.name)}</strong> · ${s.weight}${unit()} × ${s.reps} × ${s.sets}` });
      });
      if(day.wodResult){
        rows.push({ date:k, tag:"wod", body:`<strong>WOD ${escape(day.wodResult.wodName||"")}</strong> · ${escape(day.wodResult.score)}` });
      }
    }
  });
  if(filter === "all" || filter === "weight"){
    state.weights.slice().reverse().forEach(w => rows.push({ date:w.date, tag:"weight", body:`<strong>Weigh-in</strong> · ${w.val} ${unit()}` }));
  }
  rows.sort((a,b) => b.date.localeCompare(a.date));
  $("#timeline").innerHTML = rows.map(r => `
    <li class="tl-row">
      <span class="tl-date">${fmtDate(r.date)}</span>
      <span class="tl-tag s-tag t-${r.tag === "wod" ? "wod" : (r.tag === "workout" ? "strength" : (r.tag === "weight" ? "cardio" : ""))}">${r.tag}</span>
      <span class="tl-body">${r.body}</span>
    </li>
  `).join("");
}

// ---------- SETTINGS ----------
function renderSettingsBase(){
  $("#setName").value = state.profile.name;
  $("#setUnits").value = state.profile.units;
  $("#setCal").value = state.goals.cal;
  $("#setP").value = state.goals.protein;
  $("#setC").value = state.goals.carbs;
  $("#setF").value = state.goals.fat;
  $("#setFiber").value = state.goals.fiber != null ? state.goals.fiber : 30;
  $("#setSugar").value = state.goals.sugar != null ? state.goals.sugar : 25;
  $("#setWater").value = state.goals.water;
  $("#setGoalWeight").value = state.goals.weight || "";
  // Layout card
  const stStart = $("#setStartTab"); if(stStart) stStart.value = state.profile.startTab || "dashboard";
  const stFood = $("#setFoodMode"); if(stFood) stFood.value = state.profile.foodMode || "search";
  $("#cfList").innerHTML = state.customFoods.map(f => `
    <li class="meal-item" style="background:#fff;border:1px solid var(--lgray)">
      <div>
        <div class="mi-name">${escape(f.name)}</div>
        <div class="mi-meta">${escape(f.serving||"")} · P${f.p} C${f.c} F${f.f}</div>
      </div>
      <div style="display:flex;align-items:center;gap:10px">
        <span class="mi-cal">${f.cal} kcal</span>
        <button class="mi-del" data-cf="${f.id}">×</button>
      </div>
    </li>`).join("");
  $$("#cfList .mi-del").forEach(b => b.addEventListener("click", () => {
    state.customFoods = state.customFoods.filter(x => x.id !== b.dataset.cf);
    save(); renderSettings();
  }));
}
// Switching lb <-> kg used to relabel history without converting it, so
// 135 lb became "135 kg". Every stored lifting weight converts with it.
const LB_PER_KG = 2.20462;
function convertStoredWeights(factor){
  const r1 = (v) => Math.round((+v || 0) * factor * 10) / 10;
  let n = 0;
  Object.values(state.days || {}).forEach(d => (d.sessions || []).forEach(x => { if(x.type !== "cardio" && x.weight){ x.weight = r1(x.weight); n++; } }));
  Object.values(state.plan || {}).forEach(wk => Object.values(wk || {}).forEach(d => (d && d.exercises || []).forEach(e => (e.sets || []).forEach(st => { if(st.weight) st.weight = r1(st.weight); }))));
  Object.values(state.prs || {}).forEach(p => { if(p && p.val){ p.val = Math.round(p.val * factor); p.unit = unit(); } });
  Object.values(state.prsRep || {}).forEach(byRep => Object.values(byRep || {}).forEach(p => { if(p && p.val) p.val = Math.round(p.val * factor); }));
  return n;
}
function saveProfile(e){
  e.preventDefault();
  state.profile.name = $("#setName").value.trim() || "Athlete";
  const before = state.profile.units || "imperial", after = $("#setUnits").value;
  state.profile.units = after;
  if(before !== after){
    const n = convertStoredWeights(after === "metric" ? 1 / LB_PER_KG : LB_PER_KG);
    toast(`Converted ${n} logged sets to ${unit()}`, "cyan");
  } else toast("Profile saved","cyan");
  save(); renderAll();
}
function saveGoals(e){
  e.preventDefault();
  state.goals.cal = parseInt($("#setCal").value,10) || 2200;
  state.goals.protein = parseInt($("#setP").value,10) || 0;
  state.goals.carbs = parseInt($("#setC").value,10) || 0;
  state.goals.fat = parseInt($("#setF").value,10) || 0;
  state.goals.fiber = parseInt($("#setFiber").value,10) || 30;
  state.goals.sugar = parseInt($("#setSugar").value,10) || 25;
  state.goals.water = parseInt($("#setWater").value,10) || 64;
  const gw = parseFloat($("#setGoalWeight").value);
  state.goals.weight = isNaN(gw) ? null : gw;
  save(); renderAll();
  toast("Goals saved","cyan");
}

// ---------- Macro / calorie reconcile ----------
// When the user edits one macro field (P/C/F) and the macros no longer
// sum to the calorie target (within 5 kcal), ask whether to:
//   A) update calories to match the new macro total, or
//   B) rebalance the other two macros proportionally to keep the cal target
function _macrosToCal(p, c, f){ return p*4 + c*4 + f*9; }
function _reconcileMacros(changedField){
  const calEl = $("#setCal"); const pEl = $("#setP"); const cEl = $("#setC"); const fEl = $("#setF");
  if(!calEl || !pEl || !cEl || !fEl) return;
  const cal = parseInt(calEl.value, 10) || 0;
  const p = parseInt(pEl.value, 10) || 0;
  const c = parseInt(cEl.value, 10) || 0;
  const f = parseInt(fEl.value, 10) || 0;
  const sum = _macrosToCal(p, c, f);
  if(cal === 0 || sum === 0) return;
  if(Math.abs(sum - cal) <= 5) return;

  const fieldName = { p:"protein", c:"carbs", f:"fat" }[changedField] || "macro";
  const changedVal = { p, c, f }[changedField];

  openModal("Reconcile macros", `
    <p style="font-size:13px;color:#444;line-height:1.6;margin:0 0 10px">
      You changed <b>${fieldName}</b> to <b>${changedVal}g</b>. Your macros now total
      <b>${sum} kcal</b> but the calorie goal says <b>${cal} kcal</b>.
    </p>
    <p style="font-size:12px;color:#666;line-height:1.5;margin:0 0 14px">
      Pick one — both options keep your new ${fieldName} value:
    </p>
    <div class="modal-foot" style="flex-direction:column;gap:8px;align-items:stretch">
      <button class="btn btn-cyan" id="recCal">Set calories to ${sum} kcal (match new macros)</button>
      <button class="btn btn-ghost" id="recMac">Keep ${cal} kcal — rebalance other macros</button>
      <button class="btn btn-ghost btn-sm" data-close>Leave as-is for now</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    document.getElementById("recCal").addEventListener("click", () => {
      $("#setCal").value = sum;
      closeModal();
      toast(`Calories updated to ${sum}`, "cyan");
    });
    document.getElementById("recMac").addEventListener("click", () => {
      // Rebalance the OTHER two macros proportionally to fill (cal − changedMacroCal)
      const changedCal = changedField === "f" ? changedVal*9 : changedVal*4;
      const remainingCal = Math.max(0, cal - changedCal);
      // Default split for the other two — preserve their existing ratio
      const others = changedField === "p" ? [["c", c, 4], ["f", f, 9]]
                   : changedField === "c" ? [["p", p, 4], ["f", f, 9]]
                                          : [["p", p, 4], ["c", c, 4]];
      const cur = [others[0][1] * others[0][2], others[1][1] * others[1][2]];
      const total = cur[0] + cur[1] || 1;
      const newCal0 = remainingCal * (cur[0] / total);
      const newCal1 = remainingCal * (cur[1] / total);
      const new0 = Math.max(0, Math.round(newCal0 / others[0][2]));
      const new1 = Math.max(0, Math.round(newCal1 / others[1][2]));
      $("#set" + others[0][0].toUpperCase()).value = new0;
      $("#set" + others[1][0].toUpperCase()).value = new1;
      closeModal();
      toast(`Rebalanced ${others[0][0].toUpperCase()}/${others[1][0].toUpperCase()} to keep ${cal} kcal`, "cyan");
    });
  });
}
// Same idea but in reverse: when user changes calories, ask if they want to
// scale the macros proportionally to the new calorie target.
function _reconcileCalories(){
  const calEl = $("#setCal"); const pEl = $("#setP"); const cEl = $("#setC"); const fEl = $("#setF");
  if(!calEl || !pEl || !cEl || !fEl) return;
  const cal = parseInt(calEl.value, 10) || 0;
  const p = parseInt(pEl.value, 10) || 0;
  const c = parseInt(cEl.value, 10) || 0;
  const f = parseInt(fEl.value, 10) || 0;
  const sum = _macrosToCal(p, c, f);
  if(cal === 0 || sum === 0) return;
  if(Math.abs(sum - cal) <= 5) return;
  const ratio = cal / sum;
  const newP = Math.round(p * ratio);
  const newC = Math.round(c * ratio);
  const newF = Math.round(f * ratio);
  openModal("Scale macros to match?", `
    <p style="font-size:13px;color:#444;line-height:1.6;margin:0 0 10px">
      You set calories to <b>${cal} kcal</b>. Current macros total <b>${sum} kcal</b>.
    </p>
    <p style="font-size:12px;color:#666;line-height:1.5;margin:0 0 14px">
      Scale macros proportionally to the new calorie target?
    </p>
    <table style="width:100%;font-size:13px;color:#444;margin:0 0 14px;border-collapse:collapse">
      <tr><th style="text-align:left;padding:4px 0">Macro</th><th style="text-align:right;padding:4px 0">Now</th><th style="text-align:right;padding:4px 0">After scaling</th></tr>
      <tr><td>Protein</td><td style="text-align:right">${p}g</td><td style="text-align:right;color:var(--cyan);font-weight:700">${newP}g</td></tr>
      <tr><td>Carbs</td><td style="text-align:right">${c}g</td><td style="text-align:right;color:var(--cyan);font-weight:700">${newC}g</td></tr>
      <tr><td>Fat</td><td style="text-align:right">${f}g</td><td style="text-align:right;color:var(--cyan);font-weight:700">${newF}g</td></tr>
    </table>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Keep current macros</button>
      <button class="btn btn-cyan" id="scaleApply">Scale macros</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    document.getElementById("scaleApply").addEventListener("click", () => {
      $("#setP").value = newP; $("#setC").value = newC; $("#setF").value = newF;
      closeModal();
      toast("Macros scaled to new cal target", "cyan");
    });
  });
}
onReady(() => {
  // Wire reconcile prompts. Use 'change' (fires on blur or Enter) so we
  // don't badger the user mid-typing.
  const wire = (id, field) => {
    const el = document.getElementById(id);
    if(!el) return;
    el.addEventListener("change", () => _reconcileMacros(field));
  };
  wire("setP", "p"); wire("setC", "c"); wire("setF", "f");
  const calEl = document.getElementById("setCal");
  if(calEl) calEl.addEventListener("change", _reconcileCalories);
});
function addCustomFood(e){
  e.preventDefault();
  const f = {
    id: "cf-"+uid(), custom:true,
    name: $("#cfName").value.trim(),
    serving: $("#cfServing").value.trim(),
    cal: parseInt($("#cfCal").value,10) || 0,
    p: parseFloat($("#cfP").value) || 0,
    c: parseFloat($("#cfC").value) || 0,
    f: parseFloat($("#cfF").value) || 0,
  };
  if(!f.name){ toast("Add a name","pink"); return; }
  state.customFoods.push(f);
  save(); renderSettings();
  e.target.reset();
  toast(`Added ${f.name}`,"cyan");
}
function exportData(){
  const blob = new Blob([JSON.stringify(state,null,2)], {type:"application/json"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `bermo-tracker-${todayKey()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}
function logout(){
  state.profile.onboarded = false;
  save();
  showGate();
}
// Destructive actions deserve better than a browser confirm(), which is
// unstyleable, easy to dismiss by accident, and on iOS looks like a phishing
// popup. This one names the consequence and offers the export first.
function confirmDestructive(opts, onYes){
  const o = opts || {};
  openModal(o.title || "Are you sure?", `
    <p class="hn-intro">${escape(o.body || "")}</p>
    ${o.warn ? `<div class="cd-warn">${escape(o.warn)}</div>` : ""}
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      ${o.exportFirst ? `<button class="btn btn-ghost" id="cdExport">Export a backup</button>` : ""}
      <button class="btn btn-pink" id="cdYes">${escape(o.cta || "DO IT")}</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const ex = document.getElementById("cdExport");
    if(ex) ex.addEventListener("click", () => { try{ exportData(); }catch(e){ _report("caught", e); } });
    document.getElementById("cdYes").addEventListener("click", () => { closeModal(); onYes(); });
  });
}

function resetAll(){
  confirmDestructive({
    title: "Wipe everything?",
    body: cloudSignedIn()
      ? "Every meal, workout, weigh-in, goal and note will be deleted from this device and from your account. There is no undo."
      : "Every meal, workout, weigh-in, goal and note in this app will be deleted from this device. There is no undo and no copy on a server.",
    warn: "Export a backup first — that file restores everything.",
    cta: "WIPE IT ALL",
    exportFirst: true,
  }, () => {
    const gymHub = cloudSignedIn() ? state.coach : null;   // a personal wipe never touches the gym
    state = defaultState();
    if(gymHub) state.coach = gymHub;
    try{ if(cloudSignedIn()){ cloudMeta().wipe = true; cloudMetaSave(); } }catch(e){ _report("cloud wipe", e); }
    save();
    showGate();
  });
}

// ---------- BOOT ----------
onReady(init);
onReady(() => { try{ exPhotoLoadAll().then(() => { if(typeof renderAll === "function") renderAll(); }); }catch(e){ console.warn("photos", e); } });


// =================================================================
// APPLE HEALTH CSV IMPORT (Health Auto Export format)
// =================================================================
function bindImport(){
  const btn = document.getElementById("importBtn");
  const file = document.getElementById("importFile");
  if(!btn || !file) return;
  btn.addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const f = file.files && file.files[0];
    if(!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try{
        const text = reader.result;
        let result;
        if(f.name.toLowerCase().endsWith(".json")){
          result = importHealthJSON(text);
        } else {
          result = importHealthCSV(text);
        }
        // A full tracker export replaces everything — that needs a real
        // confirmation, not a browser dialog fired from inside a parser.
        if(result && result.needsConfirm){
          const payload = result.payload;
          file.value = "";
          confirmDestructive({
            title: "Restore this backup?",
            body: `This file is a full tracker export with ${Object.keys(payload.days||{}).length} logged day${Object.keys(payload.days||{}).length===1?"":"s"}. Restoring it REPLACES everything currently on this device.`,
            warn: "Export your current data first if you want to keep it.",
            cta: "RESTORE IT",
            exportFirst: true,
          }, () => {
            state = payload;
            save(); renderAll();
            toast(`Restored ${(payload.weights||[]).length} weigh-ins and ${Object.keys(payload.days||{}).length} days`, "cyan");
          });
          return;
        }
        save(); renderAll();
        const parts = [];
        if(result.weights) parts.push(`${result.weights} weigh-in${result.weights===1?"":"s"}`);
        if(result.bf)      parts.push(`${result.bf} body fat`);
        if(result.lean)    parts.push(`${result.lean} lean mass`);
        if(result.other)   parts.push(`${result.other} other`);
        toast(parts.length ? "Imported " + parts.join(" · ") : "Nothing imported", parts.length ? "cyan" : "pink");
      } catch(err){
        console.error(err);
        toast("Import failed: " + err.message, "pink");
      }
      file.value = "";
    };
    reader.readAsText(f);
  });
}

function importHealthCSVCore(text){
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if(lines.length < 2) throw new Error("CSV is empty");
  const headers = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g,"").toLowerCase());

  // Find columns
  const findCol = (...needles) => {
    for(let i=0;i<headers.length;i++){
      const h = headers[i];
      if(needles.some(n => h.includes(n))) return i;
    }
    return -1;
  };
  const dateIdx   = findCol("date","start","time");
  const typeIdx   = findCol("type","metric","name");
  const valIdx    = findCol("value","amount","qty");
  const weightCol = findCol("body mass","weight","bodymass");
  const bfCol     = findCol("body fat percentage","body fat","bodyfat");
  const leanCol   = findCol("lean body mass","lean mass");

  if(dateIdx === -1) throw new Error("No date column found");

  let added = { weights:0, bf:0, lean:0, other:0 };

  for(let i=1; i<lines.length; i++){
    const cells = parseCsvLine(lines[i]);
    if(!cells.length) continue;
    const dateStr = (cells[dateIdx]||"").trim();
    if(!dateStr) continue;
    const date = parseDate(dateStr);
    if(!date) continue;

    // Wide format: explicit metric columns
    if(weightCol > -1){
      const v = parseFloat(cells[weightCol]);
      if(!isNaN(v) && v > 0){ state.weights.push({date, val:round1(v)}); added.weights++; }
    }
    if(bfCol > -1){
      const v = parseFloat(cells[bfCol]);
      if(!isNaN(v) && v > 0){ state.measurements.push({date, type:"bodyfat", val:round1(v)}); added.bf++; }
    }
    if(leanCol > -1){
      const v = parseFloat(cells[leanCol]);
      if(!isNaN(v) && v > 0){ state.measurements.push({date, type:"lean", val:round1(v)}); added.lean++; }
    }

    // Long format: type + value columns
    if(weightCol === -1 && bfCol === -1 && leanCol === -1 && typeIdx > -1 && valIdx > -1){
      const t = (cells[typeIdx]||"").toLowerCase();
      const v = parseFloat(cells[valIdx]);
      if(isNaN(v)) continue;
      if(t.includes("body mass") || t === "weight" || t === "bodymass"){
        state.weights.push({date, val:round1(v)}); added.weights++;
      } else if(t.includes("body fat") || t.includes("bodyfat")){
        state.measurements.push({date, type:"bodyfat", val:round1(v)}); added.bf++;
      } else if(t.includes("lean")){
        state.measurements.push({date, type:"lean", val:round1(v)}); added.lean++;
      } else if(t.length){
        state.measurements.push({date, type:t.slice(0,20), val:round1(v)}); added.other++;
      }
    }
  }

  // Sort weights by date for clean charting
  state.weights.sort((a,b)=>a.date.localeCompare(b.date));
  return added;
}

function importHealthJSON(text){
  // Health Auto Export JSON: { data: { metrics: [{ name, units, data: [{date,qty}] }] } }
  // Or our own tracker JSON export — detect by shape
  const obj = JSON.parse(text);
  if(obj && obj.profile && obj.days){
    // Our own export — hand it back so the caller can confirm properly
    return { needsConfirm: true, payload: obj, weights:0, bf:0, lean:0, other:0 };
  }
  let added = { weights:0, bf:0, lean:0, other:0 };
  const metrics = (obj.data && obj.data.metrics) || obj.metrics || [];
  metrics.forEach(m => {
    const name = (m.name||"").toLowerCase();
    (m.data||[]).forEach(p => {
      const date = parseDate(p.date || p.startDate);
      const v = parseFloat(p.qty != null ? p.qty : p.value);
      if(!date || isNaN(v) || v <= 0) return;
      if(name.includes("body_mass") || name.includes("weight")){
        state.weights.push({date, val:round1(v)}); added.weights++;
      } else if(name.includes("body_fat")){
        state.measurements.push({date, type:"bodyfat", val:round1(v)}); added.bf++;
      } else if(name.includes("lean")){
        state.measurements.push({date, type:"lean", val:round1(v)}); added.lean++;
      }
    });
  });
  state.weights.sort((a,b)=>a.date.localeCompare(b.date));
  return added;
}

function parseCsvLine(line){
  const out = []; let cur = ""; let inQ = false;
  for(let i=0; i<line.length; i++){
    const c = line[i];
    if(c === '"'){ inQ = !inQ; continue; }
    if(c === ',' && !inQ){ out.push(cur); cur = ""; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}
function parseDate(s){
  if(!s) return null;
  const d = new Date(s);
  if(!isNaN(d.getTime())) return todayKey(d);
  // Try MM/DD/YYYY
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if(m){
    let yr = m[3]; if(yr.length === 2) yr = "20" + yr;
    return `${yr}-${m[1].padStart(2,"0")}-${m[2].padStart(2,"0")}`;
  }
  return null;
}
function round1(v){ return Math.round(v * 10) / 10; }

// =================================================================
// MACRO AUTO-REBALANCE on calorie change
// =================================================================
function rebalanceMacros(cal){
  return {
    protein: Math.round(cal * 0.30 / 4),
    carbs:   Math.round(cal * 0.40 / 4),
    fat:     Math.round(cal * 0.30 / 9),
  };
}

// Boot extensions — call after main init
onReady(() => {
  bindImport();
  // Auto-rebalance: when #setCal changes in settings, suggest new macros
  const calInput = document.getElementById("setCal");
  if(calInput){
    calInput.addEventListener("change", () => {
      const v = parseInt(calInput.value, 10);
      if(!v || v < 800) return;
      const m = rebalanceMacros(v);
      const p = document.getElementById("setP");
      const c = document.getElementById("setC");
      const f = document.getElementById("setF");
      if(p) p.value = m.protein;
      if(c) c.value = m.carbs;
      if(f) f.value = m.fat;
    });
  }
});


// =================================================================
// APPLE-STYLE ACTIVITY RINGS (Move / Exercise / Stand)
// =================================================================
function autoComputeActivity(key){
  const day = dayObj(key);
  let move = 0, exerciseMin = 0;
  const standHours = new Set();
  (day.sessions || []).forEach(s => {
    // Cardio sessions carry their own MET-derived calories + duration
    if(s.type === "cardio" && s.durationMin){
      move += s.calories || 0;
      exerciseMin += s.durationMin;
      return;
    }
    const reps = s.reps || 1, sets = s.sets || 1, weight = s.weight || 0;
    move += Math.round(sets * reps * Math.max(weight, 10) * 0.0008);
    exerciseMin += sets * 2;
  });
  if(day.workoutSession && day.workoutSession.exercises){
    Object.values(day.workoutSession.exercises).forEach(ex => {
      (ex.sets || []).forEach(set => {
        if(set.loggedAt) standHours.add(new Date(set.loggedAt).getHours());
      });
    });
  }
  const slotHr = { breakfast:8, lunch:12, dinner:18, snacks:15 };
  if(day.meals){
    Object.keys(slotHr).forEach(slot => {
      if(day.meals[slot] && day.meals[slot].length) standHours.add(slotHr[slot]);
    });
  }
  if((day.water||0) > 0) standHours.add(10);
  return { move, exercise: exerciseMin, stand: standHours.size };
}
function getActivityForDay(key){
  const day = dayObj(key);
  // Manual override wins
  if(day.activity && day.activity.manual){
    return day.activity;
  }
  // Apple Health import for this date wins next
  const ah = (state.appleHealth || []).find(x => x.date === key);
  if(ah){
    return {
      move: ah.activeEnergyKcal || 0,
      exercise: ah.exerciseMinutes || 0,
      stand: ah.standHours || 0,
      source: "applehealth"
    };
  }
  // Otherwise auto-derive from logs
  const auto = autoComputeActivity(key);
  if(!day.activity) day.activity = { move:0, exercise:0, stand:0 };
  return { ...auto, source: "auto" };
}
function getActivityGoals(){
  if(!state.activityGoals) state.activityGoals = { move:800, exercise:60, stand:16 };
  return state.activityGoals;
}

function drawActivityRingsBase(){
  const canvas = document.getElementById("rings3");
  if(!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  const cx = w/2, cy = h/2;
  const a = getActivityForDay(currentDate);
  const g = getActivityGoals();
  const rings = [
    { color:"#ff453a", track:"#3a0a14", val:a.move,     goal:g.move,     r:88, lw:18 }, // Move (red)
    { color:("" + TC.acc + ""), track:("" + TC.cell2 + ""), val:a.exercise, goal:g.exercise, r:65, lw:18 }, // Exercise (lime)
    { color:("" + TC.acc + ""), track:"#003a32", val:a.stand,    goal:g.stand,    r:42, lw:18 }, // Stand (cyan)
  ];
  rings.forEach(ring => {
    ctx.beginPath();
    ctx.lineWidth = ring.lw;
    ctx.lineCap = "round";
    ctx.strokeStyle = ring.track;
    ctx.arc(cx, cy, ring.r, 0, Math.PI*2);
    ctx.stroke();

    const pct = Math.min(1, ring.val / Math.max(1, ring.goal));
    if(pct > 0){
      ctx.beginPath();
      ctx.strokeStyle = ring.color;
      ctx.arc(cx, cy, ring.r, -Math.PI/2, -Math.PI/2 + pct * Math.PI*2);
      ctx.stroke();
    }
  });

  document.getElementById("r3Move").textContent = `${Math.round(a.move)}/${g.move}`;
  document.getElementById("r3Ex").textContent   = `${Math.round(a.exercise)}/${g.exercise}`;
  document.getElementById("r3St").textContent   = `${Math.round(a.stand)}/${g.stand}`;

  // Weekly strip
  const wk = document.getElementById("rings3Week");
  if(wk){
    let html = "";
    for(let i=6; i>=0; i--){
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = todayKey(d);
      const da = (state.days[k] && state.days[k].activity) || { move:0, exercise:0, stand:0 };
      const m = Math.min(1, da.move/g.move) * 100;
      const e = Math.min(1, da.exercise/g.exercise) * 100;
      const s = Math.min(1, da.stand/g.stand) * 100;
      const dayLetter = d.toLocaleDateString(undefined,{weekday:"narrow"});
      html += `<div class="rwk" title="${k}">
        <div class="rwk-stack">
          <div class="rwk-bar rwk-move"><span style="height:${m}%"></span></div>
          <div class="rwk-bar rwk-ex"><span style="height:${e}%"></span></div>
          <div class="rwk-bar rwk-st"><span style="height:${s}%"></span></div>
        </div>
        <div class="rwk-day">${dayLetter}</div>
      </div>`;
    }
    wk.innerHTML = html;
  }
}

function openActivityLogModal(){
  const a = getActivityForDay(currentDate);
  const g = getActivityGoals();
  const sourceLabel = a.source === "applehealth" ? "Apple Health import" : a.source === "auto" ? "Auto-derived from your logs" : a.manual ? "Manual entry (override)" : "Manual entry";
  const sessionsToday = ((state.days[currentDate] || {}).sessions || []).length;
  openModal("Log activity for " + fmtDate(currentDate), `
    <p style="font-size:11px;color:#888;letter-spacing:1px;text-transform:uppercase;font-weight:700;margin:0 0 4px">Source: ${sourceLabel}</p>
    <p style="font-size:12px;color:#888;line-height:1.5;margin:0 0 10px">Type the numbers from your watch, or snap a photo of the Activity / Health screen and AI will read it.</p>
    <div class="aw-snap-row">
      <button type="button" class="btn btn-cyan" id="awSnapBtn" style="width:100%">Snap Apple Watch / Health screen</button>
      <input type="file" id="awSnapFile" accept="image/*" capture="environment" style="display:none">
      <div id="awSnapStatus" style="font-size:12px;color:#666;text-align:center;margin-top:6px"></div>
    </div>
    <div class="form-grid" style="margin-top:10px">
      <label><span>Move (cal burned)</span><input id="actMove" type="number" min="0" max="5000" value="${a.move||""}" placeholder="0"></label>
      <label><span>Exercise (min)</span><input id="actEx" type="number" min="0" max="600" value="${a.exercise||""}" placeholder="0"></label>
      <label><span>Stand (hrs)</span><input id="actSt" type="number" min="0" max="24" value="${a.stand||""}" placeholder="0"></label>
    </div>
    <div class="act-workout-block" style="margin-top:12px;padding:10px;border:1px dashed var(--navy-line-2);border-radius:8px">
      <p style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--cyan);font-weight:700;margin:0 0 6px">${sessionsToday ? "Workout already logged" : "What did you do?"}</p>
      ${sessionsToday
        ? `<p style="font-size:11px;color:#888;margin:0">${sessionsToday} session(s) on the lift page. Skip the box below — Move/Exercise will auto-fill from those.</p>`
        : `<input id="actWorkoutText" type="text" placeholder="e.g. 30 min run · CrossFit WOD · Legs day" style="width:100%;padding:8px 10px;border-radius:6px;font-size:13px">
           <label style="display:flex;gap:6px;align-items:center;margin-top:8px;font-size:11px;color:#bbb">
             <input id="actAlsoLog" type="checkbox" checked> Also log it on the Fitness page
           </label>`}
    </div>
    <details style="margin-top:8px">
      <summary style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#888;font-weight:700;cursor:pointer">Adjust goals</summary>
      <div class="form-grid" style="margin-top:10px">
        <label><span>Move goal</span><input id="goalMove" type="number" min="100" max="3000" value="${g.move}"></label>
        <label><span>Exercise goal</span><input id="goalEx" type="number" min="10" max="240" value="${g.exercise}"></label>
        <label><span>Stand goal</span><input id="goalSt" type="number" min="6" max="24" value="${g.stand}"></label>
      </div>
    </details>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-ghost" id="actAuto">↻ Use auto-derived</button>
      <button class="btn btn-cyan" id="actSave">Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const auto = document.getElementById("actAuto");
    if(auto) auto.addEventListener("click", () => {
      const day = dayObj(currentDate);
      delete day.activity;
      save(); closeModal(); renderAll();
      toast("Switched to auto-derived activity", "cyan");
    });

    // Apple Watch / Health screenshot OCR via AI (BYOK)
    const snapBtn = document.getElementById("awSnapBtn");
    const snapFile = document.getElementById("awSnapFile");
    const snapStatus = document.getElementById("awSnapStatus");
    if(snapBtn && snapFile){
      snapBtn.addEventListener("click", () => {
        if(!getAI || !getAI().key){
          if(typeof openAIKeyPrompt === "function"){
            closeModal();
            openAIKeyPrompt("Snap a photo of the Apple Watch / Health screen → AI reads Move, Exercise, and Stand for you.");
          } else {
            toast("Add an AI key in Settings to use screenshot import","pink");
          }
          return;
        }
        snapFile.click();
      });
      snapFile.addEventListener("change", async () => {
        if(!snapFile.files[0]) return;
        snapStatus.textContent = "Compressing screenshot…";
        try {
          const b64 = await compressImage(snapFile.files[0], 1280);
          snapStatus.textContent = "Reading numbers with AI…";
          const prompt = `You are reading an Apple Watch Activity ring summary or Apple Health screen.
Extract today's three values. Respond with ONLY valid JSON, no prose, no markdown:
{"move": <calories burned, integer>, "exercise": <minutes, integer>, "stand": <hours, integer>, "confidence": <0..1>}
Rules:
- "move" = Active Energy / Move ring (kcal). If shown as "kJ", convert to kcal (kJ * 0.239).
- "exercise" = Exercise minutes. If shown as "Apple Exercise Time" use that.
- "stand" = Stand hours (count of stand hours, max 24).
- If a value is not visible, use 0.
- No keys other than the four above.`;
          const text = await aiRequest(prompt, b64);
          let parsed;
          try { parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,"").replace(/```\s*$/,"")); }
          catch(e){
            const m = text.match(/\{[\s\S]*\}/);
            if(m) parsed = JSON.parse(m[0]);
            else throw new Error("AI response was not valid JSON");
          }
          const m = document.getElementById("actMove");
          const ex = document.getElementById("actEx");
          const st = document.getElementById("actSt");
          if(m && parsed.move != null) m.value = Math.round(parsed.move);
          if(ex && parsed.exercise != null) ex.value = Math.round(parsed.exercise);
          if(st && parsed.stand != null) st.value = Math.round(parsed.stand);
          const conf = parsed.confidence != null ? ` · ${Math.round(parsed.confidence*100)}% confident` : "";
          snapStatus.innerHTML = `<span style="color:var(--cyan)">✓ Filled in${conf} — review and Save</span>`;
        } catch(err){
          snapStatus.innerHTML = `<span style="color:var(--pink)">Failed: ${escape(err.message)}. Type the numbers below.</span>`;
        } finally {
          snapFile.value = "";
        }
      });
    }

    document.getElementById("actSave").addEventListener("click", () => {
      const day = dayObj(currentDate);
      day.activity = {
        move: parseFloat(document.getElementById("actMove").value) || 0,
        exercise: parseFloat(document.getElementById("actEx").value) || 0,
        stand: parseFloat(document.getElementById("actSt").value) || 0,
        manual: true,
      };
      // Optional: log workout description to fitness page
      const workoutEl = document.getElementById("actWorkoutText");
      const alsoLogEl = document.getElementById("actAlsoLog");
      if(workoutEl && workoutEl.value.trim() && alsoLogEl && alsoLogEl.checked){
        // Same parser as everywhere else, so a typed workout here lands as
        // real movements the muscle map and PR engine can actually read.
        const parsedW = parseWorkoutText(workoutEl.value);
        const dateKW = (document.getElementById("actDate") || {}).value || currentDate;
        if(parsedW.rows.length){
          parsedW.rows.forEach(r => logSession(dateKW, Object.assign({}, r, {
            notes: `Logged from rings`,
          }), { quiet: true }));
        } else {
          logSession(dateKW, {
            name: workoutEl.value.trim(), lift: workoutEl.value.trim(),
            weight: 0, reps: 0, sets: 1, type: "cardio",
            notes: `Logged from rings · ${day.activity.exercise} min`,
            loggedFromRings: true,
          }, { quiet: true });
        }
      }
      state.activityGoals = {
        move: parseInt(document.getElementById("goalMove").value,10) || 800,
        exercise: parseInt(document.getElementById("goalEx").value,10) || 60,
        stand: parseInt(document.getElementById("goalSt").value,10) || 16,
      };
      save(); closeModal(); renderAll();
      toast("Activity logged", "cyan");
    });
  });
}

// =================================================================
// MFP-STYLE MACRO CALCULATOR (Mifflin-St Jeor + Katch-McArdle)
// =================================================================
function openMacroCalcModal(){
  const lastWeight = (state.weights[state.weights.length-1] || {}).val || "";
  const lastBF = (state.measurements.slice().reverse().find(m => m.type==="bodyfat") || {}).val || "";
  const profAge = profileAgeYears() || "";
  const sex = profileSex();
  openModal("Calculate macros for me", `
    <p style="font-size:12px;color:#666;line-height:1.5;margin:0 0 12px">Same math MyFitnessPal and most coaches use — Mifflin-St Jeor (or Katch-McArdle if you've logged body fat). Pulls latest weight + body fat from your log if available.</p>
    <div class="form-grid">
      <label><span>Sex</span>
        <select id="mcSex"><option value="f" ${sex==="f"?"selected":""}>Female</option><option value="m" ${sex==="m"?"selected":""}>Male</option></select>
      </label>
      <label><span>Age</span><input id="mcAge" type="number" min="14" max="90" inputmode="numeric" value="${profAge}" placeholder="35"></label>
      ${heightFieldHtml("mcHt", profileHeightIn())}
      <label><span>Weight (${unit()})</span><input id="mcWt" type="number" min="60" max="600" step="0.1" value="${lastWeight}" placeholder=""></label>
      <label><span>Body fat % (optional)</span><input id="mcBF" type="number" min="3" max="60" step="0.1" value="${lastBF}" placeholder="auto from log"></label>
      <label><span>Activity</span>
        <select id="mcAct">
          <option value="1.2">Sedentary (desk)</option>
          <option value="1.375">Light (1-3 d/wk)</option>
          <option value="1.55" selected>Moderate (3-5 d/wk)</option>
          <option value="1.725">Heavy (6-7 d/wk)</option>
          <option value="1.9">Athlete (2x/day)</option>
        </select>
      </label>
      <label><span>Goal</span>
        <select id="mcGoal">
          <option value="cut">Lose fat (-500 cal)</option>
          <option value="cutmild">Lose slow (-250 cal)</option>
          <option value="maintain" selected>Maintain</option>
          <option value="recomp">Recomp — lean out + build (-150 cal)</option>
          <option value="leanbulk">Build muscle (+250 cal)</option>
          <option value="bulk">Bulk (+500 cal)</option>
        </select>
      </label>
      <label><span>Macro split</span>
        <select id="mcSplit">
          <option value="balanced" selected>Balanced 30/40/30</option>
          <option value="recomp">Lean / recomp 40/40/20 — high protein, low fat</option>
          <option value="highprotein">High protein 40/35/25</option>
          <option value="lowcarb">Low carb 30/20/50</option>
          <option value="endurance">Endurance 20/55/25</option>
        </select>
      </label>
      <label class="mc-cycle"><span>Carb cycling</span>
        <select id="mcCycle">
          <option value="off" selected>Off — same macros every day</option>
          <option value="on">On — high carb on training days, low on rest days</option>
        </select>
      </label>
    </div>
    <div id="mcResult" class="mc-result hidden"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="mcCalc">Calculate</button>
      <button class="btn btn-lime hidden" id="mcApply">Apply to goals</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    let computed = null;
    document.getElementById("mcCalc").addEventListener("click", () => {
      const sex = document.getElementById("mcSex").value;
      const age = parseFloat(document.getElementById("mcAge").value);
      let ht = readHeightField("mcHt");
      let wt = parseFloat(document.getElementById("mcWt").value);
      const bf = parseFloat(document.getElementById("mcBF").value);
      const act = parseFloat(document.getElementById("mcAct").value);
      const goal = document.getElementById("mcGoal").value;
      const split = document.getElementById("mcSplit").value;
      if(isNaN(age) || ht == null || isNaN(ht) || isNaN(wt)) { toast("Fill in age, height, weight", "pink"); return; }

      // Convert to metric for the formulas
      let kg = wt, cm = ht;
      if(state.profile.units !== "metric"){ kg = wt * 0.4536; cm = ht * 2.54; }

      let bmr;
      let formula;
      if(!isNaN(bf) && bf > 3 && bf < 60){
        // Katch-McArdle: BMR = 370 + 21.6 * lean kg
        const lean = kg * (1 - bf/100);
        bmr = 370 + 21.6 * lean;
        formula = "Katch-McArdle";
      } else {
        // Mifflin-St Jeor
        bmr = 10*kg + 6.25*cm - 5*age + (sex === "m" ? 5 : -161);
        formula = "Mifflin-St Jeor";
      }
      rememberBodyFacts({ heightIn: state.profile.units === "metric" ? ht/2.54 : ht, ageYears: age, sex });
      const tdee = bmr * act;
      const adj = { cut:-500, cutmild:-250, maintain:0, recomp:-150, leanbulk:250, bulk:500 }[goal];
      const cal = Math.round(tdee + adj);

      const splits = {
        balanced:    [.30,.40,.30],
        recomp:      [.40,.40,.20],   // high protein, mod-high carbs, low fat
        highprotein: [.40,.35,.25],
        lowcarb:     [.30,.20,.50],
        endurance:   [.20,.55,.25],
      };
      const [pP, cP, fP] = splits[split];
      const protein = Math.round(cal * pP / 4);
      const carbs   = Math.round(cal * cP / 4);
      const fat     = Math.round(cal * fP / 9);
      // Protein floor for muscle building / cut: at least 0.8g/lb body weight
      const proteinFloor = Math.round(wt * 0.8);
      const finalProtein = Math.max(protein, proteinFloor);

      const cycleOn = document.getElementById("mcCycle").value === "on";
      const cycle = cycleOn ? buildCarbCycle(carbs, fat, state.profile.units === "metric" ? wt * 2.205 : wt) : null;
      computed = { cal, protein: finalProtein, carbs, fat, cycle };

      const lbsPerWeek = Math.abs(adj) * 7 / 3500;
      const dir = adj < 0 ? "lose" : adj > 0 ? "gain" : "maintain";
      const result = document.getElementById("mcResult");
      result.classList.remove("hidden");
      result.innerHTML = `
        <div class="mc-grid">
          <div><div class="mc-lbl">BMR</div><div class="mc-val">${Math.round(bmr)}</div><div class="mc-sub">${formula}</div></div>
          <div><div class="mc-lbl">TDEE</div><div class="mc-val">${Math.round(tdee)}</div><div class="mc-sub">maintenance</div></div>
          <div class="mc-hi"><div class="mc-lbl">Daily target</div><div class="mc-val">${cal}</div><div class="mc-sub">~${lbsPerWeek.toFixed(1)} ${unit()}/wk to ${dir}</div></div>
        </div>
        <div class="mc-macros">
          <div><div class="mc-lbl mc-p">Protein</div><div class="mc-mval">${finalProtein}<i>g</i></div></div>
          <div><div class="mc-lbl mc-c">Carbs</div><div class="mc-mval">${carbs}<i>g</i></div></div>
          <div><div class="mc-lbl mc-f">Fat</div><div class="mc-mval">${fat}<i>g</i></div></div>
        </div>
        ${cycle ? `<div class="mc-cyc">
          <div class="mc-cyc-h">Carb cycling — same calories, different shape</div>
          <div class="mc-cyc-row"><span>Training day</span><b>${cycle.trainC}g carbs</b><b>${cycle.trainF}g fat</b></div>
          <div class="mc-cyc-row"><span>Rest day</span><b>${cycle.restC}g carbs</b><b>${cycle.restF}g fat</b></div>
          <div class="mc-cyc-note">Protein stays at ${finalProtein}g every day. The app picks the right target automatically from whether you trained (or have a workout planned).</div>
        </div>` : ""}
      `;
      document.getElementById("mcApply").classList.remove("hidden");
    });
    document.getElementById("mcApply").addEventListener("click", () => {
      if(!computed) return;
      state.goals.cal = computed.cal;
      state.goals.protein = computed.protein;
      state.goals.carbs = computed.carbs;
      state.goals.fat = computed.fat;
      if(computed.cycle) state.goals.cycle = computed.cycle;
      else delete state.goals.cycle;
      save(); closeModal(); renderAll();
      toast(computed.cycle ? "Goals + carb cycling saved" : "Goals updated", "cyan");
    });
  });
}

// Hook into existing render and global init

onReady(() => {
  const a = document.getElementById("logActivityBtn");
  if(a) a.addEventListener("click", openActivityLogModal);
  const m = document.getElementById("macroCalcBtn");
  if(m) m.addEventListener("click", openMacroCalcModal);
});

// Also import Active Energy + Apple Exercise Time from Health CSV if present
// Health Auto Export CSVs can carry Apple Watch activity columns; pull
// Move / Exercise / Stand into each day's activity record.
function importActivityColumns(text, result){
  const lines = text.split(/\r?\n/).filter(l=>l.trim());
  if(lines.length < 2) return;
  const headers = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g,"").toLowerCase());
  const findCol = (...n) => { for(let i=0;i<headers.length;i++) if(n.some(x => headers[i].includes(x))) return i; return -1; };
  const dateIdx = findCol("date","start","time");
  const moveIdx = findCol("active energy","activeenergy","active_energy");
  const exIdx   = findCol("apple exercise time","exercise time","exercisetime");
  const standIdx= findCol("apple stand hours","stand hours","standhours");
  if(dateIdx === -1) return;
  let added = 0;
  for(let i=1; i<lines.length; i++){
    const cells = parseCsvLine(lines[i]);
    const date = parseDate((cells[dateIdx]||"").trim());
    if(!date) continue;
    const day = dayObj(date);
    if(!day.activity) day.activity = { move:0, exercise:0, stand:0 };
    if(moveIdx>-1){ const v = parseFloat(cells[moveIdx]); if(!isNaN(v) && v>0){ day.activity.move = v; added++; } }
    if(exIdx>-1){   const v = parseFloat(cells[exIdx]);   if(!isNaN(v) && v>0){ day.activity.exercise = v; added++; } }
    if(standIdx>-1){const v = parseFloat(cells[standIdx]);if(!isNaN(v) && v>0){ day.activity.stand = v; added++; } }
  }
  if(added) result.activity = added;
}


// =================================================================
// MEAL TEMPLATES ("My Usuals") + RED FLAG UI
// =================================================================
function getTemplates(){
  if(!state.mealTemplates) state.mealTemplates = [];
  return state.mealTemplates;
}

// Macro-based food classifier — three tiers based on actual nutrition content
// Returns { tier: "clean" | "watch" | "indulgent", reason: "..." }
function classifyFoodMacros(item){
  if(item.clean) return { tier:"clean", reason:"manual override" };
  if(item.cheat) return { tier:"indulgent", reason:"manual override" };

  const cal = +item.cal || 0;
  const p   = +item.p   || 0;
  const c   = +item.c   || 0;
  const f   = +item.f   || 0;
  if(cal < 50) return { tier:"clean", reason:"low calorie" };

  const proteinCal = p * 4;
  const carbCal    = c * 4;
  const fatCal     = f * 9;
  const macroCal   = proteinCal + carbCal + fatCal;
  if(macroCal === 0) return { tier:"clean", reason:"unknown macros" };

  const carbPct    = carbCal / macroCal;
  const fatPct     = fatCal  / macroCal;
  const protein100 = (p / cal) * 100;       // grams of protein per 100 kcal
  const carbDens   = (c / cal) * 100;       // grams of carbs per 100 kcal

  // INDULGENT — clear flags
  if(cal >= 100 && p < 2 && f < 2 && c > 10)
    return { tier:"indulgent", reason:`liquid sugar / alcohol — ${c}g carbs, no protein/fat` };
  if(cal >= 200 && carbPct > 0.65 && protein100 < 4)
    return { tier:"indulgent", reason:`refined carbs — ${Math.round(carbPct*100)}% cal from carbs, only ${p.toFixed(1)}g protein` };
  if(cal >= 200 && fatPct > 0.55 && protein100 < 5)
    return { tier:"indulgent", reason:`high-fat — ${Math.round(fatPct*100)}% cal from fat, only ${p.toFixed(1)}g protein` };
  if(cal >= 350 && protein100 < 4)
    return { tier:"indulgent", reason:`empty calories — ${cal} kcal, only ${p.toFixed(1)}g protein` };
  if(c >= 35 && carbDens > 18 && protein100 < 5)
    return { tier:"indulgent", reason:`high carb density — ${c}g carbs in ${cal} kcal` };

  // WATCH — borderline
  if(cal >= 150 && carbPct > 0.55 && protein100 < 6)
    return { tier:"watch", reason:`carb-heavy — ${Math.round(carbPct*100)}% cal from carbs` };
  if(cal >= 150 && fatPct > 0.45 && protein100 < 6)
    return { tier:"watch", reason:`fat-heavy — ${Math.round(fatPct*100)}% cal from fat` };
  if(cal >= 250 && protein100 < 5)
    return { tier:"watch", reason:`low protein density — ${p.toFixed(1)}g protein in ${cal} kcal` };

  return { tier:"clean", reason:"balanced" };
}


function renderUsuals(){
  const grid = document.getElementById("usualsGrid");
  if(!grid) return;
  const tpls = getTemplates();
  if(!tpls.length){
    grid.innerHTML = `<div class="usuals-empty">No saved meals yet. In the Diary, tap <b>SELECT</b>, pick items, then <b>SAVE AS MEAL</b>.</div>`;
    return;
  }
  grid.innerHTML = tpls.map(t => {
    const totals = (t.items||[]).reduce((a,it)=>({cal:a.cal+it.cal,p:a.p+it.p,c:a.c+it.c,f:a.f+it.f}), {cal:0,p:0,c:0,f:0});
    return `<div class="usual-card" data-id="${t.id}">
      <div class="usual-head">
        <div class="usual-name">${escape(t.name)}</div>
        <button class="usual-del" data-del="${t.id}" title="Delete">×</button>
      </div>
      <div class="usual-meta">${t.items.length} item${t.items.length===1?"":"s"} · ${Math.round(totals.cal)} kcal · P${Math.round(totals.p)} C${Math.round(totals.c)} F${Math.round(totals.f)}</div>
      <div class="usual-items">${t.items.slice(0,4).map(i => escape(i.name)).join(" · ")}${t.items.length>4?" · ...":""}</div>
      <div class="usual-actions">
        ${["breakfast","lunch","dinner","snacks"].map(m =>
          `<button class="usual-add" data-add="${t.id}" data-meal="${m}">+ ${m}</button>`
        ).join("")}
      </div>
    </div>`;
  }).join("");

  grid.querySelectorAll("[data-add]").forEach(b => b.addEventListener("click", () => {
    const tpl = getTemplates().find(x => x.id === b.dataset.add);
    if(!tpl) return;
    const day = dayObj(currentDate);
    tpl.items.forEach(it => {
      day.meals[b.dataset.meal].push({ id:uid(), ...it });
    });
    save(); renderAll();
    toast(`Logged ${tpl.name} → ${b.dataset.meal}`, "cyan");
  }));
  grid.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => {
    // routine delete: undo it by re-saving the meal; no browser dialog
    state.mealTemplates = getTemplates().filter(x => x.id !== b.dataset.del);
    save(); renderUsuals();
  }));
}

// A real modal instead of window.prompt(). Native prompts look like a
// browser alert, block the page, are unstyleable, and on iOS one of them
// (the period-start date) rendered as a system dialog mid-flow. Five of them
// were still in here.
function openNameModal(opts, onSave){
  const o = opts || {};
  openModal(o.title || "Name it", `
    ${o.intro ? `<p class="hn-intro">${escape(o.intro)}</p>` : ""}
    <label><span>${escape(o.label || "Name")}</span>
      <input id="nmValue" type="${o.type || "text"}" maxlength="${o.maxlength || 60}"
        value="${escape(o.value || "")}" placeholder="${escape(o.placeholder || "")}"></label>
    ${o.hint ? `<p class="gd-note">${escape(o.hint)}</p>` : ""}
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="nmSave">${escape(o.cta || "SAVE")}</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const inp = document.getElementById("nmValue");
    const commit = () => {
      const v = (inp.value || "").trim();
      if(!v){ toast(o.emptyMsg || "Give it a name", "pink"); return; }
      closeModal();
      onSave(v);
    };
    document.getElementById("nmSave").addEventListener("click", commit);
    inp.addEventListener("keydown", (e) => { if(e.key === "Enter"){ e.preventDefault(); commit(); } });
    setTimeout(() => { inp.focus(); inp.select && inp.select(); }, 100);
  });
}

// ONE saved-meal path. There were three: saveMealAsTemplate (orphaned, wrote
// a template with NO totals — which renderTemplatesPane reads unguarded, so
// it would have thrown), saveCurrentMealAsTemplate, and saveSelectedAsMeal.
// Same concept, two storage shapes, one dead function.
function saveMealTemplate(items, name){
  const clean = (items || []).filter(Boolean).map(x => ({
    name:x.name, serving:x.serving, cal:+x.cal||0, p:+x.p||0, c:+x.c||0, f:+x.f||0,
    fiber:x.fiber, sugar:x.sugar, micros:x.micros, cheat:x.cheat,
  }));
  if(!clean.length) return null;
  const totals = clean.reduce((a,b) => ({
    cal:a.cal+b.cal, p:a.p+b.p, c:a.c+b.c, f:a.f+b.f
  }), { cal:0, p:0, c:0, f:0 });
  ["cal","p","c","f"].forEach(k => totals[k] = Math.round(totals[k] * 10) / 10);
  if(!state.mealTemplates) state.mealTemplates = [];
  const entry = { id: uid(), name: String(name).trim().slice(0,40), items: clean, totals, createdAt: todayKey() };
  state.mealTemplates.unshift(entry);
  save();
  return entry;
}


// =================================================================
// RED FLAG UI: paint over-goal bars red, mark cheat foods, banner
// =================================================================
function applyRedFlags(){
  // Macro bars: add .over class when val > goal
  const t = totalsFor(currentDate);
  const g = state.goals;
  const flagBar = (barId, val, goal) => {
    const el = document.getElementById(barId);
    if(!el) return;
    el.classList.toggle("over", val > goal);
    el.classList.toggle("warn", val > goal*0.9 && val <= goal);
  };
  flagBar("pBar", t.p, g.protein);
  flagBar("cBar", t.c, g.carbs);
  flagBar("fBar", t.f, g.fat);

  // Calorie ring caption (already handled by chart color), plus banner
  const banner = document.getElementById("overBanner");
  const overCal = t.cal - g.cal;
  if(banner){
    if(overCal > 0){
      banner.classList.remove("hidden");
      banner.textContent = `🔴 Over by ${overCal} kcal — ${Math.round((overCal/g.cal)*100)}% above goal`;
    } else if(t.cal > g.cal * 0.9){
      banner.classList.remove("hidden");
      banner.classList.add("warn");
      banner.textContent = `Within ${g.cal - t.cal} kcal of goal — careful`;
    } else {
      banner.classList.add("hidden");
      banner.classList.remove("warn");
    }
  }

  // Mark diary items by macro-based tier (indulgent / watch / clean)
  const day = dayObj(currentDate);
  MEAL_ORDER.forEach(meal => {
    const rows = document.querySelectorAll(`.dy-meal[data-meal="${meal}"] .dy-item`);
    (day.meals[meal] || []).forEach((item, i) => {
      const row = rows[i];
      if(!row) return;
      row.classList.remove("cheat","watch","clean");
      const { tier, reason } = classifyFood(item);
      row.classList.add(tier);
      row.title = reason;
    });
  });
}

// =================================================================
// HOOKS — extend existing renders without rewriting them
// =================================================================
// Pipeline step (extracted from a wrapper patch; composed at EOF).
function renderNutritionStep_RenderNutritionForFlags(){
  renderUsuals();
  applyRedFlags();
}

// (addSaveAsUsualButtons removed — diary SELECT -> SAVE AS MEAL covers it)


// =================================================================
// APP-LIKE TOPBAR — settings gear + user menu
// =================================================================
onReady(() => {
  const sg = document.getElementById("tbSettingsBtn");
  if(sg) sg.addEventListener("click", () => {
    if(window.BERMO_TRACKER && window.BERMO_TRACKER.go) window.BERMO_TRACKER.go("settings");
  });

  const user = document.getElementById("tbUser");
  if(user){
    user.addEventListener("click", (e) => {
      e.stopPropagation();
      user.classList.toggle("open");
    });
    document.addEventListener("click", () => user.classList.remove("open"));
    user.querySelectorAll(".tbm-item[data-tab]").forEach(b => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        user.classList.remove("open");
        const tab = b.dataset.tab;
        if(window.BERMO_TRACKER && window.BERMO_TRACKER.go) window.BERMO_TRACKER.go(tab);
      });
    });
    const out = document.getElementById("tbmSignOut");
    if(out) out.addEventListener("click", (e) => {
      e.stopPropagation();
      user.classList.remove("open");
      const lo = document.getElementById("logoutBtn");
      if(lo) lo.click();
    });
  }
});

// =================================================================
// FIBER + SUGAR — secondary detailed nutrition tracking
// =================================================================
function totalsDetailFor(key){
  const day = dayObj(key);
  let cal=0,p=0,c=0,f=0,fib=0,sug=0;
  let knownFib = 0, knownSug = 0, count = 0;
  ["breakfast","lunch","dinner","snacks"].forEach(meal => {
    day.meals[meal].forEach(it => {
      cal += it.cal; p += it.p; c += it.c; f += it.f;
      count++;
      if(it.fiber != null){ fib += it.fiber; knownFib++; } else { fib += (it.c || 0) * 0.10; }
      if(it.sugar != null){ sug += it.sugar; knownSug++; } else { sug += (it.c || 0) * 0.30; }
    });
  });
  return {
    cal:Math.round(cal), p:Math.round(p), c:Math.round(c), f:Math.round(f),
    fiber:Math.round(fib*10)/10, sugar:Math.round(sug*10)/10,
    knownFib, knownSug, count
  };
}

// One place that turns a food record into a diary item, so fiber, sugar
// and micronutrients stop being dropped on the way in (they were).
function mealItemFrom(food, mult){
  const m = mult || 1;
  const r1 = (v) => Math.round(v * m * 10) / 10;
  const out = {
    id: uid(),
    name: food.name,
    serving: m === 1 ? (food.serving || "") : `${m} × ${food.serving || "serving"}`,
    cal: Math.round((+food.cal || 0) * m),
    p: r1(+food.p || 0), c: r1(+food.c || 0), f: r1(+food.f || 0),
  };
  if(food.fiber != null) out.fiber = r1(+food.fiber);
  if(food.sugar != null) out.sugar = r1(+food.sugar);
  if(food.micros){
    const mi = {};
    Object.keys(food.micros).forEach(k => { mi[k] = Math.round((+food.micros[k] || 0) * m * 10) / 10; });
    out.micros = mi;
  }
  if(food.upc || food._upc) out.upc = food.upc || food._upc;
  return out;
}

// =================================================================
// MICRONUTRIENTS
// Only ever shows numbers that came from a real source: a scanned or
// searched OpenFoodFacts product, or values typed on a custom food.
// The built-in whole-food list carries macros only, so the card always
// reports its own COVERAGE rather than pretending a total is complete.
// =================================================================
const MICROS = [
  { key:"satfat",  label:"Saturated fat", unit:"g",   goal:20,   cap:true,  off:"saturated-fat", mult:1 },
  { key:"sodium",  label:"Sodium",        unit:"mg",  goal:2300, cap:true,  off:"sodium",        mult:1000 },
  { key:"potassium",label:"Potassium",    unit:"mg",  goal:2600, cap:false, off:"potassium",     mult:1000 },
  { key:"calcium", label:"Calcium",       unit:"mg",  goal:1000, cap:false, off:"calcium",       mult:1000 },
  { key:"iron",    label:"Iron",          unit:"mg",  goal:18,   cap:false, off:"iron",          mult:1000 },
  { key:"magnesium",label:"Magnesium",    unit:"mg",  goal:320,  cap:false, off:"magnesium",     mult:1000 },
  { key:"vitc",    label:"Vitamin C",     unit:"mg",  goal:75,   cap:false, off:"vitamin-c",     mult:1000 },
  { key:"vitd",    label:"Vitamin D",     unit:"mcg", goal:20,   cap:false, off:"vitamin-d",     mult:1000000 },
  { key:"vita",    label:"Vitamin A",     unit:"mcg", goal:700,  cap:false, off:"vitamin-a",     mult:1000000 },
  { key:"chol",    label:"Cholesterol",   unit:"mg",  goal:300,  cap:true,  off:"cholesterol",   mult:1000 },
];

// Pull whatever micronutrients an OpenFoodFacts product actually carries.
function _microsFromOFF(n, preferServing){
  if(!n) return null;
  const out = {};
  MICROS.forEach(m => {
    const v = preferServing
      ? (n[m.off + "_serving"] != null ? n[m.off + "_serving"] : n[m.off + "_100g"])
      : (n[m.off + "_100g"] != null ? n[m.off + "_100g"] : n[m.off + "_serving"]);
    if(v == null || isNaN(v)) return;
    const scaled = v * m.mult;
    if(scaled > 0) out[m.key] = Math.round(scaled * 10) / 10;
  });
  return Object.keys(out).length ? out : null;
}

// Sum a day's micronutrients and report how much of the day they cover.
function microsFor(key){
  const day = dayObj(key);
  const totals = {};
  let items = 0, withData = 0, calWith = 0, calAll = 0;
  ["breakfast","lunch","dinner","snacks"].forEach(m => {
    (day.meals[m] || []).forEach(it => {
      items++; calAll += (+it.cal || 0);
      const mi = it.micros;
      if(!mi || !Object.keys(mi).length) return;
      withData++; calWith += (+it.cal || 0);
      Object.keys(mi).forEach(k => { totals[k] = (totals[k] || 0) + (+mi[k] || 0); });
    });
  });
  return { totals, items, withData, calWith, calAll,
           coverage: calAll ? Math.round(calWith / calAll * 100) : 0 };
}

function renderMicros(){
  const host = document.getElementById("microTable");
  if(!host) return;
  const m = microsFor(currentDate);
  const meta = document.getElementById("microMeta");
  if(meta) meta.textContent = m.items ? `${m.withData}/${m.items} items` : "—";

  if(!m.items){
    host.innerHTML = `<p class="wl-empty">Log food and any micronutrients your items carry show up here.</p>`;
    return;
  }
  const rows = MICROS.filter(x => m.totals[x.key] != null);
  if(!rows.length){
    host.innerHTML = `<p class="wl-empty">None of today's ${m.items} item${m.items===1?"":"s"} carry micronutrient data. Scanned barcodes and searched packaged foods usually do; the built-in whole-food list is macros only. You can also type these onto a custom food.</p>`;
    return;
  }
  host.innerHTML = `<div class="micro-cov">Based on <b>${m.withData} of ${m.items}</b> items — about <b>${m.coverage}%</b> of today's calories. Anything below is a floor, not a total.</div>`
    + rows.map(x => {
      const val = Math.round(m.totals[x.key] * 10) / 10;
      const pct = Math.min(100, (val / x.goal) * 100);
      const over = x.cap && val > x.goal;
      const low  = !x.cap && pct < 50;
      return `<div class="micro-row ${over ? "over" : (low ? "low" : "")}">
        <span class="micro-name">${x.label}</span>
        <span class="micro-bar"><i style="width:${pct}%"></i></span>
        <span class="micro-val">${val}<em>${x.unit}</em></span>
        <span class="micro-goal">${x.cap ? "max " : ""}${x.goal}</span>
      </div>`;
    }).join("")
    + `<p class="corr-foot">Targets are general adult reference values (${MICROS.filter(x=>x.cap).map(x=>x.label.toLowerCase()).join(", ")} are ceilings, the rest are floors) — not medical advice.</p>`;
}

function renderDetail(){
  const card = document.getElementById("detailCard");
  if(!card) return;
  const grid = document.getElementById("detailGrid");
  const note = document.getElementById("detailNote");
  const t = totalsDetailFor(currentDate);
  const fiberGoal = state.goals.fiber || 30;
  const sugarLimit = state.goals.sugar || 25; // soft cap — AHA added-sugar guidance for women
  const proteinDensity = t.cal ? (t.p / t.cal * 100).toFixed(1) : "0.0";
  const carbDensity    = t.cal ? (t.c / t.cal * 100).toFixed(1) : "0.0";

  grid.innerHTML = `
    <div class="detail-pill ${t.fiber < fiberGoal*0.5 ? "over" : ""}">
      <div class="dp-lbl">Fiber</div>
      <div class="dp-val">${t.fiber}<i>g / ${fiberGoal}g</i></div>
      <div class="dp-bar"><span style="width:${Math.min(100, (t.fiber/fiberGoal)*100)}%;background:${TC.acc}"></span></div>
    </div>
    <div class="detail-pill ${t.sugar > sugarLimit ? "over" : ""}">
      <div class="dp-lbl">Sugar</div>
      <div class="dp-val">${t.sugar}<i>g / ${sugarLimit}g cap</i></div>
      <div class="dp-bar"><span style="width:${Math.min(100, (t.sugar/sugarLimit)*100)}%;background:${t.sugar > sugarLimit ? 'var(--pink)' : ('' + TC.acc2 + '')}"></span></div>
    </div>
    <div class="detail-pill">
      <div class="dp-lbl">Protein density</div>
      <div class="dp-val">${proteinDensity}<i>g / 100kcal</i></div>
      <div class="dp-bar"><span style="width:${Math.min(100, (proteinDensity/10)*100)}%;background:var(--cyan)"></span></div>
    </div>
    <div class="detail-pill">
      <div class="dp-lbl">Carb density</div>
      <div class="dp-val">${carbDensity}<i>g / 100kcal</i></div>
      <div class="dp-bar"><span style="width:${Math.min(100, (carbDensity/20)*100)}%;background:#888"></span></div>
    </div>
  `;
  const unknown = t.count - t.knownFib;
  const unknownSug = t.count - t.knownSug;
  if(t.count === 0){
    note.textContent = "No food logged today.";
  } else if(unknown > 0 || unknownSug > 0){
    note.textContent = `Note: ${unknown} of ${t.count} items have estimated fiber, ${unknownSug} have estimated sugar (10% / 30% of carbs as defaults). For exact values, add fiber + sugar when creating custom foods in Settings.`;
  } else {
    note.textContent = "All values from logged data — no estimates.";
  }
}

// Hook into nutrition render

// Extend custom food form to read fiber + sugar inputs
onReady(() => {
  const form = document.getElementById("customFoodForm");
  if(!form) return;
  form.addEventListener("submit", (e) => {
    // The original handler runs first and pushes the custom food.
    // We piggyback to add fiber/sugar to the just-pushed item.
    setTimeout(() => {
      const fiber = parseFloat(document.getElementById("cfFiber") && document.getElementById("cfFiber").value);
      const sugar = parseFloat(document.getElementById("cfSugar") && document.getElementById("cfSugar").value);
      const last = state.customFoods[state.customFoods.length - 1];
      if(last){
        if(!isNaN(fiber)) last.fiber = fiber;
        if(!isNaN(sugar)) last.sugar = sugar;
        save();
      }
    }, 0);
  });
});

// Refine classifier: use sugar when known
// Sugar-aware wrapper over the macro classifier: known-high sugar always
// flags, moderate sugar upgrades an otherwise-clean food to "watch".
function classifyFood(item){
  if(item.sugar != null && item.sugar >= 15)
    return { tier:"indulgent", reason:`high sugar — ${item.sugar}g per serving` };
  const base = classifyFoodMacros(item);
  if(item.sugar != null && item.sugar >= 8 && base.tier === "clean")
    return { tier:"watch", reason:`moderate sugar — ${item.sugar}g per serving` };
  return base;
}


// =================================================================
// TRENDS — Daily check-in (sleep, mood, energy), cycle tracking,
//          pattern detection (rule-based, no AI)
// =================================================================

// ---------- Daily check-in ----------
function openCheckinModal(){
  const day = dayObj(currentDate);
  if(!day.checkin) day.checkin = {};
  const c = day.checkin;
  openModal("Daily check-in · " + fmtDate(currentDate), `
    <p style="font-size:11px;color:#888;letter-spacing:1px;text-transform:uppercase;font-weight:700;margin:0">Track context once a day. Used for trend correlation.</p>
    <div class="form-grid">
      <label><span>Sleep (hrs)</span><input id="ciSleep" type="number" step="0.25" min="0" max="14" value="${c.sleep||""}"></label>
      <label><span>Water (cups today)</span><input id="ciWater" type="number" min="0" max="20" value="${c.water!=null?c.water:""}" placeholder="optional"></label>
    </div>
    <label><span>How do you feel? (1=rough, 5=amazing)</span></label>
    <div class="rating-row" id="ciMoodRow">
      ${[1,2,3,4,5].map(v => `<button type="button" class="rate-btn ${c.mood===v?"on":""}" data-mood="${v}">${["😩","😕","😐","🙂","🤩"][v-1]}</button>`).join("")}
    </div>
    <label><span>Energy</span></label>
    <div class="rating-row" id="ciEnergyRow">
      ${[1,2,3,4,5].map(v => `<button type="button" class="rate-btn ${c.energy===v?"on":""}" data-energy="${v}">${v}</button>`).join("")}
    </div>
    <label><span>Stress</span></label>
    <div class="rating-row" id="ciStressRow">
      ${[1,2,3,4,5].map(v => `<button type="button" class="rate-btn ${c.stress===v?"on":""}" data-stress="${v}">${v}</button>`).join("")}
    </div>
    <label><span>Note (optional)</span><input id="ciNote" type="text" maxlength="120" value="${escape(c.note||"")}" placeholder="Slept badly, busy day, sore..."></label>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="ciSave">Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    let mood = c.mood, energy = c.energy, stress = c.stress;
    root.querySelectorAll("[data-mood]").forEach(b => b.addEventListener("click", () => {
      mood = parseInt(b.dataset.mood,10);
      root.querySelectorAll("[data-mood]").forEach(x => x.classList.toggle("on", x === b));
    }));
    root.querySelectorAll("[data-energy]").forEach(b => b.addEventListener("click", () => {
      energy = parseInt(b.dataset.energy,10);
      root.querySelectorAll("[data-energy]").forEach(x => x.classList.toggle("on", x === b));
    }));
    root.querySelectorAll("[data-stress]").forEach(b => b.addEventListener("click", () => {
      stress = parseInt(b.dataset.stress,10);
      root.querySelectorAll("[data-stress]").forEach(x => x.classList.toggle("on", x === b));
    }));
    document.getElementById("ciSave").addEventListener("click", () => {
      const sleep = parseFloat(document.getElementById("ciSleep").value);
      const water = parseInt(document.getElementById("ciWater").value, 10);
      const note  = document.getElementById("ciNote").value.trim();
      day.checkin = {
        sleep: isNaN(sleep) ? undefined : sleep,
        mood, energy, stress, note: note || undefined,
        ...(isNaN(water) ? {} : {})
      };
      // Don't override water count just from check-in; that lives elsewhere
      save(); closeModal(); renderAll();
      toast("Check-in saved","cyan");
    });
  });
}

// ---------- Cycle tracking ----------
function getCycleData(){
  if(!state.cycle) state.cycle = { periods:[], avgLen:28 };
  return state.cycle;
}
function logPeriodStart(){
  openNameModal({
    title: "Log a period start",
    intro: "Cycle phase then shows up in your Health patterns.",
    label: "Started on",
    type: "date",
    value: currentDate,
    cta: "LOG IT",
    emptyMsg: "Pick a date",
  }, (date) => _commitPeriodStart(date));
}
function _commitPeriodStart(date){
  if(!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)){ toast("Pick a date","pink"); return; }
  const cycle = getCycleData();
  cycle.periods.push({ start: date });
  cycle.periods.sort((a,b) => a.start.localeCompare(b.start));
  // recompute average cycle length
  if(cycle.periods.length >= 2){
    let total = 0, count = 0;
    for(let i=1;i<cycle.periods.length;i++){
      const a = new Date(cycle.periods[i-1].start);
      const b = new Date(cycle.periods[i].start);
      const days = Math.round((b - a) / 86400000);
      if(days >= 18 && days <= 45){ total += days; count++; }
    }
    if(count) cycle.avgLen = Math.round(total / count);
  }
  save(); renderTrends();
  toast("Period logged","cyan");
}
function cyclePhaseFor(dateKey){
  const cycle = getCycleData();
  if(!cycle.periods.length) return null;
  // Find most recent period start <= dateKey
  let last = null;
  for(const p of cycle.periods){ if(p.start <= dateKey) last = p; }
  if(!last) return null;
  const days = Math.round((new Date(dateKey) - new Date(last.start)) / 86400000);
  if(days < 0) return null;
  if(days < 5)  return "menstrual";
  if(days < 13) return "follicular";
  if(days < 16) return "ovulation";
  if(days <= cycle.avgLen) return "luteal";
  // After expected next period — assume still luteal until logged
  return "luteal";
}
function renderCyclePanel(){
  const panel = document.getElementById("cyclePanel");
  if(!panel) return;
  const cycle = getCycleData();
  if(!cycle.periods.length){
    panel.innerHTML = `Cycle tracking is off. Click <b>+ Log period start</b> to enable phase-based pattern detection.`;
    return;
  }
  const phase = cyclePhaseFor(currentDate);
  const last = cycle.periods[cycle.periods.length-1];
  const dayInCycle = Math.round((new Date(currentDate) - new Date(last.start))/86400000) + 1;
  panel.innerHTML = `
    <div class="cycle-row">
      <div><div class="cycle-lbl">Today</div><div class="cycle-val">Cycle day ${dayInCycle}</div><div class="cycle-sub">${phase ? phase.charAt(0).toUpperCase()+phase.slice(1)+" phase" : "—"}</div></div>
      <div><div class="cycle-lbl">Avg cycle</div><div class="cycle-val">${cycle.avgLen} days</div><div class="cycle-sub">from ${cycle.periods.length} period${cycle.periods.length===1?"":"s"} logged</div></div>
      <div><div class="cycle-lbl">Last period</div><div class="cycle-val">${fmtDate(last.start)}</div><div class="cycle-sub">${Math.round((new Date(currentDate)-new Date(last.start))/86400000)} days ago</div></div>
    </div>
    <div class="cycle-bar">
      ${[
        ["menstrual",("" + TC.acc + ""),"1-5"],
        ["follicular",("" + TC.acc2 + ""),"5-13"],
        ["ovulation",("" + TC.acc + ""),"13-16"],
        ["luteal",("" + TC.acc3 + ""),"16-"+cycle.avgLen],
      ].map(([p,c,r]) => `<div class="cph ${p===phase?"on":""}" style="--cc:${c}"><b class="cph-dot"></b><span>${p}</span><i>${r}</i></div>`).join("")}
    </div>
  `;
}

// ---------- Insight engine ----------
function avg(arr){ return arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : 0; }
function pctDiff(a,b){ if(!b) return 0; return Math.round((a-b)/b*100); }

function computeInsights(){
  const insights = [];
  const dayKeys = Object.keys(state.days).sort();
  if(dayKeys.length < 7) return insights;

  // 1) Day-of-week calorie pattern
  const calByDow = [[],[],[],[],[],[],[]];
  dayKeys.forEach(k => {
    const dow = new Date(k+"T00:00:00").getDay();
    const t = totalsFor(k);
    if(t.cal > 0) calByDow[dow].push(t.cal);
  });
  const dowAvg = calByDow.map(arr => avg(arr));
  const overall = avg(dowAvg.filter(v => v>0));
  if(overall > 0){
    dowAvg.forEach((v, i) => {
      if(v > 0 && Math.abs(pctDiff(v, overall)) >= 18){
        const day = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][i];
        const dir = v > overall ? "more" : "fewer";
        insights.push({
          icon: v > overall ? "🍕" : "🥗",
          tier: v > overall ? "watch" : "good",
          headline: `You eat ${Math.abs(pctDiff(v, overall))}% ${dir} on ${day}s`,
          body: `Average on ${day}s is ${Math.round(v)} kcal vs ${Math.round(overall)} kcal across the week. ${v > overall ? "Worth thinking about — that's where the slip happens." : "You're tighter on this day."}`
        });
      }
    });
  }

  // 2) Sleep vs PR / workout days
  const allSleep = dayKeys.map(k => (state.days[k].checkin && state.days[k].checkin.sleep)).filter(s => s != null);
  if(allSleep.length >= 5){
    const prDates = new Set();
    Object.values(state.prs).forEach(p => p.date && prDates.add(p.date));
    if(prDates.size >= 2){
      const sleepOnPR = [...prDates].map(d => state.days[d] && state.days[d].checkin && state.days[d].checkin.sleep).filter(s => s != null);
      const sleepOther = dayKeys.filter(k => !prDates.has(k)).map(k => state.days[k].checkin && state.days[k].checkin.sleep).filter(s => s != null);
      if(sleepOnPR.length && sleepOther.length){
        const a = avg(sleepOnPR), b = avg(sleepOther);
        if(Math.abs(a-b) >= 0.5){
          insights.push({
            icon: "sleep",
            tier: a > b ? "good" : "watch",
            headline: `PR days follow ${(a-b).toFixed(1)}h ${a>b?"more":"less"} sleep`,
            body: `Average sleep on days you set a PR: ${a.toFixed(1)}h. Average other days: ${b.toFixed(1)}h. ${a > b ? "Sleep is helping you lift heavier — protect it." : "Interesting — your PRs aren't tied to sleep, or you've been pushing through tired."}`
          });
        }
      }
    }
  }

  // 3) Workout quality vs water
  const workoutDays = dayKeys.filter(k => (state.days[k].sessions||[]).length > 0);
  const restDays    = dayKeys.filter(k => !(state.days[k].sessions||[]).length);
  if(workoutDays.length >= 3 && restDays.length >= 3){
    const wWater = avg(workoutDays.map(k => state.days[k].water || 0));
    const rWater = avg(restDays.map(k => state.days[k].water || 0));
    if(Math.abs(wWater - rWater) >= 4){
      insights.push({
        icon: "water",
        tier: "info",
        headline: `Workout days = ${Math.round(wWater)} oz water vs ${Math.round(rWater)} on rest days`,
        body: `${wWater > rWater ? "You hydrate more on training days." : "You actually drink less on training days — easy fix to log a couple more cups around your session."}`
      });
    }
  }

  // 4) Cycle phase calorie shift
  const cycle = getCycleData();
  if(cycle.periods.length >= 2){
    const phaseCal = { menstrual:[], follicular:[], ovulation:[], luteal:[] };
    dayKeys.forEach(k => {
      const ph = cyclePhaseFor(k);
      if(!ph) return;
      const t = totalsFor(k);
      if(t.cal > 0) phaseCal[ph].push(t.cal);
    });
    const baseline = avg([].concat(phaseCal.follicular, phaseCal.ovulation));
    if(baseline > 0 && phaseCal.luteal.length >= 3){
      const lutealAvg = avg(phaseCal.luteal);
      const diff = pctDiff(lutealAvg, baseline);
      if(Math.abs(diff) >= 12){
        insights.push({
          icon: "cycle",
          tier: "info",
          headline: `${diff > 0 ? "+" : ""}${diff}% calories during your luteal phase`,
          body: `Average ${Math.round(lutealAvg)} kcal in luteal vs ${Math.round(baseline)} kcal early-cycle. Real and normal — your TDEE is genuinely higher then. ${diff > 0 ? "Don't fight the cravings, just keep protein high." : "If under-eating, it can backfire."}`
        });
      }
    }
  }

  // 5) Logging consistency
  const logged = dayKeys.filter(k => totalsFor(k).cal > 0).length;
  const pct = Math.round(logged/dayKeys.length*100);
  if(dayKeys.length >= 14){
    insights.push({
      icon: pct > 70 ? "streak" : "alert",
      tier: pct > 70 ? "good" : "watch",
      headline: `You've logged meals on ${pct}% of days (${logged}/${dayKeys.length})`,
      body: pct > 70
        ? "Strong consistency — that's the variable that actually predicts results."
        : "Logging gaps are where most people slip. Try a one-tap usual on rough days."
    });
  }

  // 6) Protein hit rate
  const proteinHit = dayKeys.filter(k => totalsFor(k).p >= state.goals.protein * 0.9).length;
  const proteinPct = Math.round(proteinHit/Math.max(1,logged)*100);
  if(logged >= 7 && proteinPct < 50){
    insights.push({
      icon: "protein",
      tier: "watch",
      headline: `Hit your protein goal on only ${proteinPct}% of logged days`,
      body: `Goal is ${state.goals.protein}g. Adding a protein shake or extra serving once a day is the cheapest fix.`
    });
  }

  return insights;
}

// Named stroke icons for insight cards — the UI carries no emoji.
const INS_ICONS = {
  sleep:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.2 8.2 0 0 1 9.5 4 8.3 8.3 0 1 0 20 14.5Z"/></svg>',
  water:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3s6 6.4 6 10.4A6 6 0 0 1 6 13.4C6 9.4 12 3 12 3Z"/></svg>',
  cycle:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" stroke="none" opacity=".35"/></svg>',
  protein:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4.5h11l1.5 5.5-7 9.5-7-9.5 1.5-5.5Z"/><path d="M5 10h14"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/></svg>',
  streak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3s4.5 4 4.5 8a4.5 4.5 0 0 1-9 0c0-1.6.8-3 1.6-4 .2 1.4 1 2.3 1.9 2.3 1.1 0 1.6-1 1-6.3Z"/><path d="M5.5 15.5a6.5 6.5 0 0 0 13 0"/></svg>',
  alert:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5 21 19H3l9-14.5Z"/><path d="M12 10v4"/><path d="M12 17h.01"/></svg>',
  sick:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5s1.3-1.2 3.5-1.2 3.5 1.2 3.5 1.2"/><path d="M9 9.5h.01"/><path d="M15 9.5h.01"/></svg>',
};
function insIcon(name){ return INS_ICONS[name] || INS_ICONS.target; }

function renderInsights(){
  const list = document.getElementById("insightsList");
  if(!list) return;
  const insights = computeInsights();
  document.getElementById("trCount").textContent = insights.length + " insight" + (insights.length===1?"":"s");
  if(!insights.length){
    list.innerHTML = `<div class="ins-empty">Not enough data yet — log a few weeks of meals + workouts and patterns will surface here automatically.</div>`;
    return;
  }
  list.innerHTML = insights.map(i => `
    <div class="ins-card ins-${i.tier}">
      <div class="ins-icon">${insIcon(i.icon)}</div>
      <div class="ins-body">
        <div class="ins-headline">${escape(i.headline)}</div>
        <div class="ins-text">${escape(i.body)}</div>
      </div>
    </div>
  `).join("");
}

function renderDowChart(){
  const c = document.getElementById("dowCalChart");
  if(!c || typeof Chart === "undefined") return;
  const dayKeys = Object.keys(state.days);
  const calByDow = [[],[],[],[],[],[],[]];
  dayKeys.forEach(k => {
    const dow = new Date(k+"T00:00:00").getDay();
    const t = totalsFor(k);
    if(t.cal > 0) calByDow[dow].push(t.cal);
  });
  const labels = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const data = calByDow.map(arr => arr.length ? Math.round(avg(arr)) : 0);
  const overall = Math.round(avg(data.filter(v=>v>0)));
  document.getElementById("dowCalMeta").textContent = "avg " + overall + " kcal";
  if(window._dowChart) window._dowChart.destroy();
  window._dowChart = new Chart(c.getContext("2d"), {
    type:"bar",
    data:{ labels, datasets:[{ data, backgroundColor:("" + TC.acc + ""), borderRadius:6, maxBarThickness:32 }] },
    options:{
      plugins:{legend:{display:false}, tooltip:{callbacks:{label:c=>c.parsed.y+" kcal"}}},
      scales:{ y:{beginAtZero:true, grid:{color:"rgba(255,255,255,.06)"}, ticks:{color:("" + TC.txt2 + ""),font:{size:10}}}, x:{grid:{display:false}, ticks:{color:("" + TC.txt2 + ""),font:{size:10}}} }
    }
  });
}

function renderSleepChart(){
  const c = document.getElementById("sleepChart");
  if(!c || typeof Chart === "undefined") return;
  const dayKeys = Object.keys(state.days).sort().slice(-30);
  const labels = dayKeys.map(k => fmtDate(k));
  const data = dayKeys.map(k => (state.days[k].checkin && state.days[k].checkin.sleep) || null);
  const known = data.filter(x => x != null);
  document.getElementById("sleepMeta").textContent = known.length ? `avg ${avg(known).toFixed(1)} h · ${known.length}/${dayKeys.length} logged` : "no sleep data yet";
  if(window._sleepChart) window._sleepChart.destroy();
  window._sleepChart = new Chart(c.getContext("2d"), {
    type:"line",
    data:{ labels, datasets:[
      { data, borderColor:("" + TC.acc + ""), backgroundColor:("rgba(" + TC.accRgb + ",0.12)"), fill:true, tension:.3, pointRadius:2, borderWidth:2, spanGaps:true },
      { type:"line", data:labels.map(()=>7), borderColor:("" + TC.acc3 + ""), borderWidth:1, borderDash:[4,4], pointRadius:0 }
    ] },
    options:{ plugins:{legend:{display:false}}, scales:{ y:{min:0, max:12, grid:{color:"rgba(255,255,255,.06)"}, ticks:{color:("" + TC.txt2 + ""),font:{size:10}}}, x:{grid:{display:false}, ticks:{display:false}} } }
  });
}

function renderCtxGrid(){
  const grid = document.getElementById("ctxGrid");
  if(!grid) return;
  const dayKeys = Object.keys(state.days);
  const workoutDays = dayKeys.filter(k => (state.days[k].sessions||[]).length > 0);
  if(workoutDays.length === 0){ grid.innerHTML = `<div class="ins-empty">No workouts logged yet.</div>`; return; }
  const sleep = workoutDays.map(k => state.days[k].checkin && state.days[k].checkin.sleep).filter(s=>s!=null);
  const water = workoutDays.map(k => state.days[k].water || 0);
  const protein = workoutDays.map(k => totalsFor(k).p);
  const energy = workoutDays.map(k => state.days[k].checkin && state.days[k].checkin.energy).filter(s=>s!=null);
  const cells = [
    ["Sleep on training days", sleep.length ? avg(sleep).toFixed(1)+" h" : "—", "Goal: 7+ h"],
    ["Water on training days", Math.round(avg(water))+" oz", "Goal: 64+ oz"],
    ["Protein on training days", Math.round(avg(protein))+" g", "Goal: " + state.goals.protein + "+ g"],
    ["Reported energy", energy.length ? (avg(energy).toFixed(1)+" / 5") : "—", "Log via daily check-in"],
  ];
  grid.innerHTML = cells.map(([h,v,sub]) => `<div class="ctx-cell"><div class="ctx-h">${h}</div><div class="ctx-v">${v}</div><div class="ctx-sub">${sub}</div></div>`).join("");
}

function renderTrendsBase(){
  // hero hides once enough data
  const dayKeys = Object.keys(state.days);
  const hero = document.getElementById("trendHero");
  if(hero) hero.style.display = dayKeys.length >= 10 ? "none" : "flex";
  renderInsights();
  renderDowChart();
  renderSleepChart();
  renderCyclePanel();
  renderCtxGrid();
}

// Hook tab routing — call renderTrends when "trends" view becomes active
// Pipeline step (extracted from a wrapper patch; composed at EOF).
function goStep_GoForTrends(tab){
  if(tab === "trends") renderTrends();
}

// Wire buttons
onReady(() => {
  const c = document.getElementById("trCheckinBtn");
  if(c) c.addEventListener("click", openCheckinModal);
  const r = document.getElementById("trRefreshBtn");
  if(r) r.addEventListener("click", () => {
    renderTrends();
    // it used to re-render silently, so it read as a dead button
    toast("Recomputed from your latest data", "cyan");
  });
  const p = document.getElementById("trCyclePeriod");
  if(p) p.addEventListener("click", logPeriodStart);
});

// Expand Apple Health CSV to also import Sleep Analysis hours
// Sleep Analysis columns -> each day's check-in (minutes auto-converted).
function importSleepColumns(text, result){
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if(lines.length < 2) return;
  const headers = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g,"").toLowerCase());
  const findCol = (...n) => { for(let i=0;i<headers.length;i++) if(n.some(x => headers[i].includes(x))) return i; return -1; };
  const dateIdx = findCol("date","start","time");
  const sleepIdx = findCol("sleep analysis","sleep hours","asleep","sleep time");
  if(dateIdx === -1 || sleepIdx === -1) return;
  let added = 0;
  for(let i=1; i<lines.length; i++){
    const cells = parseCsvLine(lines[i]);
    const date = parseDate((cells[dateIdx]||"").trim());
    if(!date) continue;
    let hrs = parseFloat(cells[sleepIdx]);
    if(isNaN(hrs) || hrs <= 0) continue;
    if(hrs > 15) hrs = hrs / 60;   // value in minutes -> hours
    const day = dayObj(date);
    if(!day.checkin) day.checkin = {};
    day.checkin.sleep = Math.round(hrs * 4) / 4;   // round to 0.25h
    added++;
  }
  if(added) result.sleep = added;
}

// Composed CSV import: core rows, then supplemental Apple Watch columns.
function importHealthCSV(text){
  const result = importHealthCSVCore(text);
  importActivityColumns(text, result);
  importSleepColumns(text, result);
  return result;
}


// =================================================================
// SYMPTOM TRACKER + smart banners + symptom-aware insights
// =================================================================
const COMMON_SYMPTOMS = [
  // Gastro / gut
  "Stomach ache", "Bloating", "Heartburn", "Nausea", "Diarrhea", "Constipation",
  "Gas", "IBS flare", "Acid reflux", "Cramps (gut)",
  // Head / neuro
  "Headache", "Migraine", "Brain fog", "Dizziness", "Tension headache", "Sinus pressure",
  // Mood / mental
  "Anxiety", "Depression", "Emotional / weepy", "Mood swings", "Irritability",
  "Overwhelm", "Panic", "Apathy",
  // Energy / sleep
  "Low energy", "Fatigue", "Burnout", "Insomnia", "Restless sleep",
  "Nightmares", "Wake-ups", "Hunger spike", "Cravings", "Sugar crash",
  // Respiratory / ENT
  "Sore throat", "Laryngitis", "Cough", "Runny nose", "Stuffy nose",
  "Sinus infection", "Ear ache", "Strep", "Cold", "Pneumonia",
  "Bronchitis", "Sick (cold/flu)", "Shortness of breath", "Wheeze",
  // Skin / derm
  "Acne", "Skin breakout", "Rash", "Hives", "Eczema flare",
  "Cold sore", "Mouth ulcer / canker sore", "Dry skin", "Itchy skin",
  // Vascular / circulation
  "Raynaud's flare", "Cold hands/feet", "Bruising", "Tingling extremities",
  // Joint / muscle
  "Joint pain", "Sore muscles", "Back pain", "Neck pain", "Stiffness",
  "Knee pain", "Shoulder pain", "Lower back pain",
  // Hormonal / cycle
  "Period cramps", "Hot flashes", "Night sweats", "PMS", "Breast tenderness",
  "Acne (hormonal)", "Bloated face", "Water retention",
  // General / immune
  "Fever", "Chills", "Allergies", "Lymph node tender", "Cold sweats",
  // Misc
  "Eye strain", "Jaw / TMJ pain", "Tinnitus", "Acid mouth", "Dehydration headache"
];

function getDaySymptoms(key){
  const d = dayObj(key);
  if(!d.symptoms) d.symptoms = [];
  return d.symptoms;
}

function openSymptomModal(){
  openModal("Log symptom · " + fmtDate(currentDate), `
    <p style="font-size:11px;color:#888;letter-spacing:1px;text-transform:uppercase;font-weight:700;margin:0">Tracking symptoms helps the insight engine spot triggers.</p>
    <label><span>Symptom</span>
      <input id="symName" list="symList" type="text" class="search-input" placeholder="Stomach ache, headache, low energy..." required>
      <datalist id="symList">${COMMON_SYMPTOMS.map(s => `<option value="${escape(s)}">`).join("")}</datalist>
    </label>
    <label><span>How bad? (1=mild, 5=severe)</span></label>
    <div class="rating-row" id="symSevRow">
      ${[1,2,3,4,5].map(v => `<button type="button" class="rate-btn" data-sev="${v}">${v}</button>`).join("")}
    </div>
    <div class="form-grid">
      <label><span>When?</span>
        <select id="symTime">
          <option value="morning">Morning</option>
          <option value="afternoon">Afternoon</option>
          <option value="evening" selected>Evening</option>
          <option value="night">Night</option>
          <option value="all-day">All day</option>
        </select>
      </label>
      <label><span>Suspected trigger?</span>
        <select id="symTrigger">
          <option value="">No idea</option>
          <option value="food">Something I ate</option>
          <option value="dairy">Dairy</option>
          <option value="gluten">Gluten / bread</option>
          <option value="sugar">Sugar / sweets</option>
          <option value="alcohol">Alcohol</option>
          <option value="caffeine">Caffeine</option>
          <option value="dehydration">Dehydration</option>
          <option value="poor sleep">Poor sleep</option>
          <option value="stress">Stress</option>
          <option value="cycle">Cycle / hormones</option>
          <option value="workout">Workout</option>
          <option value="weather">Weather change</option>
        </select>
      </label>
    </div>
    <label><span>Note (optional)</span><input id="symNote" type="text" maxlength="120" placeholder="Worse after dinner, started at 3pm..."></label>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-pink" id="symSave">Log symptom</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    let sev = 3;
    root.querySelectorAll("[data-sev]").forEach((b, i) => {
      if(i === 2) b.classList.add("on");
      b.addEventListener("click", () => {
        sev = parseInt(b.dataset.sev,10);
        root.querySelectorAll("[data-sev]").forEach(x => x.classList.toggle("on", x === b));
      });
    });
    document.getElementById("symSave").addEventListener("click", () => {
      const name = document.getElementById("symName").value.trim();
      if(!name){ toast("What was the symptom?","pink"); return; }
      const time = document.getElementById("symTime").value;
      const trigger = document.getElementById("symTrigger").value;
      const note = document.getElementById("symNote").value.trim();
      getDaySymptoms(currentDate).push({
        id:uid(), name, severity:sev, time, trigger:trigger||null,
        note:note||null, loggedAt:Date.now()
      });
      save(); closeModal(); renderAll();
      toast("Symptom logged","pink");
    });
  });
}

function renderSymptomPanel(){
  const panel = document.getElementById("symptomPanel");
  if(!panel) return;
  // Aggregate symptoms last 30 days
  const dayKeys = Object.keys(state.days).sort().slice(-60);
  const all = [];
  dayKeys.forEach(k => (state.days[k].symptoms || []).forEach(s => all.push({...s, date:k})));
  if(!all.length){
    panel.innerHTML = `No symptoms logged yet. Use the button above to add one — patterns surface in your insights as you log.`;
    return;
  }
  const counts = {};
  all.forEach(s => { counts[s.name] = (counts[s.name]||0) + 1; });
  const ranked = Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const recent = all.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8);
  panel.innerHTML = `
    <div class="sym-grid">
      <div>
        <div class="sym-h">Top symptoms · last 60 days</div>
        <div class="sym-bars">
          ${ranked.map(([name, n]) => `
            <div class="sym-bar">
              <div class="sym-bar-name">${escape(name)}</div>
              <div class="sym-bar-track"><span style="width:${Math.min(100, n/all.length*100)}%"></span></div>
              <div class="sym-bar-count">${n}×</div>
            </div>
          `).join("")}
        </div>
      </div>
      <div>
        <div class="sym-h">Recent</div>
        <ul class="sym-recent">
          ${recent.map(s => `
            <li>
              <span class="sym-r-name">${escape(s.name)} ${s.severity != null && s.severity !== "" ? `<span class="sev sev-${s.severity}">${s.severity}/5</span>` : ""}</span>
              <span class="sym-r-meta">${fmtDate(s.date)}${s.trigger?" · "+escape(s.trigger):""}${s.note?" · "+escape(s.note):""}</span>
              <button class="sym-r-del" data-del="${s.date}|${s.id}" title="Delete">×</button>
            </li>
          `).join("")}
        </ul>
      </div>
    </div>
  `;
  panel.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => {
    const [dk, id] = b.dataset.del.split("|");
    const arr = (state.days[dk] && state.days[dk].symptoms) || [];
    const idx = arr.findIndex(x => x.id === id);
    if(idx >= 0){ arr.splice(idx,1); save(); renderTrends(); }
  }));
}

// ---------- Symptom-aware insights ----------
function computeSymptomInsights(){
  const out = [];
  const dayKeys = Object.keys(state.days).sort();
  if(dayKeys.length < 14) return out;

  // Aggregate
  const allSymptoms = [];
  dayKeys.forEach(k => (state.days[k].symptoms || []).forEach(s => allSymptoms.push({...s, date:k})));
  if(allSymptoms.length < 3) return out;

  // Group by symptom name
  const byName = {};
  allSymptoms.forEach(s => { (byName[s.name] = byName[s.name] || []).push(s); });

  Object.entries(byName).forEach(([name, occurrences]) => {
    if(occurrences.length < 3) return;

    // Look at the day-of and prior day for triggers
    const symDays = new Set(occurrences.map(s => s.date));
    const otherDays = dayKeys.filter(k => !symDays.has(k));
    if(!otherDays.length) return;

    // Sleep correlation
    const sleepOnSym = occurrences.map(s => state.days[s.date].checkin && state.days[s.date].checkin.sleep).filter(v => v != null);
    const sleepOther = otherDays.map(k => state.days[k].checkin && state.days[k].checkin.sleep).filter(v => v != null);
    if(sleepOnSym.length >= 2 && sleepOther.length >= 3){
      const a = avg(sleepOnSym), b = avg(sleepOther);
      if(a < b - 0.7){
        out.push({
          icon:"sleep", tier:"watch",
          headline:`${escape(name)} appears after ${(b-a).toFixed(1)}h less sleep`,
          body:`Avg sleep before "${escape(name)}" days: ${a.toFixed(1)}h. Other days: ${b.toFixed(1)}h. Sleep looks like a real trigger here.`
        });
      }
    }

    // Water correlation
    const waterOnSym = occurrences.map(s => state.days[s.date].water || 0);
    const waterOther = otherDays.map(k => state.days[k].water || 0);
    const aw = avg(waterOnSym), bw = avg(waterOther);
    if(aw < bw - 12 && bw > 0){
      out.push({
        icon:"water", tier:"watch",
        headline:`${escape(name)} happens on low-water days`,
        body:`On "${escape(name)}" days you average ${Math.round(aw)} oz water vs ${Math.round(bw)} oz other days. Hydration is a likely factor.`
      });
    }

    // Self-reported triggers
    const triggers = occurrences.map(s => s.trigger).filter(Boolean);
    if(triggers.length >= 2){
      const counts = {};
      triggers.forEach(t => counts[t] = (counts[t]||0)+1);
      const [topTrigger, n] = Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];
      if(n >= 2){
        out.push({
          icon:"target", tier:"info",
          headline:`You've flagged "${topTrigger}" as the trigger for ${name} ${n}× now`,
          body:`That's the most common suspected trigger when this symptom shows up. Worth a small experiment: cut it for two weeks and see if frequency drops.`
        });
      }
    }

    // Cycle phase clustering
    const cycle = getCycleData();
    if(cycle.periods.length >= 2){
      const phaseCount = { menstrual:0, follicular:0, ovulation:0, luteal:0 };
      occurrences.forEach(s => {
        const ph = cyclePhaseFor(s.date);
        if(ph) phaseCount[ph]++;
      });
      const total = Object.values(phaseCount).reduce((a,b)=>a+b,0);
      if(total >= 3){
        const top = Object.entries(phaseCount).sort((a,b)=>b[1]-a[1])[0];
        if(top[1] / total > 0.55){
          out.push({
            icon:"cycle", tier:"info",
            headline:`${name} shows up most in your ${top[0]} phase`,
            body:`${Math.round(top[1]/total*100)}% of "${name}" entries fell in ${top[0]} phase. Hormones likely a factor.`
          });
        }
      }
    }

    // Seasonal pattern (sicknesses)
    if(name.toLowerCase().includes("sick") || name.toLowerCase().includes("cold") || name.toLowerCase().includes("flu")){
      const months = occurrences.map(s => parseInt(s.date.slice(5,7),10));
      const counts = {};
      months.forEach(m => counts[m] = (counts[m]||0)+1);
      const ranked = Object.entries(counts).sort((a,b)=>b[1]-a[1]);
      if(ranked.length && ranked[0][1] >= 2){
        const monthName = new Date(2000, ranked[0][0]-1, 1).toLocaleDateString(undefined, {month:"long"});
        out.push({
          icon:"sick", tier:"info",
          headline:`${ranked[0][1]} sicknesses logged in ${monthName}`,
          body:`Your sick days cluster in this month. Plan extra immune support / sleep / vitamin D heading into it.`
        });
      }
    }
  });

  return out.slice(0, 6); // cap to keep insight list focused
}

// ---------- Smart banners (missed log, over-cal alert) ----------
// (superseded renderSmartBanners removed — reminders version below owns this)

// ---------- Hooks ----------
// Pipeline step (extracted from a wrapper patch; composed at EOF).
function renderTrendsStep_RenderTrendsForSym(){
  renderSymptomPanel();
  // Append symptom-driven insights to the existing list
  const list = document.getElementById("insightsList");
  if(list){
    const extra = computeSymptomInsights();
    if(extra.length){
      const html = extra.map(i => `
        <div class="ins-card ins-${i.tier}">
          <div class="ins-icon">${insIcon(i.icon)}</div>
          <div class="ins-body">
            <div class="ins-headline">${escape(i.headline)}</div>
            <div class="ins-text">${escape(i.body)}</div>
          </div>
        </div>`).join("");
      list.insertAdjacentHTML("beforeend", html);
      const totalEl = document.getElementById("trCount");
      if(totalEl){
        const cur = parseInt(totalEl.textContent, 10) || 0;
        totalEl.textContent = (cur + extra.length) + " insight" + (cur + extra.length === 1 ? "" : "s");
      }
    }
  }
}

onReady(() => {
  const s = document.getElementById("trSymptomBtn");
  if(s) s.addEventListener("click", openSymptomModal);
});


// =================================================================
// AI FOOD PARSING — photo + text → macros, BYOK (Anthropic / OpenAI)
// =================================================================
function getAI(){ if(!state.ai) state.ai = { provider:"claude", key:null }; return state.ai; }

// ---- Settings UI ----
function renderAISetup(){
  const ai = getAI();
  const meta = document.getElementById("aiStatusMeta");
  if(meta) meta.textContent = ai.key ? `✓ ${ai.provider} configured` : "not configured";
  const p = document.getElementById("aiProvider"); if(p) p.value = ai.provider || "claude";
  const k = document.getElementById("aiKey"); if(k) k.value = ai.key ? "•".repeat(20) : "";
}

onReady(() => {
  const form = document.getElementById("aiSetupForm");
  if(form){
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const provider = document.getElementById("aiProvider").value;
      const keyVal = document.getElementById("aiKey").value.trim();
      if(!keyVal || keyVal.startsWith("•")){ toast("Paste a valid key","pink"); return; }
      state.ai = { provider, key: keyVal };
      save(); renderAISetup();
      toast("AI key saved","cyan");
    });
    const test = document.getElementById("aiTestBtn");
    if(test) test.addEventListener("click", async () => {
      const ai = getAI();
      if(!ai.key) { toast("Save a key first","pink"); return; }
      toast("Testing…","cyan");
      try {
        const r = await aiRequest("Reply with: OK", null);
        toast(r.includes("OK") ? "✓ AI working" : "Got: " + r.slice(0,40), "cyan");
      } catch(err){
        toast("Failed: " + err.message, "pink");
      }
    });
    const clear = document.getElementById("aiClearBtn");
    if(clear) clear.addEventListener("click", () => {
      // removing a key is trivially reversible — just paste it again
      state.ai = { provider:"claude", key:null };
      save(); renderAISetup();
      toast("Key removed","cyan");
    });
  }

  // (aiPhotoBtn/aiTextBtn removed — brain row covers photo/text entry)
});

// ---- API caller ----
async function aiRequest(prompt, imageBase64){
  const ai = getAI();
  if(!ai.key) throw new Error("No AI key — set up in Settings first");
  if(ai.provider === "openai") return openaiCall(prompt, imageBase64, ai.key);
  return claudeCall(prompt, imageBase64, ai.key);
}

// ---- Server-backed AI brain dump (no per-user key required) ----
// Calls /.netlify/functions/ai-parse, which uses the project owner's
// ANTHROPIC_API_KEY from Netlify env. If the function is missing or
// not configured, falls back to the user's BYOK key when available.
async function aiBrainDump(text, base64Images){
  // Try server-backed function first
  try {
    const res = await fetch("/.netlify/functions/ai-parse", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, images: base64Images || [] }),
    });
    if(res.ok){
      const j = await res.json();
      if(j && j.parsed) return j.parsed;
      if(j && j.error) throw new Error(j.error);
    } else if(res.status === 503){
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || "Server AI not configured");
    } else {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || `AI server returned ${res.status}`);
    }
  } catch(serverErr){
    // Fall through to BYOK only if user has a key set
    if(!getAI().key) throw serverErr;
    // BYOK fallback — single image only
    const prompt = "Parse this brain dump (food, lifts, sessions, activity, water, weight) into the schema described. Return JSON only.";
    const result = await aiRequest(prompt + "\n\n" + text, (base64Images && base64Images[0]) || null);
    const cleaned = result.trim().replace(/^```(?:json)?\s*/i,"").replace(/```\s*$/,"");
    return JSON.parse(cleaned);
  }
}

async function claudeCall(prompt, imageBase64, key){
  const content = imageBase64
    ? [
        { type:"image", source:{ type:"base64", media_type:"image/jpeg", data:imageBase64 }},
        { type:"text", text:prompt }
      ]
    : prompt;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method:"POST",
    headers:{
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
      "content-type":"application/json"
    },
    body: JSON.stringify({
      model:"claude-sonnet-4-5",
      max_tokens: 1024,
      messages:[{ role:"user", content }]
    })
  });
  const data = await res.json();
  if(data.error) throw new Error(data.error.message || "API error");
  return (data.content && data.content[0] && data.content[0].text) || "";
}

async function openaiCall(prompt, imageBase64, key){
  const content = imageBase64
    ? [
        { type:"text", text: prompt },
        { type:"image_url", image_url:{ url:`data:image/jpeg;base64,${imageBase64}` }}
      ]
    : [{ type:"text", text: prompt }];
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method:"POST",
    headers:{
      "Authorization": `Bearer ${key}`,
      "content-type":"application/json"
    },
    body: JSON.stringify({
      model:"gpt-4o-mini",
      max_tokens: 1024,
      messages:[{ role:"user", content }]
    })
  });
  const data = await res.json();
  if(data.error) throw new Error(data.error.message || "API error");
  return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
}

// ---- Prompts ----
const FOOD_PROMPT = `You are a precise nutrition database. Identify the food(s) shown and estimate calories + macros for the actual portion visible (or described).

Respond with ONLY valid JSON in this exact shape (no markdown, no prose):
{
  "items": [
    { "name": "Food name", "serving": "portion description", "cal": 0, "p": 0, "c": 0, "f": 0, "fiber": 0, "sugar": 0, "confidence": 0.0 }
  ],
  "notes": "Optional uncertainty notes"
}

Rules:
- Return realistic numbers. Round cal to integers, macros to 0.1g.
- If multiple foods are shown/listed, return one entry per food.
- Confidence: 0.0 to 1.0 (your honest read on identification + portion accuracy).
- fiber + sugar are optional; include if you can estimate.`;

// ---- Image compression ----
function compressImage(file, maxDim){
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL("image/jpeg", 0.85);
        resolve(dataUrl.split(",")[1]);
      };
      img.onerror = reject;
      img.src = r.result;
    };
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

// ---- AI key prompt (instead of auto-redirect, which feels like getting kicked out) ----
function openAIKeyPrompt(reason){
  openModal("AI not set up yet", `
    <p style="font-size:13px;color:#444;line-height:1.6;margin:0 0 10px">
      ${escape(reason || "Photo + text food logging needs an AI key.")}
      It's free to sign up, ~$0.005 per photo, and the key stays in this browser only.
    </p>
    <ol style="font-size:13px;color:#555;line-height:1.7;margin:0 0 10px;padding-left:18px">
      <li>Go to <a href="https://console.anthropic.com" target="_blank" rel="noopener" style="color:var(--cyan);font-weight:600">console.anthropic.com</a> (or <a href="https://platform.openai.com" target="_blank" rel="noopener" style="color:var(--cyan);font-weight:600">platform.openai.com</a>)</li>
      <li>Make an account, add a small budget cap ($5), create an API key</li>
      <li>Copy the key — paste it into Settings → AI Setup</li>
    </ol>
    <p style="font-size:12px;color:#888;line-height:1.5;margin:0 0 12px">
      Skip this and you can still log food with the Search / Quick log / Templates tabs — no key needed.
    </p>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Maybe later</button>
      <button class="btn btn-cyan" id="aiKeyGoSettings">Take me to AI Setup →</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const go = document.getElementById("aiKeyGoSettings");
    if(go) go.addEventListener("click", () => {
      closeModal();
      const t = document.querySelector('.tab[data-tab="settings"], .mtab[data-tab="settings"]');
      if(t) t.click();
      setTimeout(() => {
        const card = document.querySelector("#aiSetupForm");
        if(card) card.scrollIntoView({ behavior:"smooth", block:"center" });
        const k = document.getElementById("aiKey");
        if(k) k.focus();
      }, 200);
    });
  });
}

// ---- Photo modal ----
function openAIPhotoModal(){
  if(!getAI().key){
    openAIKeyPrompt("Snap a photo of food → AI estimates calories + macros.");
    return;
  }
  openModal("Snap or upload food photo", `
    <p style="font-size:12px;color:#666;margin:0">Upload a photo of your food. Claude/GPT analyzes it and fills in calories + macros. You'll review before saving.</p>
    <input id="aiPhotoFile" type="file" accept="image/*" capture="environment" style="display:none">
    <button id="aiPhotoPick" class="btn btn-cyan" style="width:100%;justify-content:center">Choose photo</button>
    <div id="aiPhotoPreview" style="display:none;margin-top:10px"></div>
    <div id="aiPhotoStatus" style="font-size:13px;color:#666;text-align:center;padding:14px"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const file = document.getElementById("aiPhotoFile");
    const pick = document.getElementById("aiPhotoPick");
    const prev = document.getElementById("aiPhotoPreview");
    const status = document.getElementById("aiPhotoStatus");
    pick.addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      if(!file.files[0]) return;
      status.textContent = "Compressing…";
      try {
        const b64 = await compressImage(file.files[0], 1024);
        prev.style.display = "block";
        prev.innerHTML = `<img src="data:image/jpeg;base64,${b64}" style="max-width:100%;border-radius:10px">`;
        status.textContent = "Analyzing with AI…";
        const text = await aiRequest(FOOD_PROMPT, b64);
        const parsed = parseAIResponse(text);
        closeModal();
        openConfirmModal(parsed);
      } catch(err){
        status.innerHTML = `<span style="color:var(--pink)">Failed: ${escape(err.message)}</span>`;
      }
    });
  });
}

// ---- Text modal ----
function openAITextModal(){
  if(!getAI().key){
    openAIKeyPrompt("Type what you ate in plain English → AI parses it into items.");
    return;
  }
  openModal("Type what you ate", `
    <p style="font-size:12px;color:#666;margin:0">Describe in plain English. Examples:<br>
      <i style="color:#888">• 2 scrambled eggs, oatmeal with blueberries, large coffee with cream</i><br>
      <i style="color:#888">• Chipotle bowl with double chicken, brown rice, fajita veg, mild salsa</i></p>
    <textarea id="aiTextInput" class="search-input" rows="4" style="resize:vertical;min-height:90px" placeholder="What did you eat?" autofocus></textarea>
    <div id="aiTextStatus" style="font-size:13px;color:#666;text-align:center;padding:8px"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="aiTextGo">Parse</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    document.getElementById("aiTextGo").addEventListener("click", async () => {
      const text = document.getElementById("aiTextInput").value.trim();
      if(!text){ toast("Type something","pink"); return; }
      const status = document.getElementById("aiTextStatus");
      status.textContent = "Parsing with AI…";
      try {
        const result = await aiRequest(FOOD_PROMPT + "\n\nUser ate: " + text, null);
        const parsed = parseAIResponse(result);
        closeModal();
        openConfirmModal(parsed);
      } catch(err){
        status.innerHTML = `<span style="color:var(--pink)">Failed: ${escape(err.message)}</span>`;
      }
    });
  });
}

function parseAIResponse(text){
  // Strip markdown code fences if present
  let t = text.trim();
  t = t.replace(/^```(?:json)?\s*/i,"").replace(/```\s*$/,"");
  let obj;
  try { obj = JSON.parse(t); }
  catch(e){
    const m = t.match(/\{[\s\S]*\}/);
    if(m) obj = JSON.parse(m[0]);
    else throw new Error("AI response was not valid JSON");
  }
  if(!obj.items || !Array.isArray(obj.items)) throw new Error("No items in AI response");
  return obj;
}

// ---- Confirm modal ----
function openConfirmModal(parsed){
  const itemsHtml = parsed.items.map((it, i) => `
    <div class="cf-item" data-i="${i}">
      <div class="cf-item-row">
        <input data-f="name" type="text" value="${escape(it.name||"")}" placeholder="name">
        <input data-f="serving" type="text" value="${escape(it.serving||"")}" placeholder="serving" style="max-width:120px">
        <button class="cf-item-del" title="Remove">×</button>
      </div>
      <div class="cf-item-grid">
        <label>kcal<input data-f="cal" type="number" value="${Math.round(it.cal||0)}"></label>
        <label>P (g)<input data-f="p" type="number" step="0.1" value="${(it.p||0).toFixed(1)}"></label>
        <label>C (g)<input data-f="c" type="number" step="0.1" value="${(it.c||0).toFixed(1)}"></label>
        <label>F (g)<input data-f="f" type="number" step="0.1" value="${(it.f||0).toFixed(1)}"></label>
      </div>
      ${it.confidence != null ? `<div class="cf-confidence">Confidence: ${Math.round(it.confidence*100)}%</div>` : ""}
    </div>
  `).join("");

  openModal("Confirm AI parsed items", `
    <p style="font-size:11px;color:#888;letter-spacing:1px;text-transform:uppercase;font-weight:700;margin:0">Review + edit before logging. Pick a meal slot.</p>
    <div id="aiConfirmList">${itemsHtml}</div>
    ${parsed.notes ? `<p style="font-size:11px;color:#999;font-style:italic;margin:6px 0 0">AI note: ${escape(parsed.notes)}</p>` : ""}
    <div class="form-grid" style="margin-top:10px">
      <label><span>Add to meal</span>
        <select id="aiConfirmMeal">
          <option value="breakfast">Breakfast</option>
          <option value="lunch">Lunch</option>
          <option value="dinner" selected>Dinner</option>
          <option value="snacks">Snacks</option>
        </select>
      </label>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="aiConfirmSave">+ Add all</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    root.querySelectorAll(".cf-item-del").forEach(b => b.addEventListener("click", () => b.closest(".cf-item").remove()));
    document.getElementById("aiConfirmSave").addEventListener("click", () => {
      const meal = document.getElementById("aiConfirmMeal").value;
      const day = dayObj(currentDate);
      let added = 0;
      root.querySelectorAll(".cf-item").forEach(div => {
        const get = (k) => div.querySelector(`[data-f="${k}"]`).value;
        const item = {
          id: uid(),
          name: get("name").trim(),
          serving: get("serving").trim(),
          cal: parseFloat(get("cal")) || 0,
          p: parseFloat(get("p")) || 0,
          c: parseFloat(get("c")) || 0,
          f: parseFloat(get("f")) || 0,
        };
        if(item.name && item.cal > 0){
          day.meals[meal].push(item);
          added++;
        }
      });
      save(); closeModal(); renderAll();
      toast(`Added ${added} item${added===1?"":"s"} to ${meal}`, "cyan");
    });
  });
}


// =================================================================
// BRAIN DUMP — natural language + photos → fills everything
// =================================================================
let _brainImages = []; // base64 strings
function openBrainDumpModal(mode){
  _brainImages = [];
  openModal("Brain dump", `
    <p style="font-size:13px;color:#444;line-height:1.5;margin:0 0 8px">
      Type your day. Add a food photo or Apple Watch screenshot. AI parses it all
      and fills food + lifts + activity + water — you review before saving.
    </p>
    <p style="font-size:11px;color:#888;line-height:1.5;margin:0 0 10px">
      Example: <i>"2 eggs for breakfast, banana for snack, 50 min leg day —
      back squat 45×10, 89×6, 120×3, 135×1, then leg press same as squat but
      last set 175."</i>
    </p>
    <textarea id="bdText" rows="6" class="search-input" style="resize:vertical;min-height:120px;font-size:14px;width:100%" placeholder="What did you eat / lift / do today?" autofocus></textarea>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <button type="button" class="btn btn-ghost btn-sm" id="bdAddPhoto">+ Add photo (food / watch)</button>
      <input type="file" id="bdFile" accept="image/*" multiple style="display:none">
    </div>
    <div id="bdThumbs" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"></div>
    <div id="bdStatus" style="font-size:12px;color:#666;text-align:center;padding:10px"></div>
    <div id="bdNote" class="bd-note"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-ghost" id="bdWorkoutSave">Log workout</button>
      <button class="btn btn-ghost" id="bdNoteSave">Save health note</button>
      <button class="btn btn-cyan" id="bdGo">Parse with AI</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const fileEl = document.getElementById("bdFile");
    const thumbs = document.getElementById("bdThumbs");
    const renderThumbs = () => {
      thumbs.innerHTML = _brainImages.map((b64, i) => `
        <div style="position:relative;width:60px;height:60px">
          <img src="data:image/jpeg;base64,${b64}" style="width:100%;height:100%;object-fit:cover;border-radius:6px;border:1px solid var(--navy-line)">
          <button type="button" data-rm="${i}" style="position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:50%;background:var(--pink);color:#fff;border:none;font-size:12px;line-height:1;cursor:pointer">×</button>
        </div>
      `).join("");
      thumbs.querySelectorAll("[data-rm]").forEach(b => b.addEventListener("click", () => {
        _brainImages.splice(parseInt(b.dataset.rm,10), 1);
        renderThumbs();
      }));
    };
    document.getElementById("bdAddPhoto").addEventListener("click", () => fileEl.click());
    fileEl.addEventListener("change", async () => {
      const files = Array.from(fileEl.files || []);
      for(const f of files){
        if(_brainImages.length >= 4){ toast("Max 4 photos","pink"); break; }
        try {
          const b64 = await compressImage(f, 1024);
          _brainImages.push(b64);
        } catch(e){ _report("caught", e); }
      }
      fileEl.value = "";
      renderThumbs();
    });
    // Entry modes from the one-line brain row
    if(mode === "photo"){
      setTimeout(() => fileEl.click(), 250);
    } else if(mode === "speak"){
      const ta = document.getElementById("bdText");
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if(SR){
        try {
          const rec = new SR();
          rec.continuous = true; rec.interimResults = true; rec.lang = "en-US";
          let base = "";
          rec.onresult = (ev) => {
            let interim = "";
            for(let i = ev.resultIndex; i < ev.results.length; i++){
              if(ev.results[i].isFinal) base += ev.results[i][0].transcript + " ";
              else interim += ev.results[i][0].transcript;
            }
            ta.value = (base + interim).trim();
          };
          rec.onerror = () => { ta.focus(); };
          rec.start();
          const status = document.getElementById("bdStatus");
          if(status) status.innerHTML = '<span style="color:var(--iron-volt)">Listening — just talk. Tap Parse when done.</span>';
          // stop dictation when modal closes or parse starts
          const stopRec = () => { try{ rec.stop(); }catch(e){ _report("caught", e); } };
          document.getElementById("bdGo").addEventListener("click", stopRec, { once:true });
          document.querySelector("#modal [data-close]").addEventListener("click", stopRec, { once:true });
        } catch(e){ ta.focus(); }
      } else {
        // iOS Safari: no Web Speech — focus the box so the keyboard mic works
        ta.focus();
        const status = document.getElementById("bdStatus");
        if(status) status.innerHTML = '<span style="color:var(--iron-mute)">Tap the mic on your keyboard and just talk.</span>';
      }
    }
    // Local health-note pass — runs on every keystroke, needs no AI.
    const bdTa = document.getElementById("bdText");
    const bdNote = document.getElementById("bdNote");
    const bdRefreshNote = () => {
      const n = parseHealthNote(bdTa.value);
      if(!_noteHasAnything(n)){ bdNote.innerHTML = ""; return; }
      const bits = [];
      if(n.sleep != null) bits.push(`<span class="hn-chip">sleep ${n.sleep}h</span>`);
      if(n.water != null) bits.push(`<span class="hn-chip">water ${n.water}</span>`);
      n.symptoms.forEach(x => bits.push(`<span class="hn-chip sym">${escape(x)}</span>`));
      n.exposures.forEach(e => bits.push(`<span class="hn-chip exp">${escape(e.label)}</span>`));
      bdNote.innerHTML = `<div class="hn-h">Health note found — savable without AI</div><div class="hn-chips">${bits.join("")}</div>`;
    };
    bdTa.addEventListener("input", bdRefreshNote);
    const bdWorkout = document.getElementById("bdWorkoutSave");
    if(bdWorkout) bdWorkout.addEventListener("click", () => {
      const p = parseWorkoutText(bdTa.value);
      if(!p.rows.length){ toast("No movements found in that", "pink"); return; }
      p.rows.forEach(r => logSession(currentDate, r, { quiet: true }));
      closeModal(); renderAll();
      toast(`Logged ${p.rows.length} entr${p.rows.length===1?"y":"ies"}`, "cyan");
    });
    document.getElementById("bdNoteSave").addEventListener("click", () => {
      const n = parseHealthNote(bdTa.value);
      if(!n.raw){ toast("Type something first", "pink"); return; }
      const applied = applyHealthNote(currentDate, n);
      closeModal(); renderAll();
      toast(applied.length ? `Logged: ${applied.slice(0,3).join(", ")}` : "Note saved", "cyan");
    });

    document.getElementById("bdGo").addEventListener("click", async () => {
      const text = document.getElementById("bdText").value.trim();
      if(!text && _brainImages.length === 0){ toast("Type something or add a photo","pink"); return; }
      const status = document.getElementById("bdStatus");
      status.innerHTML = `<span style="color:var(--cyan)">Parsing… (10–20 sec)</span>`;
      document.getElementById("bdGo").disabled = true;
      try {
        const parsed = await aiBrainDump(text, _brainImages);
        const hn = parseHealthNote(text);
        if(_noteHasAnything(hn)) applyHealthNote(currentDate, hn);
        closeModal();
        openBrainDumpReview(parsed);
      } catch(err){
        status.innerHTML = `<span style="color:var(--pink)">${escape(err.message || "Parse failed")}</span>`;
        document.getElementById("bdGo").disabled = false;
      }
    });
  });
}

function _bdCountSummary(parsed){
  const meals = parsed.meals || {};
  const mealCount = ["breakfast","lunch","dinner","snacks"].reduce((n, m) => n + ((meals[m]||[]).length), 0);
  const sessions = (parsed.sessions || []).length;
  const liftSets = (parsed.sessions || []).reduce((n, s) => n + (s.lifts || []).reduce((m, l) => m + (l.sets || []).length, 0), 0);
  const a = parsed.activity || {};
  const hasActivity = (a.move || a.exercise || a.stand) ? `Move ${a.move||0} · Ex ${a.exercise||0}m · Stand ${a.stand||0}h` : "—";
  const water = parsed.water_oz || 0;
  const wt = parsed.weight_lb || null;
  return { mealCount, sessions, liftSets, hasActivity, water, wt };
}

function openBrainDumpReview(parsed){
  const meals = parsed.meals || {};
  const sum = _bdCountSummary(parsed);
  const renderMeal = (slot) => {
    const items = meals[slot] || [];
    if(!items.length) return "";
    return `<div class="bd-section">
      <div class="bd-section-h">${capitalize(slot)} · ${items.length} item${items.length===1?"":"s"}</div>
      ${items.map((it,i) => `
        <label class="bd-item">
          <input type="checkbox" data-meal="${slot}" data-i="${i}" checked>
          <div>
            <div class="bd-item-name">${escape(it.name||"unknown")}</div>
            <div class="bd-item-meta">${escape(it.serving||"")} · ${Math.round(it.cal||0)} cal · P${(it.p||0).toFixed(1)} C${(it.c||0).toFixed(1)} F${(it.f||0).toFixed(1)}</div>
          </div>
        </label>
      `).join("")}
    </div>`;
  };
  const renderSessions = () => {
    const sess = parsed.sessions || [];
    if(!sess.length) return "";
    return `<div class="bd-section">
      <div class="bd-section-h">Sessions · ${sess.length}</div>
      ${sess.map((s,i) => `
        <label class="bd-item">
          <input type="checkbox" data-session="${i}" checked>
          <div>
            <div class="bd-item-name">${escape(s.name||"Session")} · ${escape(s.type||"")} · ${s.duration_min||0} min</div>
            ${(s.lifts||[]).map(l => `
              <div class="bd-item-meta">→ ${escape(l.exercise||"lift")}: ${(l.sets||[]).map(st => `${st.weight}×${st.reps}`).join(", ")}</div>
            `).join("")}
          </div>
        </label>
      `).join("")}
    </div>`;
  };
  const renderActivity = () => {
    const a = parsed.activity || {};
    if(!(a.move || a.exercise || a.stand)) return "";
    return `<div class="bd-section">
      <div class="bd-section-h">Apple Watch / activity</div>
      <label class="bd-item">
        <input type="checkbox" data-activity="1" checked>
        <div><div class="bd-item-name">${sum.hasActivity}</div></div>
      </label>
    </div>`;
  };
  const renderWater = () => {
    if(!sum.water) return "";
    return `<div class="bd-section">
      <div class="bd-section-h">Water</div>
      <label class="bd-item">
        <input type="checkbox" data-water="1" checked>
        <div><div class="bd-item-name">+ ${sum.water} oz</div></div>
      </label>
    </div>`;
  };
  const renderWeight = () => {
    if(!sum.wt) return "";
    return `<div class="bd-section">
      <div class="bd-section-h">Weigh-in</div>
      <label class="bd-item">
        <input type="checkbox" data-weight="1" checked>
        <div><div class="bd-item-name">${sum.wt} lb</div></div>
      </label>
    </div>`;
  };

  openModal("Review + apply", `
    <p style="font-size:12px;color:#666;line-height:1.5;margin:0 0 10px">
      Uncheck anything you don't want logged. AI is sometimes wrong on numbers — eyeball before saving.
    </p>
    ${renderMeal("breakfast")}
    ${renderMeal("lunch")}
    ${renderMeal("dinner")}
    ${renderMeal("snacks")}
    ${renderSessions()}
    ${renderActivity()}
    ${renderWater()}
    ${renderWeight()}
    ${parsed.notes ? `<p style="font-size:11px;color:#888;font-style:italic;margin:8px 0 0">AI note: ${escape(parsed.notes)}</p>` : ""}
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="bdApply">Apply checked items</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    document.getElementById("bdApply").addEventListener("click", () => {
      const day = dayObj(currentDate);
      let added = 0;
      // Meals
      ["breakfast","lunch","dinner","snacks"].forEach(slot => {
        (meals[slot] || []).forEach((it, i) => {
          const cb = root.querySelector(`[data-meal="${slot}"][data-i="${i}"]`);
          if(cb && cb.checked && it.name){
            day.meals[slot].push({
              id: uid(), name: it.name, serving: it.serving || "",
              cal: Math.round(it.cal||0), p: (+it.p||0), c: (+it.c||0), f: (+it.f||0),
            });
            if(typeof _trackRecent === "function") _trackRecent({name:it.name, serving:it.serving, cal:it.cal, p:it.p, c:it.c, f:it.f});
            added++;
          }
        });
      });
      // Sessions
      (parsed.sessions || []).forEach((s, i) => {
        const cb = root.querySelector(`[data-session="${i}"]`);
        if(cb && cb.checked){
          if(!day.sessions) day.sessions = [];
          if((s.lifts || []).length === 0){
            logSession(dateKey, {
              name: s.name || "Session", lift: s.name || "Session",
              weight: 0, reps: 0, sets: 1,
              type: s.type || "wod",
              durationMin: s.duration_min || null,
              notes: `Brain dump · ${s.duration_min || 0} min`,
            }, { quiet: true });
            added++;
          } else {
            (s.lifts || []).forEach(l => {
              (l.sets || []).forEach(st => {
                logSession(dateKey, {
                  name: l.exercise || s.name || "Lift", lift: l.exercise || "Lift",
                  weight: +st.weight || 0, reps: +st.reps || 0, sets: 1,
                  type: "strength",
                  notes: s.name ? `Brain dump · ${s.name}` : "Brain dump",
                }, { quiet: true });
                added++;
              });
            });
          }
        }
      });
      // Activity
      const aCb = root.querySelector(`[data-activity="1"]`);
      if(aCb && aCb.checked){
        const a = parsed.activity || {};
        day.activity = {
          move: +a.move || 0,
          exercise: +a.exercise || 0,
          stand: +a.stand || 0,
          manual: true,
        };
        added++;
      }
      // Water
      const wCb = root.querySelector(`[data-water="1"]`);
      if(wCb && wCb.checked && sum.water > 0){
        day.water = (day.water || 0) + sum.water;
        added++;
      }
      // Weight
      const wgCb = root.querySelector(`[data-weight="1"]`);
      if(wgCb && wgCb.checked && sum.wt){
        if(!state.weights) state.weights = [];
        state.weights.push({ date: currentDate, val: +sum.wt });
        added++;
      }
      save(); closeModal(); renderAll();
      toast(`Logged ${added} item${added===1?"":"s"} from brain dump`, "cyan");
    });
  });
}

onReady(() => {
  // Brain rows exist on every page — delegate by class
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".js-brain");
    if(b) openBrainDumpModal(b.dataset.bmode || undefined);
  });
});


// =================================================================
// USABILITY — Floating Action Button + tappable cards + help banner
// =================================================================
function openFAB(){
  const sheet = document.getElementById("fabSheet");
  if(sheet) sheet.classList.add("open");
}
function closeFAB(){
  const sheet = document.getElementById("fabSheet");
  if(sheet) sheet.classList.remove("open");
}
function jumpToTab(tab){
  const t = document.querySelector(`.tab[data-tab="${tab}"], .mtab[data-tab="${tab}"]`);
  if(t) t.click();
}

onReady(() => {
  const fab = document.getElementById("fab");
  if(fab) fab.addEventListener("click", openFAB);
  document.querySelectorAll("[data-fab-close]").forEach(b => b.addEventListener("click", closeFAB));

  document.querySelectorAll("[data-fab]").forEach(b => b.addEventListener("click", () => {
    const action = b.dataset.fab;
    closeFAB();
    setTimeout(() => {
      switch(action){
        case "food":
          jumpToTab("nutrition");
          setTimeout(() => {
            const h = new Date().getHours();
            const meal = h < 10 ? "breakfast" : h < 14 ? "lunch" : h < 18 ? "snacks" : "dinner";
            openFoodModal(meal);
          }, 200);
          break;
        case "photo":
          if(typeof openAIPhotoModal === "function") openAIPhotoModal();
          break;
        case "text":
          if(typeof openAITextModal === "function") openAITextModal();
          break;
        case "water":
          if(typeof addWater === "function"){ addWater(8); toast("+ 8 oz water","cyan"); }
          break;
        case "workout":
          if(typeof openLiftModal === "function") openLiftModal();
          else jumpToTab("fitness");
          break;
        case "weigh":
          if(typeof openWeighInModal === "function") openWeighInModal();
          else jumpToTab("body");
          break;
        case "checkin":
          if(typeof openCheckinModal === "function") openCheckinModal();
          break;
        case "symptom":
          if(typeof openSymptomModal === "function") openSymptomModal();
          break;
      }
    }, 150);
  }));

  // Tappable Activity Rings card on dashboard
  const ringsCanvas = document.getElementById("rings3");
  if(ringsCanvas){
    const card = ringsCanvas.closest(".card");
    if(card){
      card.style.cursor = "pointer";
      card.title = "Tap to log calories burned, exercise minutes, stand hours";
      card.addEventListener("click", (e) => {
        if(e.target.closest("button,a,input,select,textarea")) return;
        if(typeof openActivityLogModal === "function") openActivityLogModal();
      });
    }
  }
  // Tappable Calorie Ring card -> jump to Nutrition
  const calRing = document.getElementById("calRing");
  if(calRing){
    const card = calRing.closest(".card");
    if(card){
      card.style.cursor = "pointer";
      card.title = "Tap to open the food log";
      card.addEventListener("click", (e) => {
        if(e.target.closest("button,a,input,select,textarea")) return;
        jumpToTab("nutrition");
      });
    }
  }
  // Tappable WOD card -> jump to Fitness
  const wodCard = document.getElementById("wodScript") && document.getElementById("wodScript").closest(".card");
  if(wodCard){
    wodCard.style.cursor = "pointer";
    wodCard.addEventListener("click", (e) => {
      if(e.target.closest("button,a,input,select,textarea")) return;
      jumpToTab("fitness");
    });
  }
  // Tappable weight stat card -> jump to Body
  document.querySelectorAll('[data-go]').forEach(card => {
    // already wired
  });


  // Escape closes FAB
  document.addEventListener("keydown", (e) => { if(e.key === "Escape") closeFAB(); });
});

// Hint markers on initial views (subtle)


// =================================================================
// CATEGORIZED LIFTS (SugarWOD-style) + per-rep PRs + percentages
// =================================================================
const LIFT_CATEGORIES = [
  { name:"Squats", lifts:[
    "Back Squat","Box Squat","Front Box Squat","Front Pause Squat",
    "Front Squat","High Bar Back Squat","Low Bar Back Squat",
    "Overhead Squat","Pause Squat","Split Squat","Zercher Squat"
  ]},
  { name:"Deadlifts", lifts:[
    "Deadlift","Sumo Deadlift","Romanian Deadlift","Stiff-leg Deadlift",
    "Trap-bar Deadlift","Deficit Deadlift"
  ]},
  { name:"Cleans", lifts:[
    "Clean","Power Clean","Hang Clean","Hang Power Clean","Squat Clean",
    "Clean Pull","Clean Extension","Block Clean"
  ]},
  { name:"Snatches", lifts:[
    "Snatch","Power Snatch","Hang Snatch","Hang Power Snatch","Squat Snatch",
    "Snatch Pull","Snatch Balance","Block Snatch"
  ]},
  { name:"Press", lifts:[
    "Strict Press","Push Press","Push Jerk","Split Jerk","Bench Press",
    "Incline Bench Press","Close-grip Bench","DB Bench","DB Press"
  ]},
  { name:"Pull", lifts:[
    "Pull-up","Strict Pull-up","Weighted Pull-up","Chin-up","Chest-to-Bar",
    "Muscle-up","Bent Row","Pendlay Row"
  ]},
  { name:"Other", lifts:[
    "Thruster","Hip Thrust","Good Morning","Clean & Jerk","Floor Press"
  ]}
];

const REP_RANGES = [1, 2, 3, 5];

function getRepPRs(){ if(!state.prsRep) state.prsRep = {}; return state.prsRep; }
function get1RM(lift){
  const r = getRepPRs()[lift];
  if(r && r["1"]) return r["1"];
  // fallback: estimate from any logged sets
  let best = null;
  Object.entries(state.days).forEach(([k, d]) => {
    (d.sessions||[]).forEach(s => {
      if(s.name === lift){
        const est = Math.round(s.weight * (1 + s.reps/30));
        if(!best || est > best.val) best = { val: est, date: k, est: true };
      }
    });
  });
  return best;
}

function renderLiftsList(){
  const root = document.getElementById("liftsContent");
  if(!root) return;
  const eyebrow = document.getElementById("liftsCardEyebrow");
  if(eyebrow) eyebrow.textContent = "Lifts · personal records";

  const html = LIFT_CATEGORIES.map(cat => {
    const items = cat.lifts.map(lift => {
      const pr = get1RM(lift);
      const valDisplay = pr ? `${pr.val}${unit()}${pr.est?" (est.)":""}` : "";
      return `<li class="lift-row" data-lift="${escape(lift)}">
        <span class="lift-name">${escape(lift)}</span>
        <span class="lift-val">${valDisplay}</span>
        <span class="lift-arrow">›</span>
      </li>`;
    }).join("");
    return `<div class="lift-cat">
      <div class="lift-cat-h">${cat.name}</div>
      <ul class="lift-list">${items}</ul>
    </div>`;
  }).join("");
  root.innerHTML = `<div class="lifts-scroll">${html}</div>`;
  root.querySelectorAll(".lift-row").forEach(li => li.addEventListener("click", () => {
    openLiftDetail(li.dataset.lift);
  }));
}

function openLiftDetailBase(lift){
  const root = document.getElementById("liftsContent");
  const eyebrow = document.getElementById("liftsCardEyebrow");
  if(!root) return;
  if(eyebrow) eyebrow.innerHTML = `<button class="lift-back" id="liftBack">‹ Back</button> ${escape(lift)}`;

  const prs = getRepPRs()[lift] || {};
  const cards = REP_RANGES.map(r => {
    const v = prs[String(r)];
    return `<div class="rep-card ${v?"":"rep-empty"}">
      <div class="rep-val">${v ? v.val : "--"}</div>
      <div class="rep-lbl">${r} REP MAX</div>
      ${v ? `<div class="rep-date">${fmtDate(v.date)}</div>` : ""}
    </div>`;
  }).join("");

  // Build percentages — based on 1RM if available
  const oneRM = (prs["1"] && prs["1"].val) || (get1RM(lift) || {}).val || null;
  const pcts = [105, 100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40, 35, 30];

  const pctTabsHtml = REP_RANGES.map((r,i) => `<button class="pct-tab ${i===0?"on":""}" data-pct="${r}">${r} REP</button>`).join("");
  const pctGrid = pcts.map(p => {
    const w = oneRM ? Math.round(oneRM * p / 100) : "--";
    return `<div class="pct-cell"><div class="pct-w">${w}</div><div class="pct-p">${p}%</div></div>`;
  }).join("");

  // History — all sets logged for this lift
  const history = [];
  Object.entries(state.days).forEach(([k, d]) => {
    (d.sessions||[]).forEach(s => {
      if(s.name === lift) history.push({...s, date:k});
    });
  });
  history.sort((a,b)=>b.date.localeCompare(a.date));
  const histHtml = history.length
    ? history.slice(0,20).map(h => `
        <li class="lift-hist-row">
          <span class="lh-w">${h.weight}${unit()} × ${h.reps}${h.sets>1?" × "+h.sets:""}</span>
          <span class="lh-d">${fmtDate(h.date)}</span>
          ${h.notes ? `<span class="lh-n">${escape(h.notes)}</span>` : ""}
        </li>`).join("")
    : `<li class="lift-hist-empty">No history available.</li>`;

  root.innerHTML = `
    <div class="lift-detail">
      <div class="lift-d-actions">
        <button class="btn btn-cyan btn-sm" id="liftEditPRs">✎ Edit PRs</button>
        <button class="btn btn-lime btn-sm" id="liftLogSet">+ Log Lift</button>
      </div>
      <div class="rep-grid">${cards}</div>

      <div class="pct-section">
        <div class="lift-section-h">Percentages</div>
        <div class="pct-tabs">${pctTabsHtml}</div>
        <div class="pct-grid">${pctGrid}</div>
      </div>

      <div class="lift-hist">
        <div class="lift-section-h">History</div>
        <ul class="lift-hist-list">${histHtml}</ul>
      </div>
    </div>
  `;

  document.getElementById("liftBack").addEventListener("click", renderLiftsList);
  document.getElementById("liftEditPRs").addEventListener("click", () => openEditPRsModal(lift));
  document.getElementById("liftLogSet").addEventListener("click", () => {
    if(typeof openLiftModal === "function"){
      openLiftModal();
      // Pre-fill the lift name
      setTimeout(() => {
        const ln = document.getElementById("liftName");
        if(ln) ln.value = lift;
      }, 100);
    }
  });
  // Tab switching for percentages
  document.querySelectorAll(".pct-tab").forEach(t => t.addEventListener("click", () => {
    document.querySelectorAll(".pct-tab").forEach(x => x.classList.toggle("on", x===t));
    const r = t.dataset.pct;
    const base = (prs[r] && prs[r].val) || oneRM;
    const cells = document.querySelectorAll(".pct-cell .pct-w");
    pcts.forEach((p,i) => {
      cells[i].textContent = base ? Math.round(base * p / 100) : "--";
    });
  }));
}

function openEditPRsModal(lift){
  const prs = getRepPRs()[lift] || {};
  openModal(lift + " · Edit PRs", `
    <p style="font-size:12px;color:#666;margin:0 0 8px">Enter your current best for each rep range. Auto-updates when you log sets.</p>
    <div class="edit-pr-grid">
      ${REP_RANGES.map(r => `
        <div class="edit-pr-row">
          <label><input id="pr_${r}" type="number" step="any" inputmode="decimal" min="0" value="${prs[String(r)] ? prs[String(r)].val : ""}" placeholder="--"> <span>${r} REP MAX (${unit()})</span></label>
        </div>
      `).join("")}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="prSaveAll">Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    document.getElementById("prSaveAll").addEventListener("click", () => {
      const all = getRepPRs();
      if(!all[lift]) all[lift] = {};
      REP_RANGES.forEach(r => {
        const v = parseFloat(document.getElementById("pr_"+r).value);
        if(!isNaN(v) && v > 0){
          all[lift][String(r)] = { val: v, date: todayKey() };
        } else {
          delete all[lift][String(r)];
        }
      });
      // Mirror 1RM into legacy state.prs for backward-compat
      if(all[lift]["1"]) state.prs[lift] = { val: all[lift]["1"].val, date: all[lift]["1"].date, unit: unit() };
      save(); closeModal();
      openLiftDetail(lift);
      toast("PRs saved","cyan");
    });
  });
}

// Auto-update per-rep PRs when a set is logged
function updateRepPRsFromSet(set){
  const all = getRepPRs();
  if(!all[set.name]) all[set.name] = {};
  REP_RANGES.forEach(r => {
    if(set.reps >= r){
      const cur = all[set.name][String(r)];
      if(!cur || set.weight > cur.val){
        all[set.name][String(r)] = { val: set.weight, date: todayKey() };
        toast(`PR! ${set.name} ${r}RM = ${set.weight}${unit()}`, "cyan");
      }
    }
  });
  save();
}

// Hook into existing fitness render to use new lift list

// =================================================================
// PLAN — Weekly workout planner
// =================================================================
const WORKOUT_TYPES = [
  // Body parts
  "Legs", "Upper Body", "Lower Body", "Push", "Pull", "Full Body",
  "Arms", "Shoulders", "Back", "Chest", "Glutes", "Core",
  // Activities
  "CrossFit / WOD", "Olympic Lifting", "Powerlifting",
  "Running", "Cycling", "Swimming", "Rowing",
  "Pilates", "Yoga", "Barre", "HIIT",
  // Recovery
  "Mobility", "Stretching", "Active Recovery", "Rest day"
];

function getPlan(){ if(!state.plan) state.plan = {}; return state.plan; }
function weekKey(date){
  // ISO week key: YYYY-W##
  const d = new Date(date);
  d.setHours(0,0,0,0);
  d.setDate(d.getDate() + 4 - (d.getDay()||7)); // Thursday of week
  const y0 = new Date(d.getFullYear(),0,1);
  const w = Math.ceil(((d - y0) / 86400000 + 1)/7);
  return `${d.getFullYear()}-W${String(w).padStart(2,"0")}`;
}
function weekStart(date){
  // Sunday-start (user preference — applies to every week strip/list)
  const d = new Date(date);
  d.setHours(0,0,0,0);
  d.setDate(d.getDate() - d.getDay());
  return d;
}

// 12-hour time for display ("05:30" -> "5:30 AM"); inputs stay type=time
function fmtTime12(hm){
  if(!hm || typeof hm !== "string" || !hm.includes(":")) return hm || "";
  const [h, m] = hm.split(":").map(n => parseInt(n, 10));
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ap}`;
}


// =================================================================
// PWA — Service worker registration + install-to-home-screen helper
// =================================================================
if("serviceWorker" in navigator && !DEMO){
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/tracker/sw.js").catch(() => {});
  });
}

// Capture install prompt (Android Chrome) for in-app install button
let _deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  _deferredInstallPrompt = e;
  const btn = document.getElementById("pwaInstallBtn");
  if(btn) btn.style.display = "inline-flex";
});

// iOS detection (no beforeinstallprompt support)
function isIOS(){
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
}
function isStandalone(){
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

onReady(() => {
  const btn = document.getElementById("pwaInstallBtn");
  if(!btn) return;
  if(isStandalone()){ btn.style.display = "none"; return; }
  // Always show the button (will give iOS instructions on tap)
  btn.style.display = "inline-flex";
  btn.addEventListener("click", async () => {
    if(_deferredInstallPrompt){
      _deferredInstallPrompt.prompt();
      const { outcome } = await _deferredInstallPrompt.userChoice;
      if(outcome === "accepted") toast("Installed! Find icon on home screen","cyan");
      _deferredInstallPrompt = null;
      return;
    }
    if(isIOS()){
      openModal("Install BERMO Tracker", `
        <p style="font-size:13px;line-height:1.7;color:#444">On iPhone Safari:</p>
        <ol style="font-size:13px;line-height:1.8;color:#444;padding-left:18px;margin:8px 0">
          <li>Tap the <b>Share</b> button (square with arrow up) at the bottom of Safari</li>
          <li>Scroll and tap <b>Add to Home Screen</b></li>
          <li>Tap <b>Add</b> in the top right</li>
        </ol>
        <p style="font-size:12px;color:#888;margin:6px 0 0">The tracker will install with its own icon and launch full-screen, no browser bar.</p>
        <div class="modal-foot"><button class="btn btn-cyan" data-close>Got it</button></div>
      `, (root) => {
        root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
      });
      return;
    }
    openModal("Install BERMO Tracker", `
      <p style="font-size:13px;line-height:1.7;color:#444">Look for an <b>Install</b> icon in your browser address bar (Chrome / Edge / Brave / Samsung) or use the browser menu → "Install app" / "Add to home screen".</p>
      <div class="modal-foot"><button class="btn btn-cyan" data-close>OK</button></div>
    `, (root) => {
      root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    });
  });
});


// =================================================================
// DETAIL OVERLAY — drill-down for dashboard cards (D/W/M/90D/Y)
// =================================================================
let detailMetric = "calories";
let detailScale = "7d";
let _detailChart = null;

const METRICS = {
  calories: {
    eyebrow: "Calories",
    title: "Calories Eaten",
    color: ("" + TC.acc + ""),
    unitLbl: "kcal",
    valueFor: (k) => totalsFor(k).cal,
    goalFor: () => state.goals.cal,
    todaySub: () => `${totalsFor(todayKey()).cal} of ${state.goals.cal} kcal goal`,
  },
  protein: {
    eyebrow: "Protein", title: "Protein Intake", color: ("" + TC.acc + ""), unitLbl: "g",
    valueFor: (k) => totalsFor(k).p, goalFor: () => state.goals.protein,
    todaySub: () => `${totalsFor(todayKey()).p}g of ${state.goals.protein}g goal`,
  },
  carbs: {
    eyebrow: "Carbs", title: "Carbohydrates", color: ("" + TC.acc + ""), unitLbl: "g",
    valueFor: (k) => totalsFor(k).c, goalFor: () => state.goals.carbs,
    todaySub: () => `${totalsFor(todayKey()).c}g of ${state.goals.carbs}g goal`,
  },
  fat: {
    eyebrow: "Fat", title: "Fat Intake", color: ("" + TC.acc + ""), unitLbl: "g",
    valueFor: (k) => totalsFor(k).f, goalFor: () => state.goals.fat,
    todaySub: () => `${totalsFor(todayKey()).f}g of ${state.goals.fat}g goal`,
  },
  water: {
    eyebrow: "Water", title: "Water Intake", color: ("" + TC.acc3 + ""), unitLbl: "oz",
    valueFor: (k) => (state.days[k] && state.days[k].water) || 0,
    goalFor: () => state.goals.water,
    todaySub: () => `${(state.days[todayKey()]||{}).water||0} of ${state.goals.water} oz goal`,
  },
  move: {
    eyebrow: "Activity · Move", title: "Calories Burned", color: "#ff453a", unitLbl: "cal",
    valueFor: (k) => (state.days[k] && state.days[k].activity && state.days[k].activity.move) || 0,
    goalFor: () => (state.activityGoals && state.activityGoals.move) || 800,
    todaySub: () => `${Math.round((dayObj(todayKey()).activity||{move:0}).move)} of ${(state.activityGoals||{move:800}).move} cal`,
  },
  exercise: {
    eyebrow: "Activity · Exercise", title: "Exercise Minutes", color: ("" + TC.acc + ""), unitLbl: "min",
    valueFor: (k) => (state.days[k] && state.days[k].activity && state.days[k].activity.exercise) || 0,
    goalFor: () => (state.activityGoals && state.activityGoals.exercise) || 60,
    todaySub: () => `${Math.round((dayObj(todayKey()).activity||{exercise:0}).exercise)} of ${(state.activityGoals||{exercise:60}).exercise} min`,
  },
  stand: {
    eyebrow: "Activity · Stand", title: "Stand Hours", color: ("" + TC.acc + ""), unitLbl: "hrs",
    valueFor: (k) => (state.days[k] && state.days[k].activity && state.days[k].activity.stand) || 0,
    goalFor: () => (state.activityGoals && state.activityGoals.stand) || 16,
    todaySub: () => `${Math.round((dayObj(todayKey()).activity||{stand:0}).stand)} of ${(state.activityGoals||{stand:16}).stand} hrs`,
  },
  weight: {
    eyebrow: "Body weight", title: "Weight Trend", color: ("" + TC.acc + ""), unitLbl: () => unit(),
    valueFor: (k) => {
      // Find last weight on or before this date
      const ws = state.weights || [];
      let last = null;
      ws.forEach(w => { if(w.date <= k && (!last || w.date > last.date)) last = w; });
      return last ? last.val : null;
    },
    goalFor: () => state.goals.weight || 0,
    todaySub: () => {
      const ws = state.weights || [];
      const last = ws[ws.length-1];
      return last ? `${last.val} ${unit()} as of ${fmtDate(last.date)}` : "No weigh-in yet";
    },
  },
  sleep: {
    eyebrow: "Sleep", title: "Sleep Hours", color: "#a78bfa", unitLbl: "hrs",
    valueFor: (k) => (state.days[k] && state.days[k].checkin && state.days[k].checkin.sleep) || null,
    goalFor: () => 7,
    todaySub: () => {
      const c = (state.days[todayKey()]||{}).checkin;
      return c && c.sleep ? `${c.sleep} hrs last night` : "No sleep logged";
    },
  },
};

function openDetail(metric){
  detailRefDate = new Date();   // always open on today
  detailMetric = metric;
  detailScale = "7d";
  document.getElementById("detailOverlay").classList.add("open");
  document.body.style.overflow = "hidden";
  document.querySelectorAll(".ds-btn").forEach(b => b.classList.toggle("on", b.dataset.scale === "7d"));
  // Re-label the inline + Log button per metric so the user knows what it does
  const logBtn = document.getElementById("detailLogBtn");
  if(logBtn){
    const map = {
      move: "+ Log activity",
      exercise: "+ Log activity",
      stand: "+ Log activity",
      nutrition: "+ Log food",
      water: "+ Log water",
      weight: "+ Weigh in",
      sleep: "+ Check-in",
      hr: "+ Check-in",
    };
    logBtn.textContent = map[metric] || "+ Log";
  }
  renderDetailView();
}
function _detailLogAction(){
  const m = detailMetric;
  if(m === "move" || m === "exercise" || m === "stand"){
    if(typeof openActivityLogModal === "function") openActivityLogModal();
  } else if(m === "nutrition"){
    const h = new Date().getHours();
    const meal = h < 10 ? "breakfast" : h < 14 ? "lunch" : h < 18 ? "snacks" : "dinner";
    if(typeof openFoodModal === "function") openFoodModal(meal);
  } else if(m === "water"){
    if(typeof addWater === "function"){ addWater(8); toast("+8 oz water","cyan"); renderAll(); }
  } else if(m === "weight"){
    if(typeof openWeighInModal === "function") openWeighInModal();
  } else if(typeof openCheckinModal === "function"){
    openCheckinModal();
  }
}
onReady(() => {
  const logBtn = document.getElementById("detailLogBtn");
  if(logBtn) logBtn.addEventListener("click", _detailLogAction);
});
function closeDetail(){
  document.getElementById("detailOverlay").classList.remove("open");
  document.body.style.overflow = "";
}

function scaleDays(scale){
  return scale === "1d" ? 1 : scale === "7d" ? 7 : scale === "30d" ? 30 : scale === "90d" ? 90 : 365;
}

function collectSeries(metric, scale){
  const m = METRICS[metric];
  const n = scaleDays(scale);
  const series = [];
  for(let i = n-1; i >= 0; i--){
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = todayKey(d);
    series.push({ date:k, val: m.valueFor(k) });
  }
  return series;
}

function renderDetailViewBase(){
  const m = METRICS[detailMetric];
  if(!m) return;
  document.getElementById("detailEyebrow").textContent = m.eyebrow;
  document.getElementById("detailTitle").textContent = m.title;

  const today = m.valueFor(todayKey());
  const unitStr = typeof m.unitLbl === "function" ? m.unitLbl() : m.unitLbl;
  document.getElementById("dcNum").innerHTML = `${today != null && today !== 0 ? Math.round(today*10)/10 : (today === 0 ? "0" : "—")}<i>${unitStr}</i>`;
  document.getElementById("dcSub").textContent = m.todaySub();

  const series = collectSeries(detailMetric, detailScale);
  const goal = m.goalFor();
  const known = series.filter(s => s.val != null && s.val > 0);
  const total = known.reduce((a,b)=>a+b.val,0);
  const avg = known.length ? total/known.length : 0;
  const best = known.length ? Math.max(...known.map(s => s.val)) : 0;
  const worst = known.length ? Math.min(...known.map(s => s.val)) : 0;
  const daysHit = goal ? known.filter(s => s.val >= goal*0.9).length : 0;
  const hitPct = known.length ? Math.round(daysHit/known.length*100) : 0;

  const fmt = (v) => v == null ? "—" : (Math.round(v*10)/10).toString();
  let statsCells = `
    <div class="dst-cell"><div class="dst-lbl">Average</div><div class="dst-val">${fmt(avg)}<i>${unitStr}</i></div></div>
    <div class="dst-cell"><div class="dst-lbl">Total</div><div class="dst-val">${fmt(total)}<i>${unitStr}</i></div></div>
    <div class="dst-cell"><div class="dst-lbl">Best day</div><div class="dst-val">${fmt(best)}<i>${unitStr}</i></div></div>
    <div class="dst-cell"><div class="dst-lbl">Logged</div><div class="dst-val">${known.length}<i>/ ${series.length} days</i></div></div>
  `;
  if(goal && known.length){
    statsCells += `<div class="dst-cell dst-wide"><div class="dst-lbl">Goal hit rate (>= 90%)</div><div class="dst-val">${hitPct}%<i>${daysHit}/${known.length} days</i></div><div class="dst-bar"><span style="width:${hitPct}%;background:${m.color}"></span></div></div>`;
  }
  document.getElementById("detailStats").innerHTML = statsCells;

  // Recent list (last 14 entries with values)
  const recent = series.slice().reverse().slice(0, 14);
  document.getElementById("detailList").innerHTML = recent.map(s => `
    <li class="dlist-row">
      <span class="dl-d">${fmtDate(s.date)}</span>
      <span class="dl-v">${s.val == null ? "—" : (Math.round(s.val*10)/10) + " " + unitStr}</span>
      ${goal && s.val != null ? (s.val >= goal*0.9 ? `<span class="dl-tag good">on track</span>` : (s.val > goal ? `<span class="dl-tag over">over</span>` : `<span class="dl-tag under">under</span>`)) : ""}
    </li>
  `).join("") || `<li class="dlist-empty">No data for this range yet.</li>`;

  drawDetailChart(series, goal, m.color, unitStr);
}

function drawDetailChart(series, goal, color, unitStr){
  const ctx = document.getElementById("detailChart").getContext("2d");
  if(_detailChart) _detailChart.destroy();
  const labels = series.map(s => {
    const d = new Date(s.date+"T00:00:00");
    if(series.length <= 7) return d.toLocaleDateString(undefined,{weekday:"short"});
    if(series.length <= 31) return d.toLocaleDateString(undefined,{day:"numeric"});
    return d.toLocaleDateString(undefined,{month:"short",day:"numeric"});
  });
  const data = series.map(s => s.val == null ? null : s.val);
  const datasets = [{
    label: "Value",
    data,
    backgroundColor: color,
    borderColor: color,
    borderRadius: 4,
    maxBarThickness: 26,
    spanGaps: false,
  }];
  if(goal){
    datasets.push({
      type: "line",
      data: labels.map(() => goal),
      borderColor: "#666",
      borderWidth: 1.5,
      borderDash: [4,4],
      pointRadius: 0,
      label: "Goal"
    });
  }
  _detailChart = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend:{display:false},
        tooltip:{callbacks:{label:(c)=>`${c.parsed.y} ${unitStr}`}}
      },
      scales: {
        y: { beginAtZero: true, grid:{color:"rgba(255,255,255,.06)"}, ticks:{color:("" + TC.txt2 + ""),font:{size:10}}},
        x: { grid:{display:false}, ticks:{color:("" + TC.txt2 + ""),font:{size:10},maxRotation:0,autoSkip:true,autoSkipPadding:8}}
      }
    }
  });
}

// ---- Wire up ----
onReady(() => {
  const back = document.getElementById("detailBack");
  if(back) back.addEventListener("click", closeDetail);
  const close = document.getElementById("detailClose");
  if(close) close.addEventListener("click", closeDetail);
  document.querySelectorAll(".ds-btn").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".ds-btn").forEach(x => x.classList.toggle("on", x === b));
    detailScale = b.dataset.scale;
    renderDetailView();
  }));
  document.addEventListener("keydown", (e) => {
    if(e.key === "Escape" && document.getElementById("detailOverlay").classList.contains("open")) closeDetail();
  });

  // Make dashboard cards open detail
  setTimeout(() => {
    // Calorie ring -> calories
    const calRing = document.getElementById("calRing");
    if(calRing){
      const card = calRing.closest(".card");
      if(card){
        // Remove any prior tab-jump handler by replacing the listener model with a simple one
        card.replaceWith(card.cloneNode(true));
      }
    }
  }, 100);

  // Use event delegation so we don't fight the existing handlers
  document.addEventListener("click", (e) => {
    const calRing = e.target.closest("#calRing");
    if(calRing){ openDetail("calories"); return; }
    // Activity rings card -> open with picker
    const ringsC = e.target.closest(".card");
    if(ringsC && ringsC.querySelector && ringsC.querySelector("#rings3")){
      // Show a small picker via metric tabs at top of detail
      openActivityDetail();
      return;
    }
    // Macro rows on dashboard
    const pBar = e.target.closest("#pBar"), cBar = e.target.closest("#cBar"), fBar = e.target.closest("#fBar");
    if(pBar){ openDetail("protein"); return; }
    if(cBar){ openDetail("carbs"); return; }
    if(fBar){ openDetail("fat"); return; }
    // Water card on dashboard
    const water = e.target.closest("#waterGrid");
    if(water){ openDetail("water"); return; }
  }, true);
});

function openActivityDetail(){
  // Quick chooser then open detail
  openModal("Activity detail", `
    <p style="font-size:12px;color:#666;margin:0 0 8px">Which ring?</p>
    <div class="form-grid" style="grid-template-columns:repeat(3,1fr);gap:8px">
      <button class="btn btn-pink" data-am="move" style="padding:14px;justify-content:center">🔴 Move</button>
      <button class="btn btn-lime" data-am="exercise" style="padding:14px;justify-content:center">🟢 Exercise</button>
      <button class="btn btn-cyan" data-am="stand" style="padding:14px;justify-content:center">🔵 Stand</button>
    </div>
    <div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button></div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    root.querySelectorAll("[data-am]").forEach(b => b.addEventListener("click", () => {
      closeModal();
      openDetail(b.dataset.am);
    }));
  });
}


// =================================================================
// DETAIL OVERLAY — date navigation (overrides earlier basic version)
// =================================================================
let detailRefDate = new Date();

function _addDays(d, n){ const x = new Date(d); x.setDate(x.getDate()+n); return x; }
function _weekStart(d){ const x = new Date(d); x.setHours(0,0,0,0); x.setDate(x.getDate() - x.getDay()); return x; }
function _monthStart(d){ return new Date(d.getFullYear(), d.getMonth(), 1); }
function _monthEnd(d){ return new Date(d.getFullYear(), d.getMonth()+1, 0); }

function getDetailRange(scale, ref){
  if(scale === "1d")   return [new Date(ref), new Date(ref)];
  if(scale === "7d")   return [_weekStart(ref), _addDays(_weekStart(ref), 6)];
  if(scale === "30d")  return [_monthStart(ref), _monthEnd(ref)];
  if(scale === "90d")  return [_addDays(ref, -89), new Date(ref)];
  if(scale === "365d") return [new Date(ref.getFullYear(), 0, 1), new Date(ref.getFullYear(), 11, 31)];
  return [new Date(ref), new Date(ref)];
}

function shiftRefDate(scale, dir){
  const d = new Date(detailRefDate);
  if(scale === "1d")   d.setDate(d.getDate() + dir);
  if(scale === "7d")   d.setDate(d.getDate() + 7*dir);
  if(scale === "30d")  d.setMonth(d.getMonth() + dir);
  if(scale === "90d")  d.setDate(d.getDate() + 90*dir);
  if(scale === "365d") d.setFullYear(d.getFullYear() + dir);
  detailRefDate = d;
}

function rangeLabel(scale, ref){
  const [s, e] = getDetailRange(scale, ref);
  if(scale === "1d")   return ref.toLocaleDateString(undefined, {weekday:"long", month:"short", day:"numeric", year:"numeric"});
  if(scale === "7d")   return `${s.toLocaleDateString(undefined,{month:"short",day:"numeric"})} – ${e.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}`;
  if(scale === "30d")  return ref.toLocaleDateString(undefined,{month:"long",year:"numeric"});
  if(scale === "90d")  return `${s.toLocaleDateString(undefined,{month:"short",day:"numeric"})} – ${e.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}`;
  if(scale === "365d") return ref.getFullYear().toString();
  return "";
}

function collectSeriesForRange(metric, scale, ref){
  const m = METRICS[metric];
  const [start, end] = getDetailRange(scale, ref);

  // YEAR view: aggregate by month (12 bars instead of 365)
  if(scale === "365d"){
    const months = [];
    for(let i = 0; i < 12; i++){
      const ms = new Date(ref.getFullYear(), i, 1);
      const me = new Date(ref.getFullYear(), i+1, 0);
      let sum = 0, count = 0;
      let cur = new Date(ms);
      while(cur <= me){
        const v = m.valueFor(todayKey(cur));
        if(v != null && v > 0){ sum += v; count++; }
        cur.setDate(cur.getDate()+1);
      }
      // For weight metric, store last known value per month rather than average
      let val = count ? sum/count : null;
      if(metric === "weight"){
        // last weight in or before this month
        const ws = (state.weights||[]).filter(w => w.date <= todayKey(me));
        val = ws.length ? ws[ws.length-1].val : null;
      }
      months.push({ date: todayKey(ms), label: ms.toLocaleDateString(undefined,{month:"short"}), val });
    }
    return { mode:"month", series: months };
  }

  // Otherwise, day-level bars
  const out = [];
  let cur = new Date(start);
  while(cur <= end){
    const k = todayKey(cur);
    out.push({ date:k, label:null, val: m.valueFor(k) });
    cur.setDate(cur.getDate()+1);
  }
  return { mode:"day", series: out };
}

// Override the earlier render function with date-aware version
renderDetailView = function(){
  const m = METRICS[detailMetric];
  if(!m) return;
  document.getElementById("detailEyebrow").textContent = m.eyebrow;
  document.getElementById("detailTitle").textContent = m.title;

  // Range label + nav
  document.getElementById("detailNavLabel").textContent = rangeLabel(detailScale, detailRefDate);
  document.getElementById("detailDatePicker").value = todayKey(detailRefDate);

  // Today's value (always today, regardless of refDate, for the big number)
  const todayVal = m.valueFor(todayKey());
  const unitStr = typeof m.unitLbl === "function" ? m.unitLbl() : m.unitLbl;
  document.getElementById("dcNum").innerHTML = `${todayVal != null && todayVal !== 0 ? Math.round(todayVal*10)/10 : (todayVal === 0 ? "0" : "—")}<i>${unitStr}</i>`;
  document.getElementById("dcSub").textContent = m.todaySub();

  // Series for selected range
  const { mode, series } = collectSeriesForRange(detailMetric, detailScale, detailRefDate);
  const goal = m.goalFor();
  const known = series.filter(s => s.val != null && s.val > 0);
  const total = known.reduce((a,b)=>a+b.val,0);
  const avg = known.length ? total/known.length : 0;
  const best = known.length ? Math.max(...known.map(s => s.val)) : 0;
  const daysHit = goal ? known.filter(s => s.val >= goal*0.9).length : 0;
  const hitPct = known.length ? Math.round(daysHit/known.length*100) : 0;

  const fmt = (v) => v == null ? "—" : (Math.round(v*10)/10).toString();

  // Stats vary by scale
  let statsCells = "";
  if(detailScale === "1d"){
    const v = series[0] ? series[0].val : null;
    statsCells = `
      <div class="dst-cell"><div class="dst-lbl">This day</div><div class="dst-val">${fmt(v)}<i>${unitStr}</i></div></div>
      <div class="dst-cell"><div class="dst-lbl">Goal</div><div class="dst-val">${goal||"—"}<i>${goal?unitStr:""}</i></div></div>
      <div class="dst-cell"><div class="dst-lbl">% of goal</div><div class="dst-val">${(v && goal) ? Math.round(v/goal*100) : "—"}<i>%</i></div></div>
      <div class="dst-cell"><div class="dst-lbl">Status</div><div class="dst-val" style="font-size:14px">${v == null ? "Not logged" : (v >= goal*0.9 ? "On track" : (v > goal ? "Over goal" : "Below goal"))}</div></div>
    `;
  } else {
    statsCells = `
      <div class="dst-cell"><div class="dst-lbl">${mode==="month" ? "Avg / day" : "Average"}</div><div class="dst-val">${fmt(avg)}<i>${unitStr}</i></div></div>
      <div class="dst-cell"><div class="dst-lbl">${mode==="month" ? "Total" : "Total"}</div><div class="dst-val">${fmt(total)}<i>${unitStr}</i></div></div>
      <div class="dst-cell"><div class="dst-lbl">Best</div><div class="dst-val">${fmt(best)}<i>${unitStr}</i></div></div>
      <div class="dst-cell"><div class="dst-lbl">Logged</div><div class="dst-val">${known.length}<i>/ ${series.length} ${mode==="month"?"months":"days"}</i></div></div>
    `;
    if(goal && known.length){
      statsCells += `<div class="dst-cell dst-wide"><div class="dst-lbl">Goal hit rate (>= 90%)</div><div class="dst-val">${hitPct}%<i>${daysHit}/${known.length}</i></div><div class="dst-bar"><span style="width:${hitPct}%;background:${m.color}"></span></div></div>`;
    }
  }
  document.getElementById("detailStats").innerHTML = statsCells;

  // Recent list
  const recent = series.slice().reverse().slice(0, mode==="month" ? 12 : 31);
  document.getElementById("detailList").innerHTML = recent.map(s => {
    const lbl = s.label || fmtDate(s.date);
    return `<li class="dlist-row">
      <span class="dl-d">${lbl}</span>
      <span class="dl-v">${s.val == null ? "—" : (Math.round(s.val*10)/10) + " " + unitStr}</span>
      ${goal && s.val != null ? (s.val >= goal*0.9 ? `<span class="dl-tag good">on track</span>` : (s.val > goal ? `<span class="dl-tag over">over</span>` : `<span class="dl-tag under">under</span>`)) : ""}
    </li>`;
  }).join("") || `<li class="dlist-empty">No data for this range yet.</li>`;

  drawDetailChart(series, goal, m.color, unitStr, mode);
};

drawDetailChart = function(series, goal, color, unitStr, mode){
  const ctx = document.getElementById("detailChart").getContext("2d");
  if(_detailChart) _detailChart.destroy();
  const labels = series.map(s => {
    if(s.label) return s.label;
    const d = new Date(s.date+"T00:00:00");
    if(series.length <= 7)  return d.toLocaleDateString(undefined,{weekday:"short"});
    if(series.length <= 31) return d.toLocaleDateString(undefined,{day:"numeric"});
    return d.toLocaleDateString(undefined,{month:"short",day:"numeric"});
  });
  const data = series.map(s => s.val == null ? null : s.val);
  const datasets = [{
    data,
    backgroundColor: color,
    borderColor: color,
    borderRadius: 4,
    maxBarThickness: 26,
    spanGaps: false,
  }];
  if(goal){
    datasets.push({
      type: "line",
      data: labels.map(() => goal),
      borderColor: "#666",
      borderWidth: 1.5,
      borderDash: [4,4],
      pointRadius: 0,
    });
  }
  _detailChart = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend:{display:false},
        tooltip:{callbacks:{label:(c)=>`${c.parsed.y} ${unitStr}`}}
      },
      scales: {
        y: { beginAtZero: true, grid:{color:"rgba(255,255,255,.06)"}, ticks:{color:("" + TC.txt2 + ""),font:{size:10}}},
        x: { grid:{display:false}, ticks:{color:("" + TC.txt2 + ""),font:{size:10},maxRotation:0,autoSkip:true,autoSkipPadding:8}}
      }
    }
  });
};

// Override openDetail to reset refDate to today
// Update scale-button click handler so it preserves refDate
onReady(() => {
  document.querySelectorAll(".ds-btn").forEach(b => {
    // remove old listener by cloning
    const nb = b.cloneNode(true);
    b.parentNode.replaceChild(nb, b);
    nb.addEventListener("click", () => {
      document.querySelectorAll(".ds-btn").forEach(x => x.classList.toggle("on", x === nb));
      detailScale = nb.dataset.scale;
      renderDetailView();
    });
  });

  // Prev / Next arrows
  const prev = document.getElementById("detailPrev");
  const next = document.getElementById("detailNext");
  if(prev) prev.addEventListener("click", () => { shiftRefDate(detailScale, -1); renderDetailView(); });
  if(next) next.addEventListener("click", () => { shiftRefDate(detailScale,  1); renderDetailView(); });

  // Date label opens picker
  const lbl = document.getElementById("detailNavLabel");
  const picker = document.getElementById("detailDatePicker");
  if(lbl && picker){
    lbl.addEventListener("click", () => {
      picker.style.display = "block";
      picker.focus();
      try { picker.showPicker(); } catch(e){ _report("caught", e); }
    });
    picker.addEventListener("change", () => {
      const v = picker.value;
      if(!v) return;
      detailRefDate = new Date(v + "T00:00:00");
      renderDetailView();
      picker.style.display = "none";
    });
    picker.addEventListener("blur", () => { picker.style.display = "none"; });
  }
});


// =================================================================
// DASHBOARD HUBS — 4-ring activity, hub renders, click-to-drill
// =================================================================

// Override drawActivityRings to draw 4 rings (Move/Exercise/Stand/Nutrition)
// using brand colors (distinct from Apple's red/green/cyan)
drawActivityRings = function(){
  const canvas = document.getElementById("rings3");
  if(!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  const cx = w/2, cy = h/2;
  const a = getActivityForDay(currentDate);
  const g = getActivityGoals();

  // Nutrition ring: % of calorie goal eaten today (capped 1.0 for ring)
  const t = totalsFor(currentDate);
  const calVal = t.cal;
  const calGoal = state.goals.cal || 2200;

  // BERMO ring: gradient stroke + thick + segmented dots at the head
  const rings = [
    { c1:("" + TC.acc + ""), c2:("" + TC.acc2 + ""), track:("rgba(" + TC.accRgb + ",.10)"), val:a.move,     goal:g.move,     r:80, lw:16 },
    { c1:("" + TC.acc + ""), c2:("" + TC.acc3 + ""), track:("rgba(" + TC.accRgb + ",.10)"),  val:a.exercise, goal:g.exercise, r:60, lw:16 },
    { c1:("" + TC.acc + ""), c2:("" + TC.accPale + ""), track:("rgba(" + TC.accRgb + ",.10)"),  val:a.stand,    goal:g.stand,    r:40, lw:16 },
    { c1:("" + TC.acc2 + ""), c2:("" + TC.txt2 + ""), track:("rgba(" + TC.acc2Rgb + ",.10)"), val:calVal,     goal:calGoal,    r:20, lw:16 },
  ];
  rings.forEach(ring => {
    // Track
    ctx.beginPath();
    ctx.lineWidth = ring.lw;
    ctx.lineCap = "butt";
    ctx.strokeStyle = ring.track;
    ctx.arc(cx, cy, ring.r, 0, Math.PI*2);
    ctx.stroke();
    const pct = Math.min(1, ring.val / Math.max(1, ring.goal));
    if(pct > 0){
      // Gradient sweep
      const grad = ctx.createLinearGradient(cx-ring.r, cy-ring.r, cx+ring.r, cy+ring.r);
      grad.addColorStop(0, ring.c1);
      grad.addColorStop(1, ring.c2);
      ctx.beginPath();
      ctx.strokeStyle = grad;
      ctx.lineCap = "butt";
      ctx.arc(cx, cy, ring.r, -Math.PI/2, -Math.PI/2 + pct * Math.PI*2);
      ctx.stroke();
      // Head dot — distinctive "bead" at progress tip
      const tipAngle = -Math.PI/2 + pct * Math.PI*2;
      const tipX = cx + Math.cos(tipAngle) * ring.r;
      const tipY = cy + Math.sin(tipAngle) * ring.r;
      ctx.beginPath();
      ctx.fillStyle = ring.c1;
      ctx.arc(tipX, tipY, ring.lw*0.55, 0, Math.PI*2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = "#fff";
      ctx.arc(tipX, tipY, ring.lw*0.18, 0, Math.PI*2);
      ctx.fill();
    }
    // Tick marks at quarters for the unique BERMO look
    for(let q = 0; q < 4; q++){
      const ang = -Math.PI/2 + q * Math.PI/2;
      const x1 = cx + Math.cos(ang) * (ring.r - ring.lw/2 - 1);
      const y1 = cy + Math.sin(ang) * (ring.r - ring.lw/2 - 1);
      const x2 = cx + Math.cos(ang) * (ring.r + ring.lw/2 + 1);
      const y2 = cy + Math.sin(ang) * (ring.r + ring.lw/2 + 1);
      ctx.strokeStyle = "rgba(255,255,255,.35)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
    }
  });

  const setText = (id, txt) => { const el = document.getElementById(id); if(el) el.textContent = txt; };
  setText("r3Move", `${Math.round(a.move)}/${g.move}`);
  setText("r3Ex",   `${Math.round(a.exercise)}/${g.exercise}`);
  setText("r3St",   `${Math.round(a.stand)}/${g.stand}`);
  setText("r3Nut",  `${calVal}/${calGoal}`);

  // 7-day strip (mini 4-bar stacks)
  const wk = document.getElementById("rings3Week");
  if(wk){
    let html = "";
    for(let i=6; i>=0; i--){
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = todayKey(d);
      const da = (state.days[k] && state.days[k].activity) || { move:0, exercise:0, stand:0 };
      const dt = totalsFor(k);
      const m = Math.min(1, da.move/g.move) * 100;
      const e = Math.min(1, da.exercise/g.exercise) * 100;
      const s = Math.min(1, da.stand/g.stand) * 100;
      const n = Math.min(1, dt.cal/calGoal) * 100;
      const dayLetter = d.toLocaleDateString(undefined,{weekday:"narrow"});
      html += `<div class="rwk" title="${k}">
        <div class="rwk-stack">
          <div class="rwk-bar rwk-move"><span style="height:${m}%;background:${TC.acc}"></span></div>
          <div class="rwk-bar rwk-ex"><span style="height:${e}%;background:${TC.acc}"></span></div>
          <div class="rwk-bar rwk-st"><span style="height:${s}%;background:${TC.acc}"></span></div>
          <div class="rwk-bar rwk-nut"><span style="height:${n}%;background:${TC.acc2}"></span></div>
        </div>
        <div class="rwk-day">${dayLetter}</div>
      </div>`;
    }
    wk.innerHTML = html;
  }
};


// Hook into dashboard render

// ---- Hub click + log button wiring ----
onReady(() => {
  document.querySelectorAll(".hub").forEach(hub => {
    hub.addEventListener("click", (e) => {
      // Don't intercept the inline log button or any inputs
      if(e.target.closest(".hub-log,button,input,select,canvas,a")) return;
      const target = hub.dataset.hub;
      if(target === "activity") openActivityDetail();
      else if(target === "nutrition") jumpToTab("nutrition");
      else if(target === "fitness") jumpToTab("fitness");
      else if(target === "health" || target === "trends") jumpToTab("trends");
      else if(target === "weight") jumpToTab("body");
    });
  });
  document.querySelectorAll("[data-hub-log]").forEach(b => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const action = b.dataset.hubLog;
      if(action === "activity" && typeof openActivityLogModal === "function") openActivityLogModal();
      else if(action === "food"){
        // Open food modal (lunch by time of day)
        const h = new Date().getHours();
        const meal = h < 10 ? "breakfast" : h < 14 ? "lunch" : h < 18 ? "snacks" : "dinner";
        if(typeof openFoodModal === "function") openFoodModal(meal);
      }
      else if(action === "lift" && typeof openLiftModal === "function") openLiftModal();
      else if(action === "symptom" && typeof openSymptomModal === "function") openSymptomModal();
      else if(action === "checkin" && typeof openCheckinModal === "function") openCheckinModal();
      else if(action === "weigh" && typeof openWeighInModal === "function") openWeighInModal();
    });
  });
});


// =================================================================
// POLISH — back arrow, mobile nav, hub timestamps, reorder, PTR
// =================================================================

// ---- PER-HUB TIMESTAMPS ("Last: X ago") ----
function timeAgo(dateStr){
  if(!dateStr) return null;
  const d = new Date(dateStr+"T12:00:00");
  const today = new Date(); today.setHours(0,0,0,0);
  const diffDays = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if(diffDays === 0) return "today";
  if(diffDays === 1) return "yesterday";
  if(diffDays < 7) return `${diffDays}d ago`;
  if(diffDays < 30) return `${Math.floor(diffDays/7)}w ago`;
  return `${Math.floor(diffDays/30)}mo ago`;
}
function lastDateWith(predicate){
  const keys = Object.keys(state.days).sort().reverse();
  for(const k of keys){ if(predicate(state.days[k], k)) return k; }
  return null;
}
function applyHubTimestamps(){
  const stamps = {
    activity: lastDateWith(d => d.activity && (d.activity.move > 0 || d.activity.exercise > 0 || d.activity.stand > 0)),
    nutrition: lastDateWith(d => ["breakfast","lunch","dinner","snacks"].some(m => (d.meals||{})[m] && d.meals[m].length > 0)),
    fitness: lastDateWith(d => (d.sessions||[]).length > 0 || d.wodResult),
    health: lastDateWith(d => (d.symptoms||[]).length > 0 || d.checkin),
    weight: (state.weights || []).length ? state.weights[state.weights.length-1].date : null,
    trends: null, // derived
  };
  document.querySelectorAll(".hub").forEach(hub => {
    const h = hub.dataset.hub;
    let foot = hub.querySelector(".hub-foot .hub-stamp");
    if(!foot){
      const f = hub.querySelector(".hub-foot");
      if(!f) return;
      foot = document.createElement("span");
      foot.className = "hub-stamp";
      f.insertBefore(foot, f.firstChild);
    }
    const ago = timeAgo(stamps[h]);
    foot.textContent = ago ? `Last: ${ago}` : "";
  });
}


// ---- PULL TO REFRESH ----
function setupPTR(){
  const indicator = document.getElementById("ptrIndicator");
  const text = document.getElementById("ptrText");
  if(!indicator) return;
  let startY = 0, currentY = 0, pulling = false;
  const THRESHOLD = 70;
  const main = () => document.querySelector(".main") || document.body;

  document.addEventListener("touchstart", (e) => {
    if(window.scrollY > 0) { pulling = false; return; }
    if(document.querySelector(".modal.open, .detail-overlay.open, .fab-sheet.open")) { pulling = false; return; }
    startY = e.touches[0].clientY;
    pulling = true;
  }, { passive: true });

  document.addEventListener("touchmove", (e) => {
    if(!pulling) return;
    currentY = e.touches[0].clientY;
    const delta = currentY - startY;
    if(delta < 0){ pulling = false; indicator.classList.remove("show","ready"); return; }
    if(delta > 10){
      indicator.classList.add("show");
      indicator.style.transform = `translateY(${Math.min(delta * 0.4, 80)}px)`;
      if(delta > THRESHOLD){
        indicator.classList.add("ready");
        text.textContent = "Release to refresh";
      } else {
        indicator.classList.remove("ready");
        text.textContent = "Pull to refresh";
      }
    }
  }, { passive: true });

  document.addEventListener("touchend", () => {
    if(!pulling) return;
    const delta = currentY - startY;
    indicator.style.transform = "";
    if(delta > THRESHOLD){
      text.textContent = "Refreshing…";
      indicator.classList.add("refreshing");
      setTimeout(() => {
        if(typeof renderAll === "function") renderAll();
        text.textContent = "Refreshed";
        setTimeout(() => {
          indicator.classList.remove("show","ready","refreshing");
        }, 500);
      }, 250);
    } else {
      indicator.classList.remove("show","ready");
    }
    pulling = false;
  });
}

onReady(() => {
  applyHubTimestamps();
  setupPTR();
});


// =================================================================
// ACCOUNTABILITY PACK — Goal Contract, restart card, streak chain,
//                       quick 3-tap check-in
// =================================================================

// ---- Goal Contract ----
function getContract(){
  if(!state.contract) state.contract = {
    identity: "I am someone who shows up — even when it's hard.",
    goal: "",
    deadline: "",
    consequence: "",
    reward: ""
  };
  return state.contract;
}
function renderContract(){
  const c = getContract();
  const setText = (id, txt) => { const el = document.getElementById(id); if(el) el.textContent = txt; };
  setText("ccIdentity", c.identity || "I am someone who shows up.");
  setText("ccGoal", c.goal || "Set your goal in one sentence — what, by when.");
  setText("ccDeadline", c.deadline ? fmtDate(c.deadline) : "Not set");
  if(c.deadline){
    const days = Math.ceil((new Date(c.deadline) - new Date()) / 86400000);
    setText("ccDaysLeft", days < 0 ? "Past due" : days + " days");
  } else {
    setText("ccDaysLeft", "—");
  }
  // Streak number
  let streak = 0;
  try { streak = (typeof streakDays === "function") ? streakDays() : 0; } catch(e){ _report("caught", e); }
  setText("ccStreak", streak + " d");

  // Chain visual: 30 links, filled per logged day in last 30
  const chain = document.getElementById("ccChain");
  if(chain){
    const links = [];
    for(let i = 29; i >= 0; i--){
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = todayKey(d);
      const has = (function(){
        const dd = state.days[k]; if(!dd) return false;
        const meals = ["breakfast","lunch","dinner","snacks"].some(m => (dd.meals||{})[m] && dd.meals[m].length);
        return meals || (dd.sessions||[]).length > 0 || dd.water > 0;
      })();
      links.push(has ? "filled" : "empty");
    }
    chain.innerHTML = links.map(s => `<span class="chain-link ${s}"></span>`).join("");
    const filled = links.filter(s => s === "filled").length;
    const note = filled === 0 ? "Log anything today to start your chain"
               : filled === 30 ? "Perfect 30 — you don't break"
               : `${filled} of 30 days logged · auto-updates as you log`;
    setText("ccChainText", note);
  }
}
function openContractModal(){
  const c = getContract();
  openModal("My Contract", `
    <p style="font-size:12px;color:#666;margin:0 0 10px;line-height:1.5">Identity beats discipline. Write what you're committing to and why. The dashboard will hold you to it.</p>
    <label><span>Identity statement (start with "I am someone who...")</span>
      <textarea id="conIdentity" class="search-input" rows="2" maxlength="160" style="resize:vertical;min-height:60px">${escape(c.identity||"")}</textarea>
    </label>
    <label><span>The Goal — one sentence (what + by when)</span>
      <textarea id="conGoal" class="search-input" rows="2" maxlength="200" placeholder='e.g. "Reach 145 lb by July 4" or "Hit protein 6/7 days for 60 days"' style="resize:vertical;min-height:60px">${escape(c.goal||"")}</textarea>
    </label>
    <label><span>Deadline</span><input id="conDeadline" type="date" value="${c.deadline||""}"></label>
    <label><span>If I miss this, I will...</span>
      <input id="conCons" type="text" maxlength="120" value="${escape(c.consequence||"")}" placeholder="donate $X to a charity I hate / no wine for a month / etc.">
    </label>
    <label><span>If I hit this, I will...</span>
      <input id="conReward" type="text" maxlength="120" value="${escape(c.reward||"")}" placeholder="weekend trip / new gear / something meaningful">
    </label>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="conSave">Sign + Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    document.getElementById("conSave").addEventListener("click", () => {
      state.contract = {
        identity: document.getElementById("conIdentity").value.trim(),
        goal: document.getElementById("conGoal").value.trim(),
        deadline: document.getElementById("conDeadline").value,
        consequence: document.getElementById("conCons").value.trim(),
        reward: document.getElementById("conReward").value.trim()
      };
      save(); closeModal(); renderContract();
      toast("Contract signed","cyan");
    });
  });
}

function setupRestartActions(){
  const card = document.getElementById("restartCard");
  if(!card) return;
  const wo = document.getElementById("rsLogWorkout");
  if(wo) wo.addEventListener("click", () => {
    if(typeof openLiftModal === "function") openLiftModal();
  });
  const dis = document.getElementById("rsDismiss");
  if(dis) dis.addEventListener("click", () => {
    localStorage.setItem("bermo.tracker.restartDismissed." + todayKey(), "1");
    document.getElementById("restartCard").classList.add("hidden");
  });
}

// ---- Quick 3-tap check-in (faster than full modal) ----
function openQuickCheckin(){
  const day = dayObj(currentDate);
  if(!day.checkin) day.checkin = {};
  const c = day.checkin;
  openModal("Quick check-in (3 taps)", `
    <p style="font-size:11px;color:#888;letter-spacing:1px;text-transform:uppercase;font-weight:700;margin:0">Three Y/N questions. Done in 5 seconds.</p>
    <div class="quick-q">
      <div class="qq-text">Did you move today?<br><span>Walk, lift, anything ≥10 min</span></div>
      <div class="qq-buttons">
        <button class="qq-yes ${c.qMove===1?"on":""}" data-q="qMove" data-v="1">Yes</button>
        <button class="qq-no ${c.qMove===0?"on":""}" data-q="qMove" data-v="0">NO</button>
      </div>
    </div>
    <div class="quick-q">
      <div class="qq-text">Protein at every meal?<br><span>Goal: ${state.goals.protein}g total</span></div>
      <div class="qq-buttons">
        <button class="qq-yes ${c.qProtein===1?"on":""}" data-q="qProtein" data-v="1">Yes</button>
        <button class="qq-no ${c.qProtein===0?"on":""}" data-q="qProtein" data-v="0">NO</button>
      </div>
    </div>
    <div class="quick-q">
      <div class="qq-text">Sleep 7+ hours last night?<br><span>If no, we'll know</span></div>
      <div class="qq-buttons">
        <button class="qq-yes ${c.qSleep===1?"on":""}" data-q="qSleep" data-v="1">Yes</button>
        <button class="qq-no ${c.qSleep===0?"on":""}" data-q="qSleep" data-v="0">NO</button>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Done</button>
      <button class="btn btn-cyan" id="qcMore">+ Add details</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => { save(); closeModal(); renderAll(); toast("Check-in saved","cyan"); }));
    root.querySelectorAll("[data-q]").forEach(b => b.addEventListener("click", () => {
      const q = b.dataset.q, v = parseInt(b.dataset.v, 10);
      day.checkin[q] = v;
      // Toggle visuals
      root.querySelectorAll(`[data-q="${q}"]`).forEach(x => x.classList.toggle("on", x === b));
    }));
    document.getElementById("qcMore").addEventListener("click", () => {
      save();
      closeModal();
      if(typeof openCheckinModal === "function") setTimeout(openCheckinModal, 100);
    });
  });
}


onReady(() => {
  const e = document.getElementById("ccEditBtn");
  if(e) e.addEventListener("click", openContractModal);
  setupRestartActions();
});

// Replace the FAB "checkin" handler to use the 3-tap version
onReady(() => {
  document.querySelectorAll('[data-fab="checkin"]').forEach(b => {
    const nb = b.cloneNode(true);
    b.parentNode.replaceChild(nb, b);
    nb.addEventListener("click", () => {
      closeFAB();
      setTimeout(openQuickCheckin, 150);
    });
  });
  // Also wire the Trends "+ Daily check-in" header button to quick version
  const tr = document.getElementById("trCheckinBtn");
  if(tr){
    const nb = tr.cloneNode(true);
    tr.parentNode.replaceChild(nb, tr);
    nb.addEventListener("click", openQuickCheckin);
  }
});


// =================================================================
// FIXES — modal X, ring tap goes to page, nutrition week strip,
//          metric tabs in detail overlay, customize relocations
// =================================================================

// ---- BULLETPROOF MODAL CLOSE via event delegation ----
// Catches [data-close] clicks no matter when the element was added
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-close]");
  if(!t) return;
  // Check what's open and close the right thing
  if(document.getElementById("modal").classList.contains("open")){
    document.getElementById("modal").classList.remove("open");
  }
}, true);

// Same for FAB close
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-fab-close]");
  if(!t) return;
  const sheet = document.getElementById("fabSheet");
  if(sheet) sheet.classList.remove("open");
}, true);

// Detail overlay X
document.addEventListener("click", (e) => {
  if(e.target.closest("#detailClose,#detailBack")){
    document.getElementById("detailOverlay").classList.remove("open");
    document.body.style.overflow = "";
  }
}, true);

// ---- RING/HUB TAP → STRAIGHT TO DETAIL (no picker) ----
// Override openActivityDetail so it doesn't show a picker
openActivityDetail = function(){
  // Default to Move; tabs in the detail overlay let user switch
  openDetail("move");
};

// Make the ring canvas itself tappable (was excluded by closest(canvas))
onReady(() => {
  document.querySelectorAll(".hub").forEach(hub => {
    // Replace prior click handler with one that allows canvas/svg taps
    const newHub = hub.cloneNode(true);
    hub.parentNode.replaceChild(newHub, hub);
    newHub.addEventListener("click", (e) => {
      // Only ignore actual buttons / inputs / labels (not canvas)
      if(e.target.closest(".hub-log") || e.target.tagName === "INPUT" ||
         e.target.tagName === "SELECT" || e.target.tagName === "BUTTON" ||
         e.target.tagName === "LABEL" || e.target.tagName === "A") return;
      const target = newHub.dataset.hub;
      if(target === "activity") openDetail("move");
      else if(target === "nutrition") jumpToTab("nutrition");
      else if(target === "fitness") jumpToTab("fitness");
      else if(target === "health" || target === "trends") jumpToTab("trends");
      else if(target === "weight") jumpToTab("body");
    });
  });
  // Re-bind hub-log buttons (since we cloned the hubs)
  document.querySelectorAll("[data-hub-log]").forEach(b => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const action = b.dataset.hubLog;
      if(action === "activity" && typeof openActivityLogModal === "function") openActivityLogModal();
      else if(action === "food"){
        const h = new Date().getHours();
        const meal = h < 10 ? "breakfast" : h < 14 ? "lunch" : h < 18 ? "snacks" : "dinner";
        if(typeof openFoodModal === "function") openFoodModal(meal);
      }
      else if(action === "lift" && typeof openLiftModal === "function") openLiftModal();
      else if(action === "symptom" && typeof openSymptomModal === "function") openSymptomModal();
      else if(action === "checkin" && typeof openQuickCheckin === "function") openQuickCheckin();
      else if(action === "weigh" && typeof openWeighInModal === "function") openWeighInModal();
    });
  });
  // Re-trigger renders since we replaced hub DOM
  if(typeof renderAll === "function") setTimeout(renderAll, 50);
});

// ---- METRIC TABS in detail overlay (for activity sub-rings) ----
const RING_METRICS = ["move","exercise","stand","nutrition"];
function ensureMetricTabs(){
  const body = document.querySelector(".detail-body");
  if(!body) return;
  let tabs = document.getElementById("detailMetricTabs");
  if(!RING_METRICS.includes(detailMetric)){
    if(tabs) tabs.style.display = "none";
    return;
  }
  if(!tabs){
    tabs = document.createElement("div");
    tabs.id = "detailMetricTabs";
    tabs.className = "detail-metric-tabs";
    body.insertBefore(tabs, body.firstChild);
  }
  tabs.style.display = "flex";
  tabs.innerHTML = RING_METRICS.map(m => {
    const lbl = m === "nutrition" ? "Nutrition" : m.charAt(0).toUpperCase()+m.slice(1);
    const dotColor = m === "move" ? ("" + TC.acc + "") : m === "exercise" ? ("" + TC.acc + "") : m === "stand" ? ("" + TC.acc + "") : ("" + TC.acc2 + "");
    return `<button class="dmt ${m===detailMetric?"on":""}" data-mt="${m}"><span class="dmt-dot" style="background:${dotColor}"></span>${lbl}</button>`;
  }).join("");
  tabs.querySelectorAll("[data-mt]").forEach(b => b.addEventListener("click", () => {
    detailMetric = b.dataset.mt;
    renderDetailView();
    ensureMetricTabs();
  }));
}


// ---- BIGGER WEEK STRIP for activity (per screenshot) ----
// Hook into existing drawActivityRings to make week strip more visible
// (CSS does the visual work; just ensure it renders)

// =================================================================
// FIXES — back buttons on all pages, activity week strip with status,
//          day-click quick view, compact macros (CSS-driven)
// =================================================================

// ---- BACK BUTTON on every view header ----
function addBackButtons(){
  document.querySelectorAll(".view").forEach(view => {
    if(view.id === "view-dashboard") return;          // dashboard is "home"
    const head = view.querySelector(".view-head");
    if(!head || head.querySelector(".view-back")) return;
    const btn = document.createElement("button");
    btn.className = "view-back";
    btn.setAttribute("aria-label", "Back to dashboard");
    btn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"/></svg> <span>Home</span>`;
    btn.addEventListener("click", () => {
      const t = document.querySelector('.tab[data-tab="dashboard"], .mtab[data-tab="dashboard"]');
      if(t) t.click();
    });
    head.insertBefore(btn, head.firstChild);
  });
}
onReady(() => {
  setTimeout(addBackButtons, 100);
});

// ---- ACTIVITY WEEK STRIP — replace bars with status circles + day-click ----
// Pipeline step (extracted from a wrapper patch; composed at EOF).
function drawActivityRingsStep_DrawRingsForStrip(){
  // Override the bar-stack week strip with circle-status one
  const wk = document.getElementById("rings3Week");
  if(!wk) return;
  const g = (state.activityGoals || { move:800, exercise:60, stand:16 });
  const calGoal = state.goals.cal || 2200;
  // Get this week's plan to inline lift type per day
  const plan = state.plan || {};
  const today = new Date(); today.setHours(0,0,0,0);
  const monday = weekStart(today);
  const wkKey = (typeof weekKey === "function") ? weekKey(monday) : null;
  const wkPlan = (wkKey && plan[wkKey]) || {};
  const planNames = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

  let html = "";
  for(let i = 6; i >= 0; i--){
    const d = new Date(); d.setDate(d.getDate() - i);
    const k = todayKey(d);
    const dayObjEntry = state.days[k] || {};
    const da = (typeof getActivityForDay === "function") ? getActivityForDay(k) : (dayObjEntry.activity || { move:0, exercise:0, stand:0 });
    const t = totalsFor(k);
    let closed = 0, partial = 0;
    [
      [da.move, g.move], [da.exercise, g.exercise],
      [da.stand, g.stand], [t.cal, calGoal]
    ].forEach(([v, goal]) => {
      if(v >= goal) closed++;
      else if(v > 0) partial++;
    });
    let status = "empty", icon = "·";
    if(closed === 4){ status = "good"; icon = "✓"; }
    else if(closed >= 1){ status = "good-some"; icon = closed.toString(); }
    else if(partial > 0){ status = "low"; icon = "◐"; }
    const dayLetter = d.toLocaleDateString(undefined,{weekday:"narrow"});
    const isToday = i === 0;
    // Workout-type label for this day (logged > planned > —)
    const dIso = new Date(d); dIso.setHours(0,0,0,0);
    const planDayName = planNames[dIso.getDay()];
    const planEntry = wkPlan[planDayName];
    const sessions = dayObjEntry.sessions || [];
    let liftLabel = "—", liftCls = "";
    if(dIso > today){
      liftLabel = planEntry ? planEntry.type : "—";
      if(!planEntry) liftCls = "lift-future";
    } else if(dayObjEntry.skipped){
      liftLabel = "SKIP"; liftCls = "lift-skipped";
    } else if(sessions.length){
      const first = sessions[0];
      liftLabel = (first.lift || first.exercise || first.name || planEntry?.type || "Done").slice(0, 8);
    } else if(planEntry){
      liftLabel = planEntry.type.slice(0, 8);
    } else {
      liftCls = "lift-future";
    }
    html += `<div class="aw-day ${status} ${isToday?"today":""} ${liftCls}" data-date="${k}" data-kind="activity">
      <div class="aw-letter">${dayLetter}</div>
      <div class="aw-circle"><span>${icon}</span></div>
      <div class="aw-lift">${escape(liftLabel)}</div>
    </div>`;
  }
  wk.className = "hub-week activity-week";
  wk.innerHTML = html;
  // (Old separate lift-mini-strip removed — consolidated above)
}

// (renderLiftMiniStrip removed — dead: zero callers, CSS-hidden)


// Legacy popup handler removed — see setHubViewDate for swap-in-place behavior below.


// =================================================================
// PLANNER ENHANCEMENTS — exercises field + Today's Plan mini box
// =================================================================

// Day workout editor — used by the dashboard week list AND the planner.
// Supports multiple workouts per day (double days), a time-of-day per
// workout, and picking from Saved workouts / categories / custom names.
// Storage stays back-compat: { type, time, exercises, notes, extra:[...] }
// =================================================================
// ONE WRITE PATH FOR EVERY WORKOUT ENTRY
// Eight different places pushed straight into day.sessions, and each did
// something slightly different afterwards: Quick Set updated the 1RM
// estimate, the session logger updated rep PRs but NOT the 1RM, the brain
// dump and cardio loggers updated neither. So the same lift entered from two
// screens produced two different results. Everything goes through here now.
// day.sessions is the hub — rings, week comparison, health correlations,
// body-part trends, muscle coverage, previous-performance and PRs all read
// it — so anything that lands here is connected to everything by definition.
// =================================================================
function logSession(dateKey, row, opts){
  const o = opts || {};
  const day = dayObj(dateKey || currentDate);
  if(!day.sessions) day.sessions = [];
  const entry = Object.assign({ id: uid(), sets: 1 }, row);
  if(!entry.name) return null;
  if(entry.type !== "cardio"){
    entry.weight = Math.min(2000, Math.max(0, +entry.weight || 0));
    entry.reps   = Math.min(200,  Math.max(0, Math.round(+entry.reps || 0)));
  } else if(entry.durationMin != null){
    entry.durationMin = Math.min(600, Math.max(0, +entry.durationMin || 0));
  }
  day.sessions.push(entry);

  // PRs — both kinds, from every entry point, not just some of them.
  if(!o.skipPR && entry.type !== "cardio" && entry.weight > 0 && entry.reps > 0){
    if(entry.reps <= 10){
      const est = Math.round(entry.weight * (1 + entry.reps/30));
      const cur = state.prs[entry.name];
      if(!cur || est > cur.val){
        state.prs[entry.name] = { val: est, date: dateKey || currentDate, unit: unit() };
        if(!o.quiet) toast(`New PR: ${entry.name} ~ ${est}${unit()}`, "cyan");
      }
    }
    if(typeof updateRepPRsFromSet === "function"){
      try{ updateRepPRsFromSet(entry); }catch(e){ console.warn("rep PR", e); }
    }
  }
  // The activity rings need no call here: autoComputeActivity() derives them
  // from day.sessions every time they render, so a logged set is already in
  // the Move/Exercise numbers the moment it lands.
  save();
  return entry;
}

// Free text -> logged workout, running ON DEVICE. No AI, no credits.
// "thruster machine 3x10 at 90, kickback machine 3x12, walked 20 min"
function parseWorkoutText(text){
  const base = parseMovementText(text);
  const rows = [];
  base.movements.forEach(m => {
    if(m.cardio){
      rows.push({ name: m.name.replace(/\s*\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b/i, "").trim() || m.name,
                  type: "cardio", durationMin: m.minutes || null });
      return;
    }
    // pull "3x10", "3 x 10 @ 90", "10 reps at 45 lb" out of the name
    let name = m.name, sets = null, reps = null, weight = null;
    const combo = name.match(/(\d+)\s*[x×]\s*(\d+)(?:\s*(?:@|at)\s*(\d+(?:\.\d+)?))?/i);
    if(combo){
      sets = +combo[1]; reps = +combo[2];
      if(combo[3]) weight = +combo[3];
      name = name.replace(combo[0], "").trim();
    } else {
      const r = name.match(/(\d+)\s*reps?\b/i);
      if(r){ reps = +r[1]; name = name.replace(r[0], "").trim(); }
      const w = name.match(/(?:@|at)\s*(\d+(?:\.\d+)?)\s*(?:lbs?|kg)?\b/i);
      if(w){ weight = +w[1]; name = name.replace(w[0], "").trim(); }
    }
    // also allow a trailing scheme after an em dash
    if(!reps && m.scheme){
      const c2 = m.scheme.match(/(\d+)\s*[x×]\s*(\d+)(?:\s*(?:@|at)\s*(\d+(?:\.\d+)?))?/i);
      if(c2){ sets = +c2[1]; reps = +c2[2]; if(c2[3]) weight = +c2[3]; }
    }
    name = name.replace(/[-–—,]\s*$/, "").replace(/^\s*[-–—]/, "").trim();
    if(!name) return;
    rows.push({ name, type:"strength", sets: sets || 1, reps: reps || 0,
                weight: weight || 0, needsNumbers: !reps });
  });
  return { rows, durationMin: base.durationMin };
}

// The same "type what you did" sheet, reachable from every screen.
function openLogWorkoutText(dateKey, prefill){
  const key = dateKey || currentDate;
  openModal("Add a workout", `
    ${workoutTabsHtml("write")}
    <p class="hn-intro">Type it however you'd say it. This runs on your phone — no AI, nothing to pay for. It logs straight into the day, so the rings, your week comparison and the Health page all pick it up.</p>
    <textarea id="lwText" rows="4" class="search-input" style="resize:vertical;min-height:100px;font-size:15px;width:100%"
      placeholder="1.5 hours&#10;thruster machine 3x10 at 90, kickback machine, abductor machine inner and outer&#10;walked 20 min">${escape(prefill || "")}</textarea>
    <div class="hn-ex">Understands: <i>3x10 · at 90 · 12 reps · walked 20 min · 1.5 hours</i></div>
    <div id="lwPreview" class="hn-preview"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="lwSave" disabled>Log it</button>
    </div>
  `, (root) => {
    bindWorkoutTabs(root, "write", key);
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const ta = document.getElementById("lwText");
    const prev = document.getElementById("lwPreview");
    const btn = document.getElementById("lwSave");
    const refresh = () => {
      const p = parseWorkoutText(ta.value);
      if(!p.rows.length){
        prev.innerHTML = ta.value.trim() ? `<div class="hn-none">Nothing recognised yet — one movement per line or separated by commas.</div>` : "";
        btn.disabled = true;
        return;
      }
      prev.innerHTML = `<div class="hn-h">It read this${p.durationMin ? ` · ${p.durationMin} min total` : ""}</div>
        <div class="hn-chips">${p.rows.map(r => `<span class="hn-chip ${r.type === "cardio" ? "exp" : ""}">${escape(r.name)}${
          r.type === "cardio" ? (r.durationMin ? ` ${r.durationMin}m` : "")
          : (r.reps ? ` ${r.sets}×${r.reps}${r.weight ? ` @${r.weight}` : ""}` : "")
        }</span>`).join("")}</div>`;
      btn.disabled = false;
    };
    ta.addEventListener("input", refresh);
    refresh();
    setTimeout(() => ta.focus(), 100);

    btn.addEventListener("click", () => {
      const p = parseWorkoutText(ta.value);
      if(!p.rows.length) return;
      const lifts = p.rows.filter(r => r.type !== "cardio");
      const cardioMins = p.rows.filter(r => r.type === "cardio")
                              .reduce((n,r) => n + (r.durationMin || 0), 0);
      const perLift = lifts.length ? Math.round(Math.max(0, (p.durationMin || 0) - cardioMins) / lifts.length) : 0;
      let n = 0;
      p.rows.forEach(r => {
        const row = Object.assign({}, r);
        if(row.type !== "cardio" && perLift) row.durationMin = perLift;
        if(logSession(key, row, { quiet: true })) n++;
      });
      closeModal(); renderAll();
      toast(`Logged ${n} entr${n===1?"y":"ies"}${p.durationMin ? ` · ${p.durationMin} min` : ""}`, "cyan");
    });
  });
}

// Parse a free-typed movement box the way a person actually writes one.
// She typed:
//     1.5 hours.
//     Thruster machine, kick back machine, abductor machine inner and outer
//     and walked 20 min
// The old parser split on newlines only, so "1.5 hours." became an exercise
// and that entire second line became ONE exercise with a 70-character name.
// Now: commas split too, a duration line is pulled out as a duration, and
// "walked 20 min" is recognised as cardio with its own minutes.
const _DUR_ONLY = /^(?:about\s+|~\s*)?(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\.?$/i;
const _CARDIO_WORD = /\b(walk(?:ed|ing)?|ran|run(?:ning)?|jog(?:ged|ging)?|bike|biked|cycl(?:e|ed|ing)|row(?:ed|ing)? erg|elliptical|stair|treadmill|incline walk|swim|swam|hike[d]?|sauna|stretch(?:ed|ing)?|yoga|spin class)\b/i;
const _MIN_IN = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i;

function _toMinutes(n, unitWord){
  const v = parseFloat(n);
  if(isNaN(v)) return null;
  return /^(h|hr|hrs|hour|hours)$/i.test(unitWord) ? Math.round(v * 60) : Math.round(v);
}

function parseMovementText(text){
  const out = { movements: [], durationMin: null };
  String(text || "")
    // Split on " and " ONLY when a cardio verb follows, so
    // "abductor machine inner and outer and walked 20 min" becomes two
    // items while "inner and outer" stays in one piece.
    .replace(/\s+and\s+(?=(?:walk|ran\b|run|jog|bike|biked|cycl|rowed|elliptical|stair|treadmill|swim|swam|hike|yoga|stretch|sauna|spin)\w*)/gi, ",")
    .split(/\n|,|;|\u2022/)                       // newlines, commas, semicolons, bullets
    .map(l => l.trim().replace(/^[-•*]\s*/, "").replace(/^and\s+/i, "").replace(/\.$/, "").trim())
    .filter(Boolean)
    .forEach(line => {
      // a line that is ONLY a duration is the session length, not a movement
      const d = line.match(_DUR_ONLY);
      if(d){
        const mins = _toMinutes(d[1], d[2]);
        if(mins) out.durationMin = (out.durationMin || 0) + mins;
        return;
      }
      const parts = line.split("—");
      const name = parts[0].trim();
      const scheme = (parts[1] || "").trim();
      if(!name) return;
      const mv = { name, scheme };
      if(_CARDIO_WORD.test(name)){
        mv.cardio = true;
        const m = name.match(_MIN_IN);
        if(m) mv.minutes = _toMinutes(m[1], m[2]);
      }
      out.movements.push(mv);
    });
  return out;
}

// Turn a planned day into LOGGED sessions. She types what she did AFTER
// doing it — planning and logging were two different things and nothing
// carried across, so the day below stayed empty and she couldn't see why.
function logPlannedDay(dateKey){
  const dt = new Date(dateKey + "T12:00:00");
  const dayName = ["sun","mon","tue","wed","thu","fri","sat"][dt.getDay()];
  const wk = weekKey(weekStart(dt));
  const p = (state.plan && state.plan[wk] && state.plan[wk][dayName]) || null;
  if(!p) return 0;

  const workouts = [{ name:p.type, exercises:p.exercises || [], durationMin:p.durationMin }]
    .concat((p.extra || []).map(x => ({ name:x.name, exercises:x.exercises || [], durationMin:x.durationMin })));

  const day = dayObj(dateKey);
  if(!day.sessions) day.sessions = [];
  let added = 0;

  workouts.forEach(w => {
    const moves = w.exercises || [];
    // Split the session length across the strength movements so each one
    // carries a share, and give cardio its own stated minutes.
    const cardioMoves = moves.filter(m => m.cardio);
    const liftMoves = moves.filter(m => !m.cardio);
    const cardioMins = cardioMoves.reduce((n,m) => n + (m.minutes || 0), 0);
    const liftMins = Math.max(0, (w.durationMin || 0) - cardioMins);
    const perLift = liftMoves.length ? Math.round(liftMins / liftMoves.length) : 0;

    liftMoves.forEach(m => {
      if(day.sessions.some(x => x.name === m.name && x.fromPlan)) return;
      logSession(dateKey, {
        name: m.name, weight: 0, reps: 0, sets: 1,
        type: "strength", durationMin: perLift || undefined,
        notes: m.scheme || "", fromPlan: true, needsNumbers: true,
      }, { quiet: true });
      added++;
    });
    cardioMoves.forEach(m => {
      if(day.sessions.some(x => x.name === m.name && x.fromPlan)) return;
      logSession(dateKey, {
        name: m.name, type: "cardio",
        durationMin: m.minutes || perLift || undefined,
        fromPlan: true,
      }, { quiet: true });
      added++;
    });
    // Nothing itemised, but she said how long — log the session itself.
    if(!moves.length && w.durationMin){
      logSession(dateKey, {
        name: w.name || "Workout", type: "strength",
        weight: 0, reps: 0, sets: 1, durationMin: w.durationMin,
        fromPlan: true, needsNumbers: true,
      }, { quiet: true });
      added++;
    }
  });
  save();
  return added;
}

function openPlanDayModal(wkKey, dayName){
  // v39: superseded by the day sheet. Kept as a wrapper because several
  // screens still call it by name; it must not open a second UI.
  const days = ["sun","mon","tue","wed","thu","fri","sat"];
  let key = currentDate;
  try{
    const d = new Date(wkKey + "T12:00:00");
    if(!isNaN(d)) key = todayKey(new Date(d.getTime() + days.indexOf(dayName)*86400000));
  }catch(e){ _report("caught", e); }
  return openDaySheet(key);
}


// =================================================================
// v38 THE MEDIA ROW — one component for every list in the app.
// Her Ladder/Flex screenshots use the identical row everywhere:
// thumbnail, grey category eyebrow, bold sentence-case title, grey
// meta line, chevron. We had text-only rows and zero thumbnails.
// =================================================================
const _MG_ICON = {
  chest:     '<path d="M4 9c2-3 6-4 8-2 2-2 6-1 8 2 1 3-1 7-4 8-2 1-3 0-4-1-1 1-2 2-4 1-3-1-5-5-4-8z"/><path d="M12 7v9"/>',
  back:      '<path d="M7 4h10l2 5-4 11H9L5 9z"/><path d="M12 4v16M8 9h8"/>',
  legs:      '<path d="M8 3h8l-1 9 1 9h-3l-1-6-1 6H8l1-9z"/>',
  glutes:    '<path d="M4 11c0-4 3-6 8-6s8 2 8 6c0 5-3 8-8 8s-8-3-8-8z"/><path d="M12 5v14"/>',
  shoulders: '<path d="M3 14a9 9 0 0 1 18 0"/><path d="M7 14V9.5a5 5 0 0 1 10 0V14"/>',
  arms:      '<path d="M6 20V10a4 4 0 0 1 8 0v2h2a3 3 0 0 1 0 6h-3"/><path d="M14 12c0-2-1-3-3-3"/>',
  core:      '<rect x="7" y="4" width="10" height="16" rx="3"/><path d="M7 9.5h10M7 14.5h10M12 4v16"/>',
  cardio:    '<path d="M3 12h4l2-5 3 10 2-5h7"/>',
};
function _mgKey(name){
  const parts = (typeof partsForExercise === "function" ? partsForExercise(name) : []) || [];
  const hay = (parts.join(" ") + " " + name).toLowerCase();
  if(/chest|press|fly|push/.test(hay))            return "chest";
  if(/back|row|pull|lat|deadlift/.test(hay))      return "back";
  if(/glute|hip thrust|bridge/.test(hay))         return "glutes";
  if(/quad|hamstring|calf|leg|squat|lunge/.test(hay)) return "legs";
  if(/shoulder|delt|raise|overhead/.test(hay))    return "shoulders";
  if(/bicep|tricep|curl|extension|arm/.test(hay)) return "arms";
  if(/ab|core|plank|crunch|oblique/.test(hay))    return "core";
  if(/run|walk|bike|row erg|cardio|treadmill/.test(hay)) return "cardio";
  return "core";
}

// Option D (her pick): line art is painted teal->blue at render time via a
// CSS mask. The image file is never modified, so CC BY-SA share-alike never
// triggers. Photos she took stay photos. Anything else is the placeholder
// glyph in the same colours, so a list reads as one style.
function exTile(name, cls){
  const own = _exPhotoCache[name] || (state.exPhotos || {})[name];
  if(own) return `<div class="${cls} art-photo"><img src="${own}" alt=""></div>`;
  const line = brylArt(name);
  if(line) return `<div class="${cls} art-line"><i class="art-mask" style="--m:url('${line}')"></i></div>`;
  const g = _MG_ICON[_mgKey(name)];
  return `<div class="${cls} art-glyph"><svg viewBox="0 0 24 24" fill="none" stroke="url(#artGrad)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${g}</svg></div>`;
}

function mrowThumb(name){ return exTile(name, "mrow-thumb"); }
// eyebrow / title / meta / optional tag / chevron
function mrowHtml(o){
  return `<li class="mrow" ${o.attr || ""}>
    ${o.thumb || ""}
    <div class="mrow-main">
      ${o.eyebrow ? `<div class="mrow-eyebrow">${escape(o.eyebrow)}</div>` : ""}
      <div class="mrow-title">${escape(o.title)}${o.tag ? `<span class="mrow-tag">${escape(o.tag)}</span>` : ""}</div>
      ${o.meta ? `<div class="mrow-meta">${escape(o.meta)}</div>` : ""}
    </div>
    <span class="mrow-chev">\u203a</span>
  </li>`;
}


// =================================================================
// v39 — ONE FITNESS SCREEN
// Her spec, verbatim: "This one screen is the same for fitness page.
// There should be no other add fitness options outside this. This
// feeds all of it."
//
//   week list -> tap a day -> THE DAY SHEET
//     dropdown: activity / create new / saved  (saved autofills)
//     Save now, or fill out the rest below
//     Build workout · Start timer · Add time
//     the workout list, blank or filled; tap a lift for sets
//
//   Build workout -> full-screen picker, filter pills (lift type,
//   machine, body part, workout type), multi-select that SURVIVES
//   changing filters, photo per row, Save autofills the day sheet.
//
//   Saved -> the Strong template list.
//
// Everything else that used to add fitness now routes here.
// =================================================================

// ---- Exercise photos live in IndexedDB, not localStorage --------
// localStorage is ~5MB and save() sheds exPhotos FIRST when the quota
// blows, so a photo she took would vanish without warning. Downscaled
// to 320px on capture.
const EXPHOTO_DB = "bermo.exphotos", EXPHOTO_STORE = "photos";
let _exPhotoDB = null, _exPhotoCache = {};
function _exPhotoOpen(){
  if(_exPhotoDB) return Promise.resolve(_exPhotoDB);
  return new Promise((res, rej) => {
    let req;
    try{ req = indexedDB.open(EXPHOTO_DB, 1); }catch(e){ return rej(e); }
    req.onupgradeneeded = () => {
      const db = req.result;
      if(!db.objectStoreNames.contains(EXPHOTO_STORE)) db.createObjectStore(EXPHOTO_STORE);
    };
    req.onsuccess = () => { _exPhotoDB = req.result; res(_exPhotoDB); };
    req.onerror = () => rej(req.error);
  });
}
function exPhotoLoadAll(){
  return _exPhotoOpen().then(db => new Promise((res) => {
    const tx = db.transaction(EXPHOTO_STORE, "readonly");
    const st = tx.objectStore(EXPHOTO_STORE);
    const out = {};
    const cur = st.openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if(c){ out[c.key] = c.value; c.continue(); }
      else { _exPhotoCache = out; res(out); }
    };
    cur.onerror = () => res({});
  })).catch(() => ({}));
}
// ONE style per surface. Lists show her own photo, else line art, else the
// placeholder tile — never a mix of photos, flat drawings and line art in one
// list. The big hero may fall back to a flat drawing or a photo.
function exPhoto(name){ return _exPhotoCache[name] || (state.exPhotos || {})[name] || brylArt(name) || null; }


// ---- Facets, all derived from data we already have --------------
let _LIFT_CAT_OF = null;
function liftCatOf(name){
  if(!_LIFT_CAT_OF){
    _LIFT_CAT_OF = {};
    LIFT_CATEGORIES.forEach(c => c.lifts.forEach(l => { _LIFT_CAT_OF[l.toLowerCase()] = c.name; }));
  }
  const x = exdbGet(name);
  return _LIFT_CAT_OF[(name || "").toLowerCase()] || (x && x.c ? x.c.replace(/^./, c => c.toUpperCase()) : null);
}
function equipOf(name){
  const n = (name || "").toLowerCase();
  const rep = repdbGet(n); if(rep && rep.bw) return "Bodyweight";
  const fromDb = exdbEquip(n); if(fromDb) return fromDb;
  if(MACHINE_LIST.some(m => m.toLowerCase() === n)) return "Machine";
  if(/smith/.test(n))                               return "Smith machine";
  if(/cable|pulldown|pushdown|pull.?through/.test(n)) return "Cable";
  if(/dumbbell|\bdb\b|goblet|arnold/.test(n))       return "Dumbbell";
  if(/kettlebell|\bkb\b|swing/.test(n))             return "Kettlebell";
  if(/run|walk|jog|bike|cycle|treadmill|elliptical|stair|row erg|erg\b|ski erg|assault/.test(n)) return "Cardio";
  if(/push.?up|pull.?up|chin.?up|\bdip\b|plank|crunch|sit.?up|air squat|bodyweight|hollow|l-sit|burpee/.test(n)) return "Bodyweight";
  if(/barbell|bench press|squat|deadlift|clean|snatch|jerk|\brdl\b|thruster|shrug|row\b|press/.test(n)) return "Barbell";
  return "Other";
}
function isCardioName(name){ return equipOf(name) === "Cardio"; }
const BODY_PART_LABEL = {
  chest:"Chest", back:"Back", legs:"Legs", glutes:"Glutes",
  shoulders:"Shoulders", arms:"Arms", core:"Core",
};

// ---- The picker's filter state (module-level so it survives a
//      re-render but resets per open) ------------------------------
let _bwSel = null, _bwFilters = null, _bwDate = null, _bwOnSave = null;

function _bwFacetOptions(facet){
  const all = allLibraryExercises();
  const set = new Set();
  all.forEach(n => {
    if(facet === "lift"){ const c = liftCatOf(n); if(c) set.add(c); }
    if(facet === "equip") set.add(equipOf(n));
    if(facet === "part")  (partsForExercise(n) || []).forEach(p => set.add(BODY_PART_LABEL[p] || p));
  });
  if(facet === "type") return WORKOUT_TYPES.slice();
  return Array.from(set).sort();
}
function _bwMatches(name){
  const f = _bwFilters;
  if(f.lift  && liftCatOf(name) !== f.lift) return false;
  if(f.equip && equipOf(name)   !== f.equip) return false;
  if(f.part){
    const parts = (partsForExercise(name) || []).map(p => BODY_PART_LABEL[p] || p);
    if(!parts.includes(f.part)) return false;
  }
  if(f.type){
    // workout type is a loose bucket — match it against body parts and the name
    const t = f.type.toLowerCase();
    const hay = (name + " " + (partsForExercise(name) || []).join(" ")).toLowerCase();
    const alias = { "upper body":"chest back shoulders arms", "lower body":"legs glutes",
                    push:"chest shoulders arms", pull:"back arms", "full body":"" }[t];
    if(alias !== "" ){
      const probe = alias || t;
      if(!probe.split(" ").some(w => w && hay.includes(w))) return false;
    }
  }
  if(f.q){
    if(!name.toLowerCase().includes(f.q.toLowerCase())) return false;
  }
  return true;
}

function _bwThumb(name){ return exTile(name, "mrow-thumb"); }

function bwRender(overlay){
  const all = allLibraryExercises().filter(_bwMatches);
  const f = _bwFilters;
  const pill = (key, label) => `<button type="button" class="fpill ${f[key] ? "on" : ""}" data-facet="${key}">${escape(f[key] || label)}</button>`;
  const anyFilter = f.lift || f.equip || f.part || f.type;

  overlay.innerHTML = `
    <header class="workout-head">
      <button class="workout-back" id="bwBack" aria-label="Close"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      <div class="workout-title">
        <div class="wt-eyebrow">${_bwSel.size} selected</div>
        <div class="wt-name">Build workout</div>
      </div>
      <button class="workout-done" id="bwSave">Save</button>
    </header>
    <div class="workout-body">
      <div class="sfield">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" id="bwSearch" placeholder="Search movements" autocomplete="off" value="${escape(f.q || "")}">
      </div>
      <div class="fpills">
        ${anyFilter ? `<button type="button" class="fpill clear" id="bwClear" title="Clear filters">&times;</button>` : ""}
        ${pill("lift","Lift type")}
        ${pill("equip","Machine")}
        ${pill("part","Body part")}
        ${pill("type","Workout type")}
      </div>
      <ul class="lrows" id="bwList">
        ${all.length ? all.map(n => `
          <li class="mrow bw-row ${_bwSel.has(n) ? "sel" : ""}" data-pick="${escape(n)}">
            ${_bwThumb(n)}
            <div class="mrow-main">
              <div class="mrow-eyebrow">${escape(liftCatOf(n) || equipOf(n))}</div>
              <div class="mrow-title">${escape(n)}</div>
              <div class="mrow-meta">${escape((partsForExercise(n) || []).map(p => BODY_PART_LABEL[p] || p).join(", ") || "Movement")}</div>
            </div>
            <span class="bw-check" aria-hidden="true"></span>
          </li>`).join("")
        : `<li class="sr-empty"><div class="sr-empty-h">Nothing matches those filters</div>
             <div class="sr-empty-b">Clear one, or add it as a new movement.</div>
             ${f.q ? `<button type="button" class="btn btn-cyan btn-sm" id="bwCustom">Add “${escape(f.q)}”</button>` : ""}</li>`}
      </ul>
    </div>
    <div class="bw-foot ${_bwSel.size ? "on" : ""}">
      <button type="button" class="btn btn-cyan" id="bwSave2">Save ${_bwSel.size} exercise${_bwSel.size === 1 ? "" : "s"}</button>
    </div>`;
  bwBind(overlay);
}

function bwBind(overlay){
  const close = () => { overlay.classList.remove("open"); document.body.style.overflow = ""; };
  overlay.querySelector("#bwBack").onclick = close;

  const commit = () => {
    const picked = Array.from(_bwSel);
    close();
    if(_bwOnSave) _bwOnSave(picked);
  };
  overlay.querySelector("#bwSave").onclick = commit;
  const s2 = overlay.querySelector("#bwSave2"); if(s2) s2.onclick = commit;

  // multi-select — toggling a row must NOT re-render, or the list jumps
  overlay.querySelectorAll("[data-pick]").forEach(li => li.addEventListener("click", () => {
    const n = li.getAttribute("data-pick");
    if(_bwSel.has(n)) _bwSel.delete(n); else _bwSel.add(n);
    li.classList.toggle("sel", _bwSel.has(n));
    const hd = overlay.querySelector(".wt-eyebrow");
    if(hd) hd.textContent = `${_bwSel.size} selected`;
    const foot = overlay.querySelector(".bw-foot");
    if(foot){
      foot.classList.toggle("on", _bwSel.size > 0);
      const b = foot.querySelector("button");
      if(b) b.textContent = `Save ${_bwSel.size} exercise${_bwSel.size === 1 ? "" : "s"}`;
    }
  }));

  const search = overlay.querySelector("#bwSearch");
  if(search){
    let t = null;
    search.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        _bwFilters.q = search.value;
        bwRender(overlay);
        const s = overlay.querySelector("#bwSearch");
        if(s){ s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
      }, 220);
    });
  }

  const clear = overlay.querySelector("#bwClear");
  if(clear) clear.onclick = () => { _bwFilters = { q:_bwFilters.q }; bwRender(overlay); };

  const custom = overlay.querySelector("#bwCustom");
  if(custom) custom.onclick = () => {
    const n = (_bwFilters.q || "").trim();
    if(!n) return;
    if(!state.customExercises) state.customExercises = [];
    if(!state.customExercises.includes(n)) state.customExercises.push(n);
    _bwSel.add(n); save(); bwRender(overlay);
  };

  // facet pills open a picker sheet
  overlay.querySelectorAll("[data-facet]").forEach(b => b.addEventListener("click", () => {
    const facet = b.getAttribute("data-facet");
    const label = { lift:"Lift type", equip:"Machine", part:"Body part", type:"Workout type" }[facet];
    const opts = _bwFacetOptions(facet);
    openModal(label, `
      <ul class="lrows" id="facetList">
        <li class="mrow facet-row" data-val=""><div class="mrow-main"><div class="mrow-title">Any ${escape(label.toLowerCase())}</div></div><span class="mrow-chev">›</span></li>
        ${opts.map(o => `<li class="mrow facet-row ${_bwFilters[facet] === o ? "sel" : ""}" data-val="${escape(o)}">
          <div class="mrow-main"><div class="mrow-title">${escape(o)}</div></div><span class="mrow-chev">›</span></li>`).join("")}
      </ul>`, (root) => {
      root.querySelectorAll("[data-val]").forEach(li => li.addEventListener("click", () => {
        const v = li.getAttribute("data-val");
        _bwFilters[facet] = v || null;
        closeModal();
        bwRender(overlay);
      }));
    });
  }));
}

// entry point: opts.preselect = array of names already on the day
function openBuildWorkout(dateKey, preselect, onSave){
  _bwDate = dateKey || currentDate;
  _bwSel = new Set(preselect || []);
  _bwFilters = {};
  _bwOnSave = onSave;
  let overlay = document.getElementById("bwOverlay");
  if(!overlay){
    overlay = document.createElement("div");
    overlay.id = "bwOverlay";
    overlay.className = "workout-overlay";
    document.body.appendChild(overlay);
  }
  bwRender(overlay);
  overlay.classList.add("open");
  document.body.style.overflow = "hidden";
}

// ---- Sets / weights for one lift on the day ---------------------
// "You can also click in each lift and add your sets and weights.
//  There is a fill in and you click + to add another. Then save.
//  If cardio I can add uphill grade and speed."
// Sets already logged for this exercise on this day, whatever wrote them —
// the live session, write-it-out, brain dump. The editor MUST show these.
function _loggedSetsFor(dateKey, name){
  return ((dayObj(dateKey).sessions || []).filter(x => x.name === name)).map(x =>
    x.type === "cardio"
      ? { durationMin: x.durationMin || "", speed:"", incline:"" }
      : { reps: x.reps || "", weight: x.weight || 0 });
}
function openLiftSets(dateKey, name, after){
  const key = dateKey || currentDate;
  const ex = _dayExercises(key).find(e => e.name === name) || { name, sets:[] };
  const cardio = isCardioName(name);
  // DATA LOSS BUG (found before it shipped to her): saving here REPLACES the
  // day's rows for this exercise. If she had logged five sets in the live
  // session, the plan carried no `sets`, so this opened blank and one save
  // wiped all five. Seed from the log when the plan has nothing.
  const seeded = (ex.sets && ex.sets.length) ? ex.sets.slice() : _loggedSetsFor(key, name);
  const rows = seeded.length ? seeded
             : [cardio ? { durationMin:"", speed:"", incline:"" } : { reps:"", weight:"" }];

  const setRow = (s, i) => cardio ? `
    <div class="lset" data-i="${i}">
      <span class="lset-n">${i+1}</span>
      <label><span>Min</span><input class="lset-dur" type="number" min="0" step="any" inputmode="decimal" value="${s.durationMin ?? ""}" placeholder="30"></label>
      <label><span>Speed</span><input class="lset-spd" type="number" min="0" step="any" inputmode="decimal" value="${s.speed ?? ""}" placeholder="3.5"></label>
      <label><span>Grade %</span><input class="lset-inc" type="number" min="0" step="any" inputmode="decimal" value="${s.incline ?? ""}" placeholder="12"></label>
      <button type="button" class="lset-del" title="Remove">&times;</button>
    </div>` : `
    <div class="lset" data-i="${i}">
      <span class="lset-n">${i+1}</span>
      <label><span>Reps</span><input class="lset-reps" type="number" min="0" step="1" inputmode="numeric" value="${s.reps ?? ""}" placeholder="10"></label>
      <label><span>${unit()}</span><input class="lset-w" type="number" min="0" step="any" inputmode="decimal" value="${s.weight ?? ""}" placeholder="45"></label>
      <button type="button" class="lset-del" title="Remove">&times;</button>
    </div>`;

  openModal(name, `
    <div class="lset-list" id="lsList">${rows.map(setRow).join("")}</div>
    <button type="button" class="btn btn-ghost btn-sm" id="lsAdd" style="margin-top:10px">+ Add ${cardio ? "block" : "set"}</button>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="lsSave">Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const list = document.getElementById("lsList");
    const renumber = () => list.querySelectorAll(".lset").forEach((r, i) => {
      r.dataset.i = i; r.querySelector(".lset-n").textContent = i + 1;
    });
    const wire = (row) => row.querySelector(".lset-del").addEventListener("click", () => {
      if(list.children.length > 1) row.remove(); else
        row.querySelectorAll("input").forEach(i => i.value = "");
      renumber();
    });
    list.querySelectorAll(".lset").forEach(wire);
    document.getElementById("lsAdd").addEventListener("click", () => {
      // a new set copies the last one — that is how every lifting app does it
      const last = list.lastElementChild;
      const div = document.createElement("div");
      div.innerHTML = setRow(cardio
        ? { durationMin:(last?.querySelector(".lset-dur")||{}).value, speed:(last?.querySelector(".lset-spd")||{}).value, incline:(last?.querySelector(".lset-inc")||{}).value }
        : { reps:(last?.querySelector(".lset-reps")||{}).value, weight:(last?.querySelector(".lset-w")||{}).value },
        list.children.length);
      const row = div.firstElementChild;
      list.appendChild(row); wire(row); renumber();
    });
    document.getElementById("lsSave").addEventListener("click", () => {
      const out = [];
      list.querySelectorAll(".lset").forEach(r => {
        if(cardio){
          const d = parseFloat(r.querySelector(".lset-dur").value);
          const sp = parseFloat(r.querySelector(".lset-spd").value);
          const inc = parseFloat(r.querySelector(".lset-inc").value);
          if(!isNaN(d) || !isNaN(sp) || !isNaN(inc))
            out.push({ durationMin: isNaN(d)?null:d, speed: isNaN(sp)?null:sp, incline: isNaN(inc)?null:inc });
        } else {
          const rp = parseInt(r.querySelector(".lset-reps").value, 10);
          const w = parseFloat(r.querySelector(".lset-w").value);
          if(!isNaN(rp)) out.push({ reps: rp, weight: isNaN(w) ? 0 : w });
        }
      });
      _setDayExerciseSets(key, name, out);
      closeModal();
      if(after) after();
      renderAll();
    });
  });
}

// ---- Saved workouts, Strong's template list ---------------------
function openSavedWorkouts(dateKey, onPick){
  const lib = getWorkoutLib();
  openModal("Saved workouts", lib.length ? `
    <ul class="lrows" id="swList">
      ${lib.map(w => `<li class="mrow sw-row" data-id="${escape(w.id)}">
        ${mrowThumb((w.exercises[0] || {}).name || w.name)}
        <div class="mrow-main">
          <div class="mrow-title">${escape(w.name)}</div>
          <div class="mrow-meta">${escape(w.exercises.slice(0,3).map(e => e.name).join(", "))}${w.exercises.length > 3 ? ` +${w.exercises.length - 3} more` : ""}</div>
        </div>
        <span class="mrow-chev">›</span>
      </li>`).join("")}
    </ul>
    <div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button></div>
  ` : `
    <div class="sr-empty">
      <div class="sr-empty-h">No saved workouts yet</div>
      <div class="sr-empty-b">Build one on a day, then save it to reuse.</div>
    </div>
    <div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    root.querySelectorAll("[data-id]").forEach(li => li.addEventListener("click", () => {
      const w = lib.find(x => x.id === li.getAttribute("data-id"));
      if(!w) return;
      closeModal();
      if(onPick) onPick(w);
    }));
  });
}

// ---- Day plan accessors — one place that reads/writes the day ----
function _dayPlanRef(dateKey){
  const dt = new Date(dateKey + "T12:00:00");
  const wk = weekKey(weekStart(dt));
  const dn = ["sun","mon","tue","wed","thu","fri","sat"][dt.getDay()];
  const plan = getPlan();
  if(!plan[wk]) plan[wk] = {};
  return { plan, wk, dn };
}
function _dayPlan(dateKey){
  const r = _dayPlanRef(dateKey);
  return r.plan[r.wk][r.dn] || null;
}
function _dayExercises(dateKey){
  const p = _dayPlan(dateKey);
  return (p && p.exercises) || [];
}
function _writeDayPlan(dateKey, patch){
  const r = _dayPlanRef(dateKey);
  const cur = r.plan[r.wk][r.dn] || {};
  r.plan[r.wk][r.dn] = Object.assign({}, cur, patch);
  save();
}
function _setDayExerciseSets(dateKey, name, sets){
  const list = _dayExercises(dateKey).slice();
  const i = list.findIndex(e => e.name === name);
  if(i < 0) list.push({ name, sets });
  else list[i] = Object.assign({}, list[i], { sets });
  _writeDayPlan(dateKey, { exercises: list });

  // CONNECTEDNESS. "If I log anything anywhere it should all connect."
  // Sets typed on a day that has already happened ARE the log — rings,
  // PRs, the week comparison and Totals all read day.sessions, so they
  // have to land there too. A future day stays a plan and writes nothing.
  if(dateKey > todayKey(new Date())) return;
  // Belt and braces: an empty editor must never silently delete a logged
  // workout. Removing a lift is what the row's × is for.
  if(!sets.length) return;
  const day = dayObj(dateKey);
  day.sessions = (day.sessions || []).filter(x => x.name !== name);   // replace, never duplicate
  const cardio = isCardioName(name);
  sets.forEach(sset => {
    if(cardio){
      if(!sset.durationMin) return;
      logSession(dateKey, {
        name, lift:name, type:"cardio", durationMin: sset.durationMin,
        notes: [sset.speed ? `${sset.speed} speed` : "", sset.incline ? `${sset.incline}% grade` : ""].filter(Boolean).join(" · "),
      }, { quiet:true });
    } else {
      if(!sset.reps) return;
      logSession(dateKey, { name, weight: sset.weight || 0, reps: sset.reps, sets:1, type:"strength" }, { quiet:true });
    }
  });
  save();
}

// =================================================================
// THE DAY SHEET — the only place fitness is added, anywhere.
// Home week list, fitness page, session card, calendar: all of them
// open this. openAddWorkout() and openPlanDayModal() are now thin
// wrappers so no old call site can reach a different screen.
// =================================================================
function openDaySheet(dateKey){
  const key = dateKey || currentDate;
  currentDate = key;                       // one selected-day state
  const dt = new Date(key + "T12:00:00");
  const cur = _dayPlan(key) || {};
  const lib = getWorkoutLib();

  const optionsHtml = () => {
    const sel = cur.type || "";
    const saved = lib.map(w => `<option value="saved:${w.id}" ${sel === w.name ? "selected":""}>${escape(w.name)}</option>`).join("");
    const cats = WORKOUT_TYPES.map(t => `<option value="cat:${escape(t)}" ${sel === t ? "selected":""}>${escape(t)}</option>`).join("");
    const isCustom = sel && !lib.some(w => w.name === sel) && !WORKOUT_TYPES.includes(sel);
    return `<option value="">Choose an activity…</option>
      ${saved ? `<optgroup label="Saved workouts">${saved}</optgroup>` : ""}
      <optgroup label="Activities">${cats}</optgroup>
      <option value="custom" ${isCustom ? "selected":""}>Create new…</option>`;
  };

  openModal(fmtDate(key), `
    <label class="sfield-lbl"><span>Activity</span>
      <select id="dsType" class="ds-type">${optionsHtml()}</select></label>
    <input id="dsCustom" class="ds-custom" type="text" maxlength="40" placeholder="Name it (e.g. Legs — glute focus)"
      value="${cur.type && !lib.some(w => w.name === cur.type) && !WORKOUT_TYPES.includes(cur.type) ? escape(cur.type) : ""}"
      style="${cur.type && !lib.some(w => w.name === cur.type) && !WORKOUT_TYPES.includes(cur.type) ? "" : "display:none"}">

    <div class="ds-acts btn-row">
      <button type="button" class="btn btn-cyan" id="dsBuild">Build workout</button>
      <button type="button" class="btn btn-ghost" id="dsTimer">Start timer</button>
      <button type="button" class="btn btn-ghost" id="dsTime">Add time</button>
    </div>

    <div class="ds-list" id="dsList"></div>

    <details class="wk-opts" ${(cur.gym || cur.time || cur.why) ? "open" : ""}>
      <summary>Time, gym, why</summary>
      <label class="sfield-lbl"><span>Time of day</span>
        <input id="dsTimeOfDay" type="time" value="${escape(cur.time || "")}"></label>
      <label class="sfield-lbl"><span>Gym / location</span>
        <input id="dsGym" type="text" maxlength="40" placeholder="e.g. Planet Fitness" value="${escape(cur.gym || "")}"></label>
      <label class="sfield-lbl"><span>Why this one today?</span>
        <input id="dsWhy" type="text" maxlength="70" placeholder="e.g. hungover, so cardio" value="${escape(cur.why || "")}"></label>
      <div class="pde-chips" id="dsWhyChips">${WHY_PRESETS.map(w => `<button type="button" class="pde-chip" data-why="${escape(w)}">${escape(w)}</button>`).join("")}</div>
    </details>

    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      ${cur.type ? `<button class="btn btn-pink" id="dsClear">Clear day</button>` : ""}
      <button class="btn btn-cyan" id="dsSave">Save</button>
    </div>
    <div class="wk-foot"><button type="button" class="wk-more" id="dsWrite">Write it out instead</button></div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    // v42: the only route to free-text logging had been removed with the
    // tab sheet in v39 — an orphan. It lives here now, on the one screen.
    document.getElementById("dsWrite").addEventListener("click", () => { closeModal(); setTimeout(() => openLogWorkoutText(key), 80); });

    const sel    = document.getElementById("dsType");
    const custom = document.getElementById("dsCustom");
    const listEl = document.getElementById("dsList");

    // working copy — Save commits it
    let draft = (cur.exercises || []).map(e => Object.assign({}, e));
    let durationMin = cur.durationMin || null;

    const setsLabel = (e) => {
      if(!e.sets || !e.sets.length) return isCardioName(e.name) ? "Tap to add time, speed, grade" : "Tap to add sets";
      if(isCardioName(e.name)){
        const t = e.sets.reduce((n, s) => n + (s.durationMin || 0), 0);
        const g = e.sets.find(s => s.incline);
        return `${t || "—"} min${g ? ` · ${g.incline}% grade` : ""}${e.sets[0].speed ? ` · ${e.sets[0].speed} speed` : ""}`;
      }
      const byScheme = {};
      e.sets.forEach(s => { const k2 = `${s.reps}x${s.weight}`; byScheme[k2] = (byScheme[k2] || 0) + 1; });
      return Object.entries(byScheme)
        .map(([k2, n]) => { const [r, w] = k2.split("x"); return `${n}×${r}${+w ? ` @ ${w}${unit()}` : ""}`; })
        .join(", ");
    };

    const paint = () => {
      listEl.innerHTML = draft.length ? `
        <div class="ds-list-hd">${draft.length} exercise${draft.length === 1 ? "" : "s"}${durationMin ? ` · ${durationMin} min` : ""}</div>
        <ul class="lrows">${draft.map((e, i) => `
          <li class="mrow ds-row" data-ex="${i}">
            ${exPhoto(e.name) ? `<div class="mrow-thumb"><img src="${exPhoto(e.name)}" alt=""></div>` : mrowThumb(e.name)}
            <div class="mrow-main">
              <div class="mrow-title">${escape(e.name)}</div>
              <div class="mrow-meta">${escape(setsLabel(e))}</div>
            </div>
            <button type="button" class="ds-del" data-del="${i}" title="Remove">&times;</button>
          </li>`).join("")}</ul>`
        : `<div class="ds-empty">No exercises yet — Build workout, or save the day as-is.</div>`;

      listEl.querySelectorAll("[data-ex]").forEach(li => li.addEventListener("click", (ev) => {
        if(ev.target.closest("[data-del]")) return;
        const e = draft[+li.getAttribute("data-ex")];
        // commit the draft first so the sets editor reads the same day
        commit({ silent:true });
        openLiftSets(key, e.name, () => openDaySheet(key));
      }));
      listEl.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        draft.splice(+b.getAttribute("data-del"), 1);
        paint();
      }));
    };
    paint();

    sel.addEventListener("change", () => {
      custom.style.display = sel.value === "custom" ? "" : "none";
      if(sel.value === "custom"){ custom.focus(); return; }
      if(sel.value.startsWith("saved:")){
        const w = lib.find(x => x.id === sel.value.slice(6));
        // "IF you clicked a saved one it auto fills it with the one you chose."
        if(w){
          draft = w.exercises.map(e => Object.assign({ name:e.name }, e.sets ? { sets:e.sets } : {}));
          paint();
          toast(`Filled from ${w.name}`, "cyan");
        }
      }
    });

    document.getElementById("dsBuild").addEventListener("click", () => {
      commit({ silent:true });
      closeModal();
      openBuildWorkout(key, draft.map(e => e.name), (picked) => {
        const byName = {};
        draft.forEach(e => byName[e.name] = e);
        _writeDayPlan(key, { exercises: picked.map(n => byName[n] || { name:n, sets:[] }) });
        openDaySheet(key);
      });
    });

    document.getElementById("dsTimer").addEventListener("click", () => {
      commit({ silent:true });
      closeModal();
      const pw = _wkGet(key); if(!pw.startedAt){ pw.startedAt = Date.now(); delete pw.durationMin; save(); }
      hvOpen(key, "logger");
    });

    document.getElementById("dsTime").addEventListener("click", () => {
      openNumberPrompt("How long, in minutes?", durationMin || "", (n) => {
        durationMin = n;
        paint();
      });
    });

    const whyInput = document.getElementById("dsWhy");
    root.querySelectorAll("#dsWhyChips .pde-chip").forEach(chip => {
      const w = chip.getAttribute("data-why");
      if((whyInput.value || "").split(/\s*,\s*/).includes(w)) chip.classList.add("on");
      chip.addEventListener("click", () => {
        const parts = whyInput.value.trim() ? whyInput.value.split(/\s*,\s*/) : [];
        const i = parts.indexOf(w);
        if(i > -1) parts.splice(i, 1); else parts.push(w);
        whyInput.value = parts.join(", ");
        chip.classList.toggle("on", i === -1);
      });
    });

    function resolvedName(){
      if(sel.value === "custom")            return custom.value.trim();
      if(sel.value.startsWith("saved:"))    return (lib.find(x => x.id === sel.value.slice(6)) || {}).name || "";
      if(sel.value.startsWith("cat:"))      return sel.value.slice(4);
      return cur.type || "";
    }

    function commit(opts){
      const o = opts || {};
      const name = resolvedName();
      // "You can either click save or fill out the rest under it" — a day
      // with exercises but no name is still a real day.
      if(!name && !draft.length){
        if(!o.silent) toast("Pick an activity, or build a workout", "pink");
        return false;
      }
      _writeDayPlan(key, {
        type: name || (draft.length ? "Workout" : undefined),
        time: (document.getElementById("dsTimeOfDay").value || undefined),
        gym:  (document.getElementById("dsGym").value.trim() || undefined),
        why:  (whyInput.value.trim() || undefined),
        durationMin: durationMin || undefined,
        exercises: draft.length ? draft : undefined,
      });
      return true;
    }

    document.getElementById("dsSave").addEventListener("click", () => {
      if(!commit()) return;
      closeModal(); renderAll();
      toast(`${fmtDate(key)} saved`, "cyan");
    });

    const clear = document.getElementById("dsClear");
    if(clear) clear.addEventListener("click", () => {
      const r = _dayPlanRef(key);
      delete r.plan[r.wk][r.dn];
      save(); closeModal(); renderAll();
    });
  });
}

// A number prompt that is not window.prompt (§ no native dialogs).
function openNumberPrompt(title, value, onOk){
  const prev = document.getElementById("modalBody").innerHTML;
  const prevTitle = document.getElementById("modalTitle").textContent;
  openModal(title, `
    <input id="npVal" type="number" min="0" step="1" inputmode="numeric" value="${value || ""}" placeholder="e.g. 45" style="width:100%">
    <div class="modal-foot">
      <button class="btn btn-ghost" id="npCancel">Cancel</button>
      <button class="btn btn-cyan" id="npOk">Save</button>
    </div>`, () => {
    const back = () => {
      document.getElementById("modalTitle").textContent = prevTitle;
      document.getElementById("modalBody").innerHTML = prev;
    };
    document.getElementById("npCancel").onclick = () => { closeModal(); };
    document.getElementById("npOk").onclick = () => {
      const n = parseInt(document.getElementById("npVal").value, 10);
      closeModal();
      if(!isNaN(n) && n > 0 && onOk) onOk(n);
    };
    setTimeout(() => document.getElementById("npVal").focus(), 80);
  });
}


// =================================================================
// v43 — HOME, built to her mockup. One scoped module (.hm-*).
//
//   date + gear · brain dump bar (photo / voice)
//   week strip: 7 days, concentric gradient rings, date
//   two big gradient rings: Fitness TODAY · Nutrition TODAY
//   8-cell stat row: active min · active cal · working sets · load
//                    cal left · protein · carbs · fat
//   THIS WEEK card: day · date · tick · editable text · ▷ ··· / +
//   LEFT THIS WEEK: three regions with icons
//   VS LAST WEEK: Week / Month / Year · seven deltas
//
// The legacy dashboard DOM stays hidden in #dashLegacy until step 6.
// =================================================================

// ---- plan lines: the notepad model --------------------------------
function _ampm(t){ if(!t) return ""; const h = parseInt(t.split(":")[0], 10); return isNaN(h) ? "" : (h < 12 ? "AM" : "PM"); }
function _stripAmPm(s){ return (s || "").replace(/\s+(AM|PM)$/i, "").trim(); }
function planLinesFor(dateKey){
  const r = _dayPlanRef(dateKey);
  const d = r.plan[r.wk][r.dn];
  if(!d) return [];
  if(Array.isArray(d.lines)) return d.lines;
  const lines = [];
  if(d.type) lines.push({ id: uid(), text: (d.type + " " + _ampm(d.time)).trim(), done: !!d.done });
  (d.extra || []).forEach(x => lines.push({ id: uid(), text: (x.name + " " + _ampm(x.time)).trim(), done: false }));
  d.lines = lines;
  return lines;
}
function setPlanLines(dateKey, lines){
  const r = _dayPlanRef(dateKey);
  const cur = r.plan[r.wk][r.dn] || {};
  const clean = lines.map(l => ({ id: l.id || uid(), text: (l.text || "").replace(/\s+/g, " ").trim(), done: !!l.done }))
                     .filter(l => l.text);
  if(!clean.length){
    if(cur.exercises && cur.exercises.length){ cur.lines = []; cur.type = cur.type || "Workout"; r.plan[r.wk][r.dn] = cur; }
    else delete r.plan[r.wk][r.dn];
    save(); return;
  }
  cur.lines = clean;
  cur.type = _stripAmPm(clean[0].text);
  cur.extra = clean.slice(1).map((l, i) => Object.assign({}, (cur.extra || [])[i] || {}, { name: _stripAmPm(l.text) }));
  if(!cur.extra.length) delete cur.extra;
  r.plan[r.wk][r.dn] = cur;
  save();
}
const _NOT_A_LIFT = /\b(rest|off|cardio|walk|walking|run|running|jog|bike|cycling|spin|stair|stairmaster|swim|row(?:ing)?\s*(?:erg|machine)|elliptical|yoga|stretch|mobility|pilates|hike|hiit)\b/i;
const _IS_REST = /^\s*(rest|off|day off|—|-)\s*$/i;

// ---- per-day / per-period numbers ---------------------------------
function _homeDay(key){
  const day = state.days[key] || {};
  const ss = day.sessions || [];
  const strength = ss.filter(s => s.type !== "cardio");
  const cardio = ss.filter(s => s.type === "cardio");
  const act = getActivityForDay(key);
  const ag = state.activityGoals || { move:800, exercise:60, stand:16 };
  const t = totalsFor(key);
  const g = state.goals || {};
  return {
    key, act, ag, totals: t,
    fitPct: ag.exercise ? Math.min(1, (act.exercise || 0) / ag.exercise) : 0,
    nutPct: g.cal ? Math.min(1, (t.cal || 0) / g.cal) : 0,
    synced: act.source === "applehealth",
    lifted: strength.length > 0,
    sets: strength.reduce((n, s) => n + (s.sets || 1), 0),
    load: strength.reduce((n, s) => n + (s.weight || 0) * (s.reps || 0) * (s.sets || 1), 0),
    cardioMin: cardio.reduce((n, s) => n + (s.durationMin || 0), 0),
  };
}
function _periodStats(startKey, endKey){
  const g = state.goals || {};
  const out = { activeMin:0, activeCal:0, calSynced:false, liftDays:0, load:0, cardioMin:0, proteinDays:0, calDays:0 };
  let d = new Date(startKey + "T12:00:00");
  const end = new Date(endKey + "T12:00:00");
  while(d <= end){
    const k = todayKey(d);
    if(state.days[k]){
      const h = _homeDay(k);
      out.activeMin += h.act.exercise || 0;
      if(h.synced){ out.activeCal += h.act.move || 0; out.calSynced = true; }
      if(h.lifted) out.liftDays++;
      out.load += h.load;
      out.cardioMin += h.cardioMin;
      if(g.protein && h.totals.p >= g.protein) out.proteinDays++;
      if(g.cal && h.totals.cal > 0 && Math.abs(h.totals.cal - g.cal) <= g.cal * 0.1) out.calDays++;
    }
    d = new Date(d.getTime() + 86400000);
  }
  return out;
}

// Per-lift change between two periods: best estimated 1RM this period vs
// last, for every lift logged in BOTH. Numbers only — no grade.
function _liftBests(startKey, endKey){
  const out = {};
  Object.keys(state.days).forEach(k => {
    if(k < startKey || k > endKey) return;
    ((state.days[k] || {}).sessions || []).forEach(x => {
      if(x.type === "cardio" || !x.reps) return;
      const est = _epley(x.weight, x.reps);
      if(!out[x.name] || est > out[x.name].est) out[x.name] = { est, weight:x.weight || 0, reps:x.reps };
    });
  });
  return out;
}
function _liftDeltas(cur, prev){
  const a = _liftBests(cur[0], cur[1]), b = _liftBests(prev[0], prev[1]);
  const up = [], down = [], same = [];
  Object.keys(a).forEach(n => {
    if(!b[n]) return;
    const d = a[n].est - b[n].est;
    const row = { name:n, dLb: Math.round(a[n].weight - b[n].weight), dEst: Math.round(d) };
    if(d > 0.5) up.push(row); else if(d < -0.5) down.push(row); else same.push(row);
  });
  down.sort((x, y) => x.dEst - y.dEst); up.sort((x, y) => y.dEst - x.dEst);
  return { up, down, same };
}

function _periodRanges(period, anchorKey){
  const a = new Date(anchorKey + "T12:00:00");
  if(period === "month"){
    const s = new Date(a.getFullYear(), a.getMonth(), 1), e = new Date(a.getFullYear(), a.getMonth() + 1, 0);
    const ps = new Date(a.getFullYear(), a.getMonth() - 1, 1), pe = new Date(a.getFullYear(), a.getMonth(), 0);
    return { cur:[todayKey(s), todayKey(e)], prev:[todayKey(ps), todayKey(pe)], label:"vs Last Month" };
  }
  if(period === "year"){
    const y = a.getFullYear();
    return { cur:[`${y}-01-01`, `${y}-12-31`], prev:[`${y-1}-01-01`, `${y-1}-12-31`], label:"vs Last Year" };
  }
  const sun = weekStart(a), sat = new Date(sun.getTime() + 6*86400000);
  const psun = new Date(sun.getTime() - 7*86400000), psat = new Date(sun.getTime() - 86400000);
  return { cur:[todayKey(sun), todayKey(sat)], prev:[todayKey(psun), todayKey(psat)], label:"vs Last Week" };
}

// ---- rings ---------------------------------------------------------
function ringSvg(size, rings, opts){
  const o = opts || {};
  const cx = size / 2;
  let defs = "", arcs = "";
  rings.forEach((r, i) => {
    const sw = r.stroke;
    const radius = cx - sw / 2 - (i * (sw + (o.gap || 3)));
    const C = 2 * Math.PI * radius;
    const pct = Math.max(0, Math.min(1, r.pct || 0));
    const gid = `g${size}${i}${(r.stops[0] || "").replace("#", "")}`;
    defs += `<linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${size}" y2="${size}">
      ${r.stops.map((c, j) => `<stop offset="${j / (r.stops.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient>`;
    arcs += `<circle cx="${cx}" cy="${cx}" r="${radius}" fill="none" stroke="${r.track || ("" + TC.cell + "")}" stroke-width="${sw}"/>`;
    if(pct > 0) arcs += `<circle class="hm-arc" cx="${cx}" cy="${cx}" r="${radius}" fill="none" stroke="url(#${gid})" stroke-width="${sw}"
      stroke-linecap="round" stroke-dasharray="${(C * pct).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90 ${cx} ${cx})"/>`;
  });
  return `<svg class="hm-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><defs>${defs}</defs>${arcs}</svg>`;
}
const HM_FIT_STOPS = [("" + TC.accDeep + ""), ("" + TC.acc + ""), ("" + TC.acc2 + "")];
const HM_NUT_STOPS = [("" + TC.acc3 + ""), ("" + TC.acc3 + ""), ("" + TC.accPale + "")];
const HM_ICON = {
  run:  `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.49 5.48c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm-3.6 13.9l1-4.4 2.1 2v6h2v-7.5l-2.1-2 .6-3c1.3 1.5 3.3 2.5 5.5 2.5v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1l-5.2 2.2v4.7h2v-3.4l1.8-.7-1.6 8.1-4.9-1-.4 2 7 1.4z"/></svg>`,
  fork: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg>`,
  mic: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/></svg>`,
  play: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 5v14l11-7z"/></svg>`,
  dots: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  chev: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>`,
  down: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
};
const _PART_ICON = { legs:"legs", glutes:"glutes", back:"back", chest:"chest", shoulders:"shoulders", arms:"arms", core:"core" };
const _PART_COLOR = { legs:("" + TC.acc + ""), glutes:("" + TC.acc + ""), arms:("" + TC.acc2 + ""), back:("" + TC.acc2 + ""), chest:("" + TC.acc3 + ""), shoulders:("" + TC.acc3 + ""), core:("" + TC.acc + "") };

// ---- render --------------------------------------------------------
function renderHome(){
  const root = document.getElementById("home");
  if(!root) return;
  document.body.classList.toggle("on-home", !!document.getElementById("view-dashboard") && document.getElementById("view-dashboard").classList.contains("active"));
  const today = todayKey(new Date());
  const sel = new Date(currentDate + "T12:00:00");
  const sun = weekStart(sel);
  const d = _homeDay(currentDate);
  const g = state.goals || {};
  const left = (goal, have) => Math.max(0, Math.round((goal || 0) - (have || 0)));
  const fmtK = (n) => Math.abs(n) >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(Math.round(n));
  const fmtDelta = (n, unit) => (n > 0 ? "+" : n < 0 ? "−" : "") + (Math.abs(n) >= 1000 ? Math.abs(n).toLocaleString() : Math.abs(n)) + (unit ? `<em>${unit}</em>` : "");
  const days = [];
  for(let i = 0; i < 8; i++) days.push(_homeDay(todayKey(new Date(sun.getTime() + i*86400000))));   // 8: next Sunday too, like the mockup

  // --- week strip: like Apple Fitness, the rings scroll sideways by week.
  //     Five panels (two back, this, two forward) in a snap track; landing
  //     on another panel moves currentDate by whole weeks and re-centres.
  const dayCell = (x, i) => {
    const dt = new Date(x.key + "T12:00:00");
    return `<button type="button" class="hm-day ${x.key === currentDate ? "sel" : ""} ${x.key === today ? "today" : ""}" data-date="${x.key}">
      <span class="hm-day-l">${["SUN","MON","TUE","WED","THU","FRI","SAT"][i]}</span>
      ${ringSvg(44, [{ pct: x.fitPct, stops: HM_FIT_STOPS, stroke: 5 }, { pct: x.nutPct, stops: HM_NUT_STOPS, stroke: 5 }], { gap: 2 })}
      <span class="hm-day-n">${dt.getDate()}</span>
    </button>`;
  };
  const strip = [-2, -1, 0, 1, 2].map(w => {
    const ws = new Date(sun.getTime() + w*7*86400000);
    const cells = [];
    for(let i = 0; i < 7; i++){
      const k = todayKey(new Date(ws.getTime() + i*86400000));
      cells.push(dayCell(w === 0 ? days[i] : _homeDay(k), i));
    }
    return `<div class="hm-strip" ${w === 0 ? 'id="hmStrip"' : ""} data-w="${w}">${cells.join("")}</div>`;
  }).join("");

  // --- this week rows ---
  const rows = days.map((x) => {
    const dt = new Date(x.key + "T12:00:00");
    const lines = planLinesFor(x.key);
    const text = lines.map(l => l.text).join(", ");
    const rest = !lines.length || (lines.length === 1 && _IS_REST.test(lines[0].text));
    const hasWork = lines.some(l => !_IS_REST.test(l.text));
    const done = x.lifted || x.cardioMin > 0 || lines.some(l => l.done);
    return `<div class="hm-row ${x.key === currentDate ? "sel" : ""} ${done ? "done" : ""}" data-date="${x.key}">
      <span class="hm-row-d">${dt.toLocaleDateString(undefined, { weekday:"short" })}</span>
      <span class="hm-row-date">${dt.toLocaleDateString(undefined, { month:"short", day:"numeric" })}</span>
      <button type="button" class="hm-tick ${rest ? "rest" : ""}" data-tick aria-label="Mark done">${done ? HM_ICON.check : ""}</button>
      <div class="hm-row-text ${rest && !lines.length ? "empty" : ""}" contenteditable="true" spellcheck="false" data-text data-ph="—">${escape(text)}</div>
      <div class="hm-row-acts">${hasWork
        ? `<button type="button" class="hm-ib" data-open aria-label="Open workout">${HM_ICON.play}</button>
           <button type="button" class="hm-ib" data-more aria-label="More">${HM_ICON.dots}</button>`
        : `<button type="button" class="hm-ib" data-add aria-label="Add">${HM_ICON.plus}</button>`}</div>
    </div>`;
  }).join("");

  // --- left this week ---
  let leftHtml;
  const weekSets = days.slice(0, 7).reduce((n, x) => n + x.sets, 0);
  if(weekSets === 0){
    leftHtml = `<div class="hm-left-empty">Nothing logged this week yet</div>`;
  } else {
    let missing = [];
    try{
      const gaps = subMuscleGaps("week");
      (gaps.report || []).forEach(p => (p.missing || []).forEach(m => missing.push({ part: p.part, label: m.label })));
    }catch(e){ console.warn("left this week", e); }
    const seen = new Set();
    missing = missing.filter(m => { if(seen.has(m.label)) return false; seen.add(m.label); return true; }).slice(0, 3);
    leftHtml = missing.length
      ? `<div class="hm-left-grid">${missing.map(m => `
          <button type="button" class="hm-left-cell" data-go="fitness">
            <span class="hm-left-ic" style="color:${_PART_COLOR[m.part] || ("" + TC.acc + "")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${_MG_ICON[_PART_ICON[m.part]] || _MG_ICON.core}</svg></span>
            <div><b>${escape(m.label.replace(/(^|\s|\/)([a-z])/g, (a, b, c) => b + c.toUpperCase()))}</b><span>0 sets</span></div>
          </button>`).join("")}</div>`
      : `<div class="hm-left-ok">${HM_ICON.check} Coverage complete</div>`;
  }

  // --- vs last period ---
  const period = (state.ui && state.ui.hmPeriod) || "week";
  const pr = _periodRanges(period, currentDate);
  const cur = _periodStats(pr.cur[0], pr.cur[1]), prev = _periodStats(pr.prev[0], pr.prev[1]);
  const deltas = [
    { v: fmtDelta(Math.round(cur.activeMin - prev.activeMin), "min"), l:"active time", go:"fitness" },
    { v: (cur.calSynced || prev.calSynced) ? fmtDelta(Math.round(cur.activeCal - prev.activeCal)) : "—", l:"active cal", go:"fitness" },
    { v: fmtDelta(cur.liftDays - prev.liftDays), l:"lift day" + (Math.abs(cur.liftDays - prev.liftDays) === 1 ? "" : "s"), go:"fitness" },
    { v: fmtDelta(Math.round(cur.load - prev.load), unit()), l:"weight load", go:"fitness" },
    { v: fmtDelta(Math.round(cur.cardioMin - prev.cardioMin), "min"), l:"cardio", go:"fitness" },
    { v: fmtDelta(cur.proteinDays - prev.proteinDays), l:"protein target", go:"nutrition" },
    { v: fmtDelta(cur.calDays - prev.calDays), l:"calories on target", go:"nutrition" },
  ];

  root.innerHTML = `
    <div class="hm-head">
      <button type="button" class="hm-date" id="hmToday">${fmtDate(currentDate)} <i>${HM_ICON.down}</i></button>
      <div class="hm-head-r">${coachOn() ? `<button type="button" class="hm-coach" data-go="coach">Coach</button>` : ""}<button type="button" class="hm-gear" id="hmGear" aria-label="Settings">${HM_ICON.gear}</button></div>
    </div>

    <div class="hm-brain">
      <button type="button" class="hm-brain-in js-brain" data-bmode="">
        <b>Brain dump...</b><span>e.g. Legs 8am, cardio 6pm, coffee, eggs, 1/2 bagel...</span>
      </button>
      <button type="button" class="hm-brain-b js-brain" data-bmode="photo">${HM_ICON.camera}<span>Photo</span></button>
      <button type="button" class="hm-brain-b js-brain" data-bmode="speak">${HM_ICON.mic}<span>Voice</span></button>
    </div>

    <div class="hm-track" id="hmTrack">${strip}</div>

    <div class="hm-rings">
      <div class="hm-ringwrap fit" role="button" tabindex="0" data-go="fitness" title="Workouts">${ringSvg(176, [{ pct: d.fitPct, stops: HM_FIT_STOPS, stroke: 17 }])}
        <div class="hm-ringmid"><i style="color:${TC.acc}">${HM_ICON.run}</i><b>Fitness</b><span>Today${d.synced ? "" : " · not synced"}</span></div>
      </div>
      <div class="hm-ringwrap nut" role="button" tabindex="0" data-go="nutrition" title="Nutrition">${ringSvg(176, [{ pct: d.nutPct, stops: HM_NUT_STOPS, stroke: 17 }])}
        <div class="hm-ringmid"><i style="color:${TC.acc}">${HM_ICON.fork}</i><b>Nutrition</b><span>Today</span></div>
      </div>
    </div>

    <div class="hm-stats">
      <button type="button" data-go="fitness"><b>${Math.round(d.act.exercise || 0)}</b><span>active min</span></button>
      <button type="button" data-go="fitness"><b>${d.synced ? Math.round(d.act.move || 0) : "—"}</b><span>active cal</span></button>
      <button type="button" data-go="fitness"><b>${d.sets}</b><span>working sets</span></button>
      <button type="button" data-go="fitness"><b>${fmtK(d.load)}</b><span>${unit()} load</span></button>
      <button type="button" data-go="nutrition"><b>${left(g.cal, d.totals.cal)}</b><span>cal left</span></button>
      <button type="button" data-go="nutrition"><b>${left(g.protein, d.totals.p)}g</b><span>protein</span></button>
      <button type="button" data-go="nutrition"><b>${left(g.carbs, d.totals.c)}g</b><span>carbs</span></button>
      <button type="button" data-go="nutrition"><b>${left(g.fat, d.totals.f)}g</b><span>fat</span></button>
    </div>

    <section class="hm-card">
      <div class="hm-card-h"><b>This Week</b><button type="button" class="hm-link" id="hmEdit">Edit</button></div>
      <div class="hm-rows" id="hmRows">${rows}</div>
    </section>

    <section class="hm-card">
      <div class="hm-card-h"><b>Left This Week</b><button type="button" class="hm-ib ghost" id="hmLeftMore" aria-label="Details">${HM_ICON.chev}</button></div>
      ${leftHtml}
    </section>

    <section class="hm-card">
      <div class="hm-card-h"><b>${pr.label}</b>
        <div class="hm-seg" id="hmPeriod">${["week","month","year"].map(p => `<button type="button" class="${p === period ? "on" : ""}" data-period="${p}">${p.charAt(0).toUpperCase() + p.slice(1)}</button>`).join("")}</div>
      </div>
      <div class="hm-deltas">${deltas.map(x => `<button type="button" data-go="${x.go}"><b>${x.v}</b><span>${x.l}</span></button>`).join("")}</div>
      ${(() => {
        const ld = _liftDeltas(pr.cur, pr.prev);
        const n = ld.up.length + ld.down.length + ld.same.length;
        if(!n) return "";
        const name = (r) => `${escape(r.name)} ${r.dLb ? (r.dLb > 0 ? "+" : "−") + Math.abs(r.dLb) + " " + unit() : (r.dEst > 0 ? "+" : "−") + Math.abs(r.dEst) + " est"}`;
        const bits = [];
        if(ld.down.length) bits.push(`<i class="dn">${ld.down.length} down</i> ${ld.down.slice(0, 2).map(name).join(" · ")}`);
        if(ld.up.length)   bits.push(`<i class="up">${ld.up.length} up</i> ${ld.up.slice(0, 2).map(name).join(" · ")}`);
        if(ld.same.length) bits.push(`${ld.same.length} same`);
        return `<button type="button" class="hm-lifts" data-go="fitness"><span>Lifts</span>${bits.join(" &nbsp;·&nbsp; ")}</button>`;
      })()}
    </section>`;

  bindHome(root);
}


// Month view behind the date — every day carries its two rings, like the
// calendar in Apple Fitness. Tap a day to select it.
let _hmCalMonth = null;
function openHomeCalendar(){
  const sel = new Date(currentDate + "T12:00:00");
  if(!_hmCalMonth) _hmCalMonth = new Date(sel.getFullYear(), sel.getMonth(), 1);
  const paint = () => {
    const m = _hmCalMonth, today = todayKey(new Date());
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const daysIn = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    let cells = "";
    for(let i = 0; i < first.getDay(); i++) cells += `<span class="hm-cal-pad"></span>`;
    for(let dn = 1; dn <= daysIn; dn++){
      const k = todayKey(new Date(m.getFullYear(), m.getMonth(), dn));
      const x = _homeDay(k);
      cells += `<button type="button" class="hm-cal-day ${k === currentDate ? "sel" : ""} ${k === today ? "today" : ""} ${k > today ? "future" : ""}" data-date="${k}">
        ${ringSvg(36, [{ pct: x.fitPct, stops: HM_FIT_STOPS, stroke: 4 }, { pct: x.nutPct, stops: HM_NUT_STOPS, stroke: 4 }], { gap: 2 })}
        <span>${dn}</span></button>`;
    }
    document.getElementById("modalBody").innerHTML = `
      <div class="hm-cal-h">
        <button type="button" class="hm-nav" id="hmCalPrev" aria-label="Previous month">${HM_ICON.chev.replace('d="M9 6l6 6-6 6"', 'd="M15 6l-6 6 6 6"')}</button>
        <b>${m.toLocaleDateString(undefined, { month:"long", year:"numeric" })}</b>
        <button type="button" class="hm-nav" id="hmCalNext" aria-label="Next month">${HM_ICON.chev}</button>
      </div>
      <div class="hm-cal-dow">${["S","M","T","W","T","F","S"].map(d => `<span>${d}</span>`).join("")}</div>
      <div class="hm-cal">${cells}</div>
      <div class="modal-foot"><button class="btn btn-ghost" id="hmCalToday">Today</button><button class="btn btn-ghost" data-close>Close</button></div>`;
    const body = document.getElementById("modalBody");
    body.querySelector("#hmCalPrev").onclick = () => { _hmCalMonth = new Date(m.getFullYear(), m.getMonth() - 1, 1); paint(); };
    body.querySelector("#hmCalNext").onclick = () => { _hmCalMonth = new Date(m.getFullYear(), m.getMonth() + 1, 1); paint(); };
    body.querySelector("#hmCalToday").onclick = () => { currentDate = today; _hmCalMonth = null; closeModal(); renderAll(); };
    body.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    body.querySelectorAll(".hm-cal-day").forEach(b => b.addEventListener("click", () => {
      currentDate = b.getAttribute("data-date"); _hmCalMonth = null; closeModal(); renderAll();
    }));
  };
  openModal("Calendar", "", () => paint());
}

let _hmSaveT = null;
function bindHome(root){
  const shift = (n) => { const dt = new Date(currentDate + "T12:00:00"); dt.setDate(dt.getDate() + n); currentDate = todayKey(dt); renderAll(); };
  root.querySelector("#hmToday").onclick = () => openHomeCalendar();
  root.querySelector("#hmGear").onclick = () => go("settings");

  // everything routes into its own category — no second copy of anything
  root.querySelectorAll("[data-go]").forEach(el => {
    const goTo = () => go(el.getAttribute("data-go"));
    el.addEventListener("click", goTo);
    el.addEventListener("keydown", (e) => { if(e.key === "Enter" || e.key === " "){ e.preventDefault(); goTo(); } });
  });

  // the rings strip scrolls by week and snaps; landing on another panel
  // moves the selected day by whole weeks and re-centres the track
  const track = root.querySelector("#hmTrack");
  const centre = () => { track.scrollLeft = track.clientWidth * 2; };
  centre();
  requestAnimationFrame(centre);
  let settleT = null;
  track.addEventListener("scroll", () => {
    clearTimeout(settleT);
    settleT = setTimeout(() => {
      const w = track.clientWidth; if(!w) return;
      const idx = Math.round(track.scrollLeft / w) - 2;
      if(idx !== 0) shift(idx * 7);
    }, 90);
  }, { passive:true });
  root.querySelectorAll(".hm-day").forEach(b => b.addEventListener("click", () => { currentDate = b.getAttribute("data-date"); renderAll(); }));

  // rows: the text is the notepad. Comma-separated on one line, like the mockup.
  const commitRow = (row) => {
    const dateKey = row.getAttribute("data-date");
    const prev = planLinesFor(dateKey);
    const texts = (row.querySelector("[data-text]").textContent || "").split(/\s*,\s*/).map(t => t.trim()).filter(Boolean);
    const lines = texts.map((t, i) => {
      const old = prev.find(l => l.text.toLowerCase() === t.toLowerCase()) || prev[i];
      return { id: old ? old.id : uid(), text: t, done: old ? !!old.done : false };
    });
    const before = JSON.stringify(prev.map(l => l.text));
    setPlanLines(dateKey, lines);
    return before !== JSON.stringify(lines.map(l => l.text));
  };
  root.querySelectorAll(".hm-row").forEach(row => {
    const t = row.querySelector("[data-text]");
    row.querySelectorAll(".hm-row-d, .hm-row-date").forEach(c => c.addEventListener("click", () => {
      currentDate = row.getAttribute("data-date"); renderAll();
    }));
    t.addEventListener("focus", () => { row.classList.add("editing"); t.classList.remove("empty"); });
    t.addEventListener("input", () => { clearTimeout(_hmSaveT); _hmSaveT = setTimeout(() => commitRow(row), 400); });
    t.addEventListener("keydown", (e) => { if(e.key === "Enter"){ e.preventDefault(); t.blur(); } });
    t.addEventListener("blur", () => {
      clearTimeout(_hmSaveT);
      row.classList.remove("editing");
      const changed = commitRow(row);
      if(changed || !t.textContent.trim()) setTimeout(renderAll, 40);
    });
    const tick = row.querySelector("[data-tick]");
    tick.addEventListener("click", () => {
      const dateKey = row.getAttribute("data-date");
      const lines = planLinesFor(dateKey);
      if(!lines.length) return;
      const allDone = lines.every(l => l.done);
      setPlanLines(dateKey, lines.map(l => Object.assign({}, l, { done: !allDone })));
      renderAll();
    });
    const open = row.querySelector("[data-open]"), more = row.querySelector("[data-more]"), add = row.querySelector("[data-add]");
    if(open) open.addEventListener("click", () => { hvOpen(row.getAttribute("data-date"), "select"); });
    if(more) more.addEventListener("click", () => { hvOpen(row.getAttribute("data-date"), "more"); });
    if(add)  add.addEventListener("click", () => { t.focus(); });
  });
  root.querySelector("#hmEdit").onclick = () => {
    const row = root.querySelector(`.hm-row[data-date="${currentDate}"]`) || root.querySelector(".hm-row");
    if(row){ const t = row.querySelector("[data-text]"); t.focus(); document.getSelection().selectAllChildren(t); document.getSelection().collapseToEnd(); }
  };
  root.querySelector("#hmLeftMore").onclick = () => go("fitness");
  root.querySelectorAll("#hmPeriod [data-period]").forEach(b => b.addEventListener("click", () => {
    if(!state.ui) state.ui = {};
    state.ui.hmPeriod = b.getAttribute("data-period");
    save(); renderHome();
  }));
}

// Progress / More hubs — rows carry data-tab and go() to the real view.
onReady(() => {
  document.addEventListener("click", (e) => {
    const r = e.target.closest(".hub-row[data-tab]");
    if(r) go(r.getAttribute("data-tab"));
  });
});

// =================================================================
// v45 — THE WORKOUT FLOW (Hevy style). Step 2 of the rebuild.
// Her ten screens, one per tap:
//   1 select · 2 logger · 3 log sets · 4 rest · 5 finish
//   6 history/stats (tabs on 3) · 7 search · 8 reorder/superset
//   9 notes · 10 more options
// One overlay (#hvOverlay), a tiny screen stack, scoped .hv-* CSS.
//
// DATA. The workout IS the day's plan: plan[wk][dn].exercises[] =
//   { name, sets:[{reps, weight, done, warmup, pr}], note, group }
// `group` ties consecutive exercises into a superset ("A","B"…) or a
// circuit ("C1"…). Order is array order. Ticking a set writes the log
// through _syncLog() -> logSession(), the one write path; unticking
// rewrites honestly. A future date is a plan and writes no log.
// =================================================================

function _wkGet(dateKey){
  const r = _dayPlanRef(dateKey);
  if(!r.plan[r.wk][r.dn]) r.plan[r.wk][r.dn] = { type: "Workout" };
  const p = r.plan[r.wk][r.dn];
  if(!Array.isArray(p.exercises)) p.exercises = [];
  p.exercises.forEach(e => { if(!Array.isArray(e.sets)) e.sets = []; });
  if(!p.type) p.type = "Workout";
  return p;
}
// Sets logged elsewhere (live session, write-it-out, brain dump, day
// sheet) must show up here as done — never open blank over a logged lift.
function _wkSeed(dateKey){
  const p = _wkGet(dateKey);
  p.exercises.forEach(e => {
    const logged = _loggedSetsFor(dateKey, e.name).filter(s => s.reps);
    if(!e.sets.length && logged.length){
      e.sets = logged.map(s => ({ reps: s.reps, weight: s.weight || 0, done: true }));
    } else if(e.sets.length && logged.length && !e.sets.some(s => "done" in s)){
      e.sets.forEach((s, i) => { s.done = i < logged.length; });
    }
  });
  return p;
}
function _wkSyncLog(dateKey, name){
  const p = _wkGet(dateKey);
  const ex = p.exercises.find(e => e.name === name);
  save();
  if(!ex || dateKey > todayKey(new Date())) return;
  const cardio = isCardioName(name);
  const day = dayObj(dateKey);
  const priorBest = (state.prs && state.prs[name] && state.prs[name].val) || 0;
  day.sessions = (day.sessions || []).filter(x => x.name !== name);
  ex.sets.forEach(s => {
    if(!s.done || s.warmup) return;
    if(cardio){
      if(!s.durationMin) return;
      logSession(dateKey, { name, lift:name, type:"cardio", durationMin:s.durationMin }, { quiet:true });
      return;
    }
    if(!s.reps) return;
    const est = s.weight > 0 && s.reps <= 10 ? Math.round(s.weight * (1 + s.reps / 30)) : 0;
    if(est > priorBest && !("pr" in s)) s.pr = true;
    logSession(dateKey, { name, weight: s.weight || 0, reps: s.reps, sets:1, type:"strength" }, { quiet:true });
  });
  save();
}
function _wkStats(dateKey){
  const p = _wkGet(dateKey);
  let sets = 0, vol = 0, prs = 0;
  p.exercises.forEach(e => e.sets.forEach(s => {
    if(!s.done || s.warmup || !s.reps) return;
    sets++; vol += (s.weight || 0) * s.reps; if(s.pr) prs++;
  }));
  const mins = p.startedAt ? Math.max(0, Math.round((Date.now() - p.startedAt) / 60000)) : (p.durationMin || 0);
  return { sets, vol, prs, mins, secs: p.startedAt ? Math.floor((Date.now() - p.startedAt) / 1000) : (p.durationMin || 0) * 60 };
}
function _wkThumb(name){ return exTile(name, "hv-thumb"); }
function _wkScheme(e){
  const n = e.sets.length;
  if(!n) return "Tap to add sets";
  const reps = e.sets.map(s => +s.reps || 0).filter(Boolean);
  if(!reps.length) return `${n} set${n === 1 ? "" : "s"}`;
  const lo = Math.min(...reps), hi = Math.max(...reps);
  return `${n} set${n === 1 ? "" : "s"} · ${lo === hi ? lo : lo + "–" + hi} reps`;
}
function _wkLastDone(type){
  const keys = Object.keys(state.days).sort().reverse();
  for(const k of keys){
    if(k >= todayKey(new Date())) continue;
    const pl = _dayPlan(k);
    if(pl && pl.type === type && ((state.days[k] || {}).sessions || []).length) return k;
  }
  return null;
}
function _fmtClock(secs){
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  return (h ? h + ":" : "") + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

// ---- router --------------------------------------------------------
const HV = { stack: [], date: null, timer: null };
const HV_I = {
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>`,
  dots: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`,
  chev: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>`,
  play: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l11-7z"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  minus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14"/></svg>`,
  bell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0"/></svg>`,
  bellOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 9.3-5M18 11v5l1.5 2h-15M10 20a2 2 0 0 0 4 0M4 4l16 16"/></svg>`,
  handle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 8h14M5 12h14M5 16h14"/></svg>`,
  trophy: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 15v2h3v2H8v-2h3v-2a5 5 0 0 1-2.7-3H8a4 4 0 0 1-4-4V5h3zm-1 4v1a2 2 0 0 0 2 2V7zm12 0h-2v3a2 2 0 0 0 2-2z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  pencil: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16z"/></svg>`,
  note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>`,
  swap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h13l-3-3M20 17H7l3 3"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>`,
  history: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2"/></svg>`,
  cal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>`,
  bookmark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg>`,
  bars: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M5 20v-6M10 20V9M15 20v-3M20 20V4"/></svg>`,
  share: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5M5 14v6h14v-6"/></svg>`,
  star: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>`,
  link: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>`,
  loop: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.7-5.7L20 8M20 4v4h-4M20 12a8 8 0 0 1-13.7 5.7L4 16M4 20v-4h4"/></svg>`,
};
function hvEl(){
  let o = document.getElementById("hvOverlay");
  if(!o){ o = document.createElement("div"); o.id = "hvOverlay"; o.className = "workout-overlay hv"; document.body.appendChild(o); }
  return o;
}
function hvOpen(dateKey, screen, params){
  HV.date = dateKey || currentDate; currentDate = HV.date;
  HV.stack = [{ screen: screen || "select", params: params || {} }];
  hvRender();
}
function hvPush(screen, params){ HV.stack.push({ screen, params: params || {} }); hvRender(); }
function hvReplace(screen, params){ HV.stack[HV.stack.length - 1] = { screen, params: params || {} }; hvRender(); }
function hvBack(){ HV.stack.pop(); if(!HV.stack.length) return hvClose(); hvRender(); }
function hvClose(){
  clearInterval(HV.timer); HV.timer = null;
  const o = document.getElementById("hvOverlay");
  if(o) o.classList.remove("open");
  document.body.style.overflow = "";
  HV.stack = [];
  if(typeof renderAll === "function") renderAll();
}
function hvRender(){
  clearInterval(HV.timer); HV.timer = null;
  const o = hvEl();
  const top = HV.stack[HV.stack.length - 1];
  const fn = HV_SCREENS[top.screen];
  if(!fn){ console.warn("hv: no screen", top.screen); return hvClose(); }
  o.innerHTML = fn(HV.date, top.params);
  o.classList.add("open");
  document.body.style.overflow = "hidden";
  o.scrollTop = 0;
  o.querySelectorAll("[data-hv-back]").forEach(b => b.addEventListener("click", hvBack));
  const bind = HV_BIND[top.screen];
  if(bind){ try{ bind(o, HV.date, top.params); }catch(e){ console.warn("hv bind", top.screen, e); } }
}
function hvHead(o){
  return `<header class="hv-head">
    ${o.back === false ? `<span class="hv-hb"></span>` : `<button type="button" class="hv-hb" data-hv-back aria-label="Back">${HV_I.back}</button>`}
    <div class="hv-ht"><b>${escape(o.title || "")}</b>${o.sub ? `<span>${o.sub}</span>` : ""}</div>
    <div class="hv-hr">${o.right || ""}</div>
  </header>`;
}
function hvTabs(list, active, attr){
  return `<div class="hv-tabs">${list.map(t => `<button type="button" class="${t.id === active ? "on" : ""}" data-${attr || "tab"}="${t.id}">${escape(t.label)}</button>`).join("")}</div>`;
}
function hvShareText(dateKey){
  const p = _wkGet(dateKey), st = _wkStats(dateKey);
  const lines = p.exercises.map(e => {
    const done = e.sets.filter(s => s.done && !s.warmup && s.reps);
    return done.length ? `${e.name}: ${done.map(s => `${s.weight || "BW"}×${s.reps}`).join(", ")}` : null;
  }).filter(Boolean);
  return `${p.type} · ${fmtDate(dateKey)}\n${st.mins} min · ${st.sets} sets · ${Math.round(st.vol).toLocaleString()} ${unit()}${st.prs ? ` · ${st.prs} PR${st.prs === 1 ? "" : "s"}` : ""}\n${lines.join("\n")}`;
}
function hvShare(dateKey){
  const text = hvShareText(dateKey);
  if(navigator.share) navigator.share({ text }).catch(() => {});
  else if(navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast("Copied", "cyan"));
}

const HV_SCREENS = {}, HV_BIND = {};

// ---- 1. SELECT WORKOUT --------------------------------------------
HV_SCREENS.select = (dateKey) => {
  const p = _wkSeed(dateKey);
  const last = _wkLastDone(p.type);
  const running = !!p.startedAt;
  return hvHead({ title: fmtDate(dateKey), right: `<button type="button" class="hv-hb" data-more aria-label="More">${HV_I.dots}</button>` }) + `
  <div class="hv-body">
    <h1 class="hv-h1">${escape(p.type)}</h1>
    <p class="hv-sub">${running ? "Workout in progress." : "Start your workout or edit the plan."}</p>
    <button type="button" class="hv-cta" id="hvStart">${HV_I.play}<span>${running ? "Resume Workout" : "Start Workout"}</span></button>
    <div class="hv-list">
      <button type="button" class="hv-li" data-act="previous"><i>${HV_I.history}</i><div><b>View Previous</b><span>${last ? "Last done " + fmtDate(last) : "Not done before"}</span></div>${HV_I.chev}</button>
      <button type="button" class="hv-li" data-act="edit"><i>${HV_I.pencil}</i><div><b>Edit Exercises</b></div>${HV_I.chev}</button>
      <button type="button" class="hv-li" data-act="note"><i>${HV_I.note}</i><div><b>Add Note</b></div>${HV_I.chev}</button>
      <button type="button" class="hv-li" data-act="replace"><i>${HV_I.swap}</i><div><b>Replace with Different Workout</b></div>${HV_I.chev}</button>
      <button type="button" class="hv-li danger" data-act="delete"><i>${HV_I.trash}</i><div><b>Delete Workout</b></div></button>
    </div>
    <div class="hv-card">
      <div class="hv-card-h">Planned</div>
      <button type="button" class="hv-li flat" data-act="rename"><i>${HV_I.pencil}</i><div><b>${escape(p.type)}</b><span>Tap to edit</span></div>${HV_I.chev}</button>
    </div>
  </div>`;
};
HV_BIND.select = (o, dateKey) => {
  const p = _wkGet(dateKey);
  o.querySelector("#hvStart").onclick = () => { if(!p.startedAt){ p.startedAt = Date.now(); delete p.durationMin; save(); } hvPush("logger"); };
  o.querySelector("[data-more]").onclick = () => hvPush("more");
  o.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => {
    const a = b.getAttribute("data-act");
    if(a === "previous"){ const last = _wkLastDone(p.type); if(last){ hvOpen(last, "logger"); } else toast("Not done before", "cyan"); }
    if(a === "edit")     hvPush("edit");
    if(a === "note")     hvPush("notes");
    if(a === "replace")  openSavedWorkouts(dateKey, (w) => { p.type = w.name; p.exercises = w.exercises.map(e => ({ name: e.name, sets: [] })); setPlanLines(dateKey, [{ id: uid(), text: w.name, done:false }]); save(); hvRender(); });
    if(a === "rename")   openNameModal({ title:"Workout name", value:p.type, cta:"Save" }, (v) => { p.type = v; const l = planLinesFor(dateKey); if(l.length){ l[0].text = v; setPlanLines(dateKey, l); } save(); hvRender(); });
    if(a === "delete")   confirmDestructive({ title:"Delete this workout?", body:`${p.type} on ${fmtDate(dateKey)}, including anything logged for it.`, cta:"Delete" }, () => {
      const names = p.exercises.map(e => e.name);
      const day = state.days[dateKey]; if(day) day.sessions = (day.sessions || []).filter(x => !names.includes(x.name));
      const r = _dayPlanRef(dateKey); delete r.plan[r.wk][r.dn]; save(); hvClose();
    });
  }));
};

// ---- 2. WORKOUT LOGGER --------------------------------------------
HV_SCREENS.logger = (dateKey, params) => {
  const p = _wkSeed(dateKey);
  const tab = params.tab || "workout";
  const st = _wkStats(dateKey);
  let group = null;
  const rows = p.exercises.map((e, i) => {
    const g = e.group || null;
    const head = g && g !== group ? `<div class="hv-group ${/^C/.test(g) ? "circuit" : ""}">${/^C/.test(g) ? "Circuit" : "Superset"} ${escape(g.replace(/^C/, ""))}</div>` : "";
    group = g;
    const doneN = e.sets.filter(s => s.done && !s.warmup).length;
    return head + `<button type="button" class="hv-ex ${g ? "grouped" : ""}" data-ex="${i}">
      ${_wkThumb(e.name)}
      <div class="hv-ex-m"><b>${i + 1}. ${escape(e.name)}</b><span>${escape(_wkScheme(e))}${doneN ? ` · ${doneN} done` : ""}</span></div>
      ${HV_I.chev}
    </button>`;
  }).join("");
  return hvHead({ title: p.type, sub: `<i class="hv-clock">${HV_I.clock}<span id="hvClock">${_fmtClock(st.secs)}</span></i>`,
    right: `<button type="button" class="hv-pill" id="hvFinish">Finish</button><button type="button" class="hv-hb" data-more aria-label="More">${HV_I.dots}</button>` }) + `
  <div class="hv-body">
    ${hvTabs([{ id:"workout", label:"Workout" }, { id:"notes", label:"Notes" }], tab)}
    ${tab === "workout" ? `
      <div class="hv-exlist">${rows || `<div class="hv-empty">No exercises yet.</div>`}</div>
      <button type="button" class="hv-outline pink" id="hvAddEx">${HV_I.plus}<span>Add Exercise</span></button>
    ` : `
      <textarea class="hv-notes" id="hvWkNotes" placeholder="How did it feel? What to change next time…">${escape(p.notes || "")}</textarea>
      <button type="button" class="hv-cta" id="hvSaveNotes">Save</button>
    `}
  </div>`;
};
HV_BIND.logger = (o, dateKey, params) => {
  const p = _wkGet(dateKey);
  if(p.startedAt){
    HV.timer = setInterval(() => { const el = document.getElementById("hvClock"); if(el) el.textContent = _fmtClock(_wkStats(dateKey).secs); }, 1000);
  }
  o.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => hvReplace("logger", { tab: b.getAttribute("data-tab") })));
  o.querySelector("#hvFinish").onclick = () => hvPush("finish");
  o.querySelector("[data-more]").onclick = () => hvPush("more");
  o.querySelectorAll("[data-ex]").forEach(b => b.addEventListener("click", () => hvPush("sets", { idx: +b.getAttribute("data-ex") })));
  const add = o.querySelector("#hvAddEx"); if(add) add.onclick = () => hvPush("search");
  const sn = o.querySelector("#hvSaveNotes"); if(sn) sn.onclick = () => { p.notes = document.getElementById("hvWkNotes").value.trim(); save(); toast("Saved", "cyan"); hvReplace("logger", { tab:"workout" }); };
};

// ---- 3. LOG SETS (+ 6. history / stats tabs) ----------------------

// Last time she did this lift: the most recent EARLIER day with logged
// sets, in the order they were logged. Shown under each set number so she
// can see 25x9 while she's deciding on 25x10 — Hevy's best feature.
function _lastTimeSets(dateKey, name){
  const keys = Object.keys(state.days).filter(k => k < dateKey).sort().reverse();
  for(const k of keys){
    const rows = ((state.days[k] || {}).sessions || []).filter(x => x.name === name && x.type !== "cardio" && x.reps);
    if(rows.length) return { date:k, sets: rows.map(x => ({ reps:x.reps, weight:x.weight || 0 })) };
  }
  return null;
}
function _epley(w, r){ return (w || 0) > 0 && r > 0 ? (w * (1 + r / 30)) : 0; }

HV_SCREENS.sets = (dateKey, params) => {
  const p = _wkSeed(dateKey);
  const e = p.exercises[params.idx];
  if(!e) return hvHead({ title:"Exercise" }) + `<div class="hv-body"><div class="hv-empty">Gone.</div></div>`;
  const tab = params.tab || "log";
  const cardio = isCardioName(e.name);
  const warm = e.sets.filter(s => s.warmup).length;
  const active = e.sets.find(s => !s.done) || e.sets[e.sets.length - 1] || { reps: 10, weight: 0 };
  const img = null;   // the hero is exTile too — one look (Option D)
  const last = cardio ? null : _lastTimeSets(dateKey, e.name);
  const prevCell = (i) => last && last.sets[i] ? `<small>${last.sets[i].weight || "BW"}×${last.sets[i].reps}</small>` : "";
  const rows = e.sets.map((s, i) => cardio ? `
    <div class="hv-set ${s.done ? "done" : ""} ${s.warmup ? "warm" : ""}" data-si="${i}">
      <span class="hv-set-n">${s.warmup ? "W" : e.sets.slice(0, i).filter(x => !x.warmup).length + 1}</span>
      <input class="hv-in" data-f="durationMin" type="number" inputmode="decimal" step="any" min="0" value="${s.durationMin ?? ""}" placeholder="min">
      <input class="hv-in" data-f="incline" type="number" inputmode="decimal" step="any" min="0" value="${s.incline ?? ""}" placeholder="grade">
      <button type="button" class="hv-tick" data-tick aria-label="Log set">${s.done ? HV_I.check : ""}</button>
    </div>` : `
    <div class="hv-set ${s.done ? "done" : ""} ${s.warmup ? "warm" : ""}" data-si="${i}">
      <span class="hv-set-n">${s.warmup ? "W" : e.sets.slice(0, i).filter(x => !x.warmup).length + 1}${s.warmup ? "" : prevCell(e.sets.slice(0, i).filter(x => !x.warmup).length)}</span>
      <input class="hv-in" data-f="weight" type="number" inputmode="decimal" step="any" min="0" max="2000" value="${s.weight ?? ""}" placeholder="${unit()}">
      <input class="hv-in" data-f="reps" type="number" inputmode="numeric" step="1" min="0" max="200" value="${s.reps ?? ""}" placeholder="reps">
      <button type="button" class="hv-tick" data-tick aria-label="Log set">${s.done ? HV_I.check : ""}</button>
    </div>`).join("");

  let body = "";
  if(tab === "log"){
    body = `
      ${exTile(e.name, "hv-hero")}
      <label class="hv-row-toggle"><i>${HV_I.star}</i><div><b>Warm up</b><span>${warm ? warm + " sets" : "off"}</span></div>
        <span class="hv-switch ${warm ? "on" : ""}" id="hvWarm"></span></label>
      <div class="hv-table">
        ${last ? `<div class="hv-last">Last time · ${fmtDate(last.date)} · ${last.sets.map(x => `${x.weight || "BW"}×${x.reps}`).join(", ")}</div>` : ""}
        <div class="hv-set head"><span>Set</span><span>${cardio ? "Min" : unit()}</span><span>${cardio ? "Grade" : "Reps"}</span><span></span></div>
        ${rows || `<div class="hv-empty small">No sets yet.</div>`}
      </div>
      <button type="button" class="hv-outline pink" id="hvAddSet">${HV_I.plus}<span>Add Set</span></button>
      ${cardio ? "" : `
      <div class="hv-stepper"><button type="button" data-step="weight" data-d="-5">${HV_I.minus}</button><b id="hvStepW">${active.weight || 0} ${unit()}</b><button type="button" data-step="weight" data-d="5">${HV_I.plus}</button></div>
      <div class="hv-stepper"><button type="button" data-step="reps" data-d="-1">${HV_I.minus}</button><b id="hvStepR">${active.reps || 0} reps</b><button type="button" data-step="reps" data-d="1">${HV_I.plus}</button></div>`}
      ${e.note ? `<div class="hv-exnote">${escape(e.note)}</div>` : ""}
    `;
  } else if(tab === "history"){
    const byDay = {};
    Object.keys(state.days).sort().reverse().forEach(k => {
      ((state.days[k] || {}).sessions || []).forEach(x => { if(x.name === e.name && x.type !== "cardio"){ (byDay[k] = byDay[k] || []).push(x); } });
    });
    const bestEst = Math.max(0, ...Object.values(byDay).flat().map(x => x.reps <= 10 && x.weight > 0 ? x.weight * (1 + x.reps / 30) : 0));
    const items = Object.entries(byDay).slice(0, 30).map(([k, ss]) => {
      const top = Math.max(...ss.map(x => x.weight || 0));
      const est = Math.max(...ss.map(x => x.reps <= 10 && x.weight > 0 ? x.weight * (1 + x.reps / 30) : 0));
      return `<button type="button" class="hv-hist" data-day="${k}">
        <span class="hv-hist-d">${fmtDate(k)}</span>
        <b>${est && est === bestEst ? `<i class="hv-pr">${HV_I.star}</i>` : ""}${ss.length} × ${top} ${unit()}</b>
        <span class="hv-hist-r">${ss.map(x => x.reps).join(", ")}</span>
        <i class="hv-hist-h">${HV_I.handle}</i>
      </button>`;
    }).join("");
    body = `<div class="hv-histlist">${items || `<div class="hv-empty">Not logged before.</div>`}</div>`;
  } else {
    const s = getExerciseStats(e.name);
    body = s ? `
      <div class="hv-tiles">
        <div><b>${s.proj1RM}</b><span>Est. 1RM (${unit()})</span></div>
        <div><b>${s.heaviest.weight}</b><span>Heaviest (${unit()})</span></div>
        <div><b>${s.mostReps.reps}</b><span>Most reps</span></div>
        <div><b>${s.total}</b><span>Total sets</span></div>
        <div><b>${Math.round(s.bestSessionVol).toLocaleString()}</b><span>Best session vol</span></div>
        <div><b>${s.delta > 0 ? "+" : ""}${s.delta}</b><span>1RM vs 30 days ago</span></div>
      </div>` : `<div class="hv-empty">No numbers yet.</div>`;
  }
  return hvHead({ title: e.name, right: `<button type="button" class="hv-hb" data-exmore aria-label="More">${HV_I.dots}</button>` }) + `
  <div class="hv-body">
    ${hvTabs([{ id:"log", label:"Log" }, { id:"history", label:"History" }, { id:"stats", label:"Stats" }], tab)}
    ${body}
  </div>`;
};
HV_BIND.sets = (o, dateKey, params) => {
  const p = _wkGet(dateKey);
  const e = p.exercises[params.idx];
  if(!e) return;
  const cardio = isCardioName(e.name);
  o.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => hvReplace("sets", { idx: params.idx, tab: b.getAttribute("data-tab") })));
  o.querySelector("[data-exmore]").onclick = () => {
    openModal(e.name, `
      <ul class="lrows">
        <li class="mrow" data-a="note"><div class="mrow-main"><div class="mrow-title">Exercise note</div></div><span class="mrow-chev">›</span></li>
        <li class="mrow" data-a="replace"><div class="mrow-main"><div class="mrow-title">Replace exercise</div></div><span class="mrow-chev">›</span></li>
        <li class="mrow" data-a="fav"><div class="mrow-main"><div class="mrow-title">${(state.favLifts || []).includes(e.name) ? "Remove from favorites" : "Add to favorites"}</div></div><span class="mrow-chev">›</span></li>
        <li class="mrow" data-a="remove"><div class="mrow-main"><div class="mrow-title" style="color:${TC.acc}">Remove from workout</div></div><span class="mrow-chev">›</span></li>
      </ul>
      <div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button></div>`, (root) => {
      root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
      root.querySelectorAll("[data-a]").forEach(li => li.addEventListener("click", () => {
        const a = li.getAttribute("data-a"); closeModal();
        if(a === "note") hvPush("notes", { idx: params.idx });
        if(a === "replace") hvPush("search", { replace: params.idx });
        if(a === "fav"){ const f = state.favLifts = state.favLifts || []; const i = f.indexOf(e.name); if(i >= 0) f.splice(i, 1); else f.unshift(e.name); save(); toast(i >= 0 ? "Removed" : "Favorited", "cyan"); }
        if(a === "remove"){ p.exercises.splice(params.idx, 1); save(); _wkSyncLog(dateKey, e.name); hvBack(); }
      }));
    });
  };
  const readSet = (row) => {
    const i = +row.getAttribute("data-si"), s = e.sets[i];
    // clamp: 9999 lb or 500 reps poisons every PR and 1RM estimate downstream
    const LIM = { weight:[0, 2000], reps:[0, 200], durationMin:[0, 600], incline:[0, 40] };
    row.querySelectorAll(".hv-in").forEach(inp => {
      const f = inp.getAttribute("data-f"); let v = parseFloat(inp.value);
      if(!isNaN(v) && LIM[f]){ const c = Math.min(LIM[f][1], Math.max(LIM[f][0], v)); if(c !== v){ v = c; inp.value = c; } }
      s[f] = isNaN(v) ? (f === "weight" ? 0 : null) : v;
    });
    return s;
  };
  o.querySelectorAll(".hv-set[data-si] .hv-in").forEach(inp => inp.addEventListener("change", () => {
    const row = inp.closest(".hv-set"), s = readSet(row);
    s.touched = true; save();
    if(s.done) _wkSyncLog(dateKey, e.name);
  }));
  o.querySelectorAll("[data-tick]").forEach(b => b.addEventListener("click", () => {
    const row = b.closest(".hv-set"), i = +row.getAttribute("data-si");
    const s = readSet(row);
    if(!s.done && !cardio && !s.reps){ toast("How many reps?", "pink"); row.querySelector('[data-f="reps"]').focus(); return; }
    s.done = !s.done;
    if(!s.done) delete s.pr;
    _wkSyncLog(dateKey, e.name);
    if(s.done && !s.warmup){
      const next = e.sets.slice(i + 1).find(x => !x.done);
      hvPush("rest", { idx: params.idx, next: next ? { n: e.sets.indexOf(next) + 1, weight: next.weight, reps: next.reps } : null });
    } else hvRender();
  }));
  const warmEl = o.querySelector("#hvWarm");
  if(warmEl) warmEl.onclick = () => {
    const on = e.sets.some(s => s.warmup);
    e.sets.forEach((s, i) => { if(on) delete s.warmup; else if(i < 2) s.warmup = true; });
    save(); _wkSyncLog(dateKey, e.name); hvRender();
  };
  const addSetEl = o.querySelector("#hvAddSet");
  if(addSetEl) addSetEl.onclick = () => {
    const last = e.sets[e.sets.length - 1];
    e.sets.push(cardio ? { durationMin: last ? last.durationMin : null, incline: last ? last.incline : null, done:false }
                       : { reps: last ? last.reps : 10, weight: last ? last.weight : 0, done:false });
    save(); hvRender();
  };
  o.querySelectorAll("[data-step]").forEach(b => b.addEventListener("click", () => {
    const f = b.getAttribute("data-step"), d = +b.getAttribute("data-d");
    let s = e.sets.find(x => !x.done);
    if(!s){ s = { reps: 10, weight: 0, done:false }; e.sets.push(s); }
    s[f] = Math.max(0, (+s[f] || 0) + d);
    save(); hvRender();
  }));
  o.querySelectorAll("[data-day]").forEach(b => b.addEventListener("click", () => {
    const k = b.getAttribute("data-day");
    const pk = _wkGet(k); const idx = pk.exercises.findIndex(x => x.name === e.name);
    if(idx >= 0) hvOpen(k, "sets", { idx }); else { pk.exercises.push({ name: e.name, sets: [] }); save(); hvOpen(k, "sets", { idx: pk.exercises.length - 1 }); }
  }));
};

// ---- 4. REST TIMER ---------------------------------------------------
// Counts down in-app with a ring, bell toggle, ±15s, Skip / Stop, and
// "Next Up". Fires a beep, a vibration, and a Notification if permitted.
// HONEST LIMIT: on an iPhone the page's timers stop when the app is
// backgrounded; a background alert needs web push from a server. Until
// that exists this works while the app is open, and says so.
let _hvRest = { end: 0, total: 0, iv: null, fired: false };
function _hvBeep(){
  try{
    const AC = window.AudioContext || window.webkitAudioContext; if(!AC) return;
    const ctx = new AC(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = "sine"; o.frequency.value = 880; g.gain.value = 0.001;
    o.connect(g); g.connect(ctx.destination); o.start();
    g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    o.stop(ctx.currentTime + 0.65);
  }catch(e){ _report("caught", e); }
}
function _hvRestFire(){
  if(_hvRest.fired) return; _hvRest.fired = true;
  if(state.restSound !== false) _hvBeep();
  try{ if(navigator.vibrate) navigator.vibrate([200, 100, 200]); }catch(e){ _report("caught", e); }
  try{ if("Notification" in window && Notification.permission === "granted") new Notification("Rest over", { body: "Next set.", silent: state.restSound === false }); }catch(e){ _report("caught", e); }
}
HV_SCREENS.rest = (dateKey, params) => {
  const total = state.restDefault || 90;
  const p = _wkGet(dateKey), e = p.exercises[params.idx];
  const nx = params.next;
  const size = 220, sw = 14, r = size / 2 - sw / 2, C = 2 * Math.PI * r;
  return `<div class="hv-rest">
    <div class="hv-rest-top"><button type="button" class="hv-link pink" data-hv-back>Close</button><button type="button" class="hv-link" id="hvSkip">Skip</button></div>
    <div class="hv-rest-lbl">Rest</div>
    <div class="hv-rest-ring">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs><linearGradient id="hvRestG" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${size}" y2="${size}"><stop offset="0" stop-color="${TC.acc2}"/><stop offset="1" stop-color="${TC.acc}"/></linearGradient></defs>
        <circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${TC.cell}" stroke-width="${sw}"/>
        <circle id="hvRestArc" cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="url(#hvRestG)" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${C.toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="0" transform="rotate(-90 ${size/2} ${size/2})"/></svg>
      <div class="hv-rest-time" id="hvRestTime">${_fmtClock(total)}</div>
    </div>
    <div class="hv-rest-adj"><button type="button" data-adj="-15">−15s</button><button type="button" class="hv-bell ${state.restSound === false ? "off" : ""}" id="hvBell" aria-label="Sound">${state.restSound === false ? HV_I.bellOff : HV_I.bell}</button><button type="button" data-adj="15">+15s</button></div>
    <button type="button" class="hv-outline" id="hvStop">Stop</button>
    ${nx ? `<div class="hv-next"><div class="hv-next-h">Next Up</div>
      <div class="hv-next-card">${_wkThumb(e.name)}<div><b>Set ${nx.n}</b><span>${nx.weight || "BW"}${nx.weight ? " " + unit() : ""} × ${nx.reps || "—"} reps</span><span>${escape(e.name)}</span></div></div></div>` : `<div class="hv-next"><div class="hv-next-h">Last set logged</div></div>`}
    <div class="hv-rest-note">Alerts work while the app is open.</div>
  </div>`;
};
HV_BIND.rest = (o, dateKey, params) => {
  const total = state.restDefault || 90;
  _hvRest = { end: Date.now() + total * 1000, total, iv: null, fired: false };
  const arc = o.querySelector("#hvRestArc"), C = parseFloat(arc.getAttribute("stroke-dasharray"));
  const tick = () => {
    const left = Math.max(0, Math.ceil((_hvRest.end - Date.now()) / 1000));
    const t = o.querySelector("#hvRestTime"); if(t) t.textContent = _fmtClock(left);
    arc.setAttribute("stroke-dashoffset", (C * (1 - left / _hvRest.total)).toFixed(2));
    if(left <= 0){ clearInterval(_hvRest.iv); _hvRestFire(); }
  };
  tick(); _hvRest.iv = setInterval(tick, 250);
  HV.timer = _hvRest.iv;
  const done = () => { clearInterval(_hvRest.iv); hvBack(); };
  o.querySelector("#hvSkip").onclick = done;
  o.querySelector("#hvStop").onclick = done;
  o.querySelectorAll("[data-adj]").forEach(b => b.addEventListener("click", () => {
    const d = +b.getAttribute("data-adj");
    _hvRest.end += d * 1000; _hvRest.total = Math.max(15, _hvRest.total + d);
    state.restDefault = Math.max(15, (state.restDefault || 90) + d); save(); tick();
  }));
  o.querySelector("#hvBell").onclick = () => { state.restSound = state.restSound === false ? true : false; save(); hvRender(); };
  try{ if(!DEMO && "Notification" in window && Notification.permission === "default") Notification.requestPermission(); }catch(e){ _report("caught", e); }
};

// ---- 5. FINISH -------------------------------------------------------
HV_SCREENS.finish = (dateKey) => {
  const p = _wkGet(dateKey), st = _wkStats(dateKey);
  return `<div class="hv-finish">
    <i class="hv-trophy">${HV_I.trophy}</i>
    <h1>Workout Complete!</h1>
    <div class="hv-finish-sub">${escape(p.type)}</div>
    <div class="hv-tiles two">
      <div><b>${_fmtClock(st.secs)}</b><span>Duration</span></div>
      <div><b>${st.sets}</b><span>Working Sets</span></div>
      <div><b>${st.vol >= 1000 ? (st.vol / 1000).toFixed(1) + "K" : Math.round(st.vol)}</b><span>Total Volume</span></div>
      <div><b>${st.prs}</b><span>PR${st.prs === 1 ? "" : "s"}</span></div>
    </div>
    <button type="button" class="hv-cta" id="hvSave">Save Workout</button>
    <button type="button" class="hv-outline" id="hvNote">Add Note</button>
    <button type="button" class="hv-outline" id="hvShare">Share</button>
    <button type="button" class="hv-link" data-hv-back>Back to workout</button>
  </div>`;
};
HV_BIND.finish = (o, dateKey) => {
  const p = _wkGet(dateKey);
  o.querySelector("#hvSave").onclick = () => {
    // THE LOST WORKOUT rule (v37): anything she typed is saved, ticked or not.
    let swept = 0;
    p.exercises.forEach(e => {
      let changed = false;
      e.sets.forEach(s => { if(!s.done && s.touched && !s.warmup && (s.reps || s.durationMin)){ s.done = true; changed = true; swept++; } });
      if(changed) _wkSyncLog(dateKey, e.name);
    });
    if(swept) toast(`Saved ${swept} set${swept === 1 ? "" : "s"} you'd typed but not ticked`, "cyan");
    const st = _wkStats(dateKey);
    p.durationMin = st.mins; delete p.startedAt; p.done = true;
    const day = dayObj(dateKey);
    if(!day.workoutSession) day.workoutSession = { exercises: {} };
    day.workoutSession.durationMin = st.mins;
    const lines = planLinesFor(dateKey); if(lines.length){ lines[0].done = true; setPlanLines(dateKey, lines); }
    save(); hvClose();
    toast(`${p.type} saved · ${st.sets} sets · ${st.mins} min`, "cyan");
  };
  o.querySelector("#hvNote").onclick = () => hvPush("notes");
  o.querySelector("#hvShare").onclick = () => hvShare(dateKey);
};

// ---- 7. ADD / SEARCH EXERCISE ---------------------------------------
HV_SCREENS.search = (dateKey, params) => {
  const chip = params.chip || "all";
  return `<div class="hv-searchbar">
      <label class="hv-search">${HV_I.search}<input type="search" id="hvQ" placeholder="Search exercises..." autocomplete="off" value="${escape(params.q || "")}"></label>
      <button type="button" class="hv-link pink" data-hv-back>Cancel</button>
    </div>
    <div class="hv-chips">${[["all","All"],["fav","Favorites"],["custom","Custom"]].map(([id, l]) => `<button type="button" class="${id === chip ? "on" : ""}" data-chip="${id}">${l}</button>`).join("")}</div>
    <div class="hv-body" id="hvResults"></div>`;
};
HV_BIND.search = (o, dateKey, params) => {
  const p = _wkGet(dateKey);
  const list = o.querySelector("#hvResults"), q = o.querySelector("#hvQ");
  const pool = () => {
    const chip = params.chip || "all";
    if(chip === "fav") return (state.favLifts || []).slice();
    if(chip === "custom") return (state.customExercises || []).slice();
    return allLibraryExercises();
  };
  const paint = () => {
    const term = (q.value || "").trim().toLowerCase();
    const hits = pool().filter(n => !term || n.toLowerCase().includes(term)).slice(0, 80);
    list.innerHTML = hits.length ? hits.map(n => `
      <button type="button" class="hv-ex" data-pick="${escape(n)}">
        ${_wkThumb(n)}
        <div class="hv-ex-m"><b>${escape(n)}</b><span>${escape(((partsForExercise(n) || [])[0] || "movement").replace(/^./, c => c.toUpperCase()))}</span></div>
        <i class="hv-handle">${HV_I.handle}</i>
      </button>`).join("")
    : `<div class="hv-empty">No match.${term ? ` <button type="button" class="hv-link pink" id="hvCustom">Add “${escape(q.value.trim())}”</button>` : ""}</div>`;
    list.querySelectorAll("[data-pick]").forEach(b => b.addEventListener("click", () => add(b.getAttribute("data-pick"))));
    const c = list.querySelector("#hvCustom"); if(c) c.onclick = () => { const n = q.value.trim(); state.customExercises = state.customExercises || []; if(!state.customExercises.includes(n)) state.customExercises.push(n); save(); add(n); };
  };
  const add = (n) => {
    if(typeof params.replace === "number"){
      const old = p.exercises[params.replace];
      if(old){ const oldName = old.name; old.name = n; old.sets = old.sets.map(s => ({ reps: s.reps, weight: s.weight, done:false })); save(); _wkSyncLog(dateKey, oldName); }
      hvBack(); return;
    }
    if(p.exercises.some(e => e.name === n)){ toast("Already in this workout", "cyan"); return; }
    p.exercises.push({ name: n, sets: [] }); save();
    if(!planLinesFor(dateKey).length) setPlanLines(dateKey, [{ id: uid(), text: p.type, done:false }]);
    hvBack();
  };
  let t = null; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(paint, 120); });
  o.querySelectorAll("[data-chip]").forEach(b => b.addEventListener("click", () => hvReplace("search", Object.assign({}, params, { chip: b.getAttribute("data-chip"), q: q.value }))));
  paint(); setTimeout(() => q.focus(), 80);
};

// ---- 8. REORDER / SUPERSET ---------------------------------------------
HV_SCREENS.edit = (dateKey) => {
  const p = _wkGet(dateKey);
  const rows = p.exercises.map((e, i) => `
    <div class="hv-ex drag ${e.group ? "grouped" : ""}" data-i="${i}" draggable="true">
      ${_wkThumb(e.name)}
      <div class="hv-ex-m"><b>${escape(e.name)}</b>${e.group ? `<span>${/^C/.test(e.group) ? "Circuit" : "Superset"} ${escape(e.group.replace(/^C/, ""))}</span>` : ""}</div>
      <button type="button" class="hv-handle" data-handle aria-label="Drag to reorder">${HV_I.handle}</button>
    </div>`).join("");
  return hvHead({ title:"Edit Workout", right:`<button type="button" class="hv-link pink" data-hv-back>Done</button>` }) + `
  <div class="hv-body">
    <div class="hv-exlist" id="hvDrag">${rows || `<div class="hv-empty">No exercises yet.</div>`}</div>
    <button type="button" class="hv-outline pink" id="hvAddEx2">${HV_I.plus}<span>Add Exercise</span></button>
    <button type="button" class="hv-outline purple" id="hvSuper">${HV_I.link}<span>Add Superset</span></button>
    <button type="button" class="hv-outline teal" id="hvCircuit">${HV_I.loop}<span>Add Circuit</span></button>
    ${p.exercises.some(e => e.group) ? `<button type="button" class="hv-link" id="hvUngroup">Clear supersets</button>` : ""}
  </div>`;
};
HV_BIND.edit = (o, dateKey) => {
  const p = _wkGet(dateKey);
  const list = o.querySelector("#hvDrag");
  // pointer drag reorder — works with touch, no library
  let dragI = null, ghost = null;
  const rowsEl = () => [...list.querySelectorAll(".hv-ex.drag")];
  list.querySelectorAll("[data-handle]").forEach(h => {
    h.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      const row = h.closest(".hv-ex"); dragI = +row.getAttribute("data-i");
      row.classList.add("lifting"); h.setPointerCapture(ev.pointerId);
      const move = (e2) => {
        const y = e2.clientY;
        const rs = rowsEl();
        const over = rs.findIndex(r => { const b = r.getBoundingClientRect(); return y >= b.top && y <= b.bottom; });
        if(over >= 0 && over !== dragI){
          const item = p.exercises.splice(dragI, 1)[0]; p.exercises.splice(over, 0, item);
          dragI = over; save();
          const scrollY = list.closest(".workout-overlay").scrollTop;
          o.innerHTML = HV_SCREENS.edit(dateKey); HV_BIND.edit(o, dateKey);
          o.scrollTop = scrollY;
          const nh = o.querySelectorAll("[data-handle]")[dragI];
          if(nh){ nh.closest(".hv-ex").classList.add("lifting"); try{ nh.setPointerCapture(e2.pointerId); }catch(x){} nh.addEventListener("pointermove", move); nh.addEventListener("pointerup", up, { once:true }); }
        }
      };
      const up = () => { h.removeEventListener("pointermove", move); rowsEl().forEach(r => r.classList.remove("lifting")); dragI = null; };
      h.addEventListener("pointermove", move); h.addEventListener("pointerup", up, { once:true }); h.addEventListener("pointercancel", up, { once:true });
    });
  });
  o.querySelector("#hvAddEx2").onclick = () => hvPush("search");
  const pickGroup = (kind) => {
    const letter = String.fromCharCode(65 + new Set(p.exercises.map(e => e.group).filter(Boolean)).size);
    const g = kind === "circuit" ? "C" + letter : letter;
    openModal(kind === "circuit" ? "Circuit — pick 3 or more" : "Superset — pick 2 or more", `
      <ul class="lrows">${p.exercises.map((e, i) => `<li class="mrow" data-i="${i}"><div class="mrow-main"><div class="mrow-title">${escape(e.name)}</div>${e.group ? `<div class="mrow-meta">in ${escape(e.group)}</div>` : ""}</div><span class="bw-check"></span></li>`).join("")}</ul>
      <div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-cyan" id="hvGroupOk">Group</button></div>`, (root) => {
      root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
      const sel = new Set();
      root.querySelectorAll("[data-i]").forEach(li => li.addEventListener("click", () => { const i = +li.getAttribute("data-i"); if(sel.has(i)) sel.delete(i); else sel.add(i); li.classList.toggle("sel", sel.has(i)); li.classList.toggle("bw-row", true); }));
      root.querySelector("#hvGroupOk").onclick = () => {
        const need = kind === "circuit" ? 3 : 2;
        if(sel.size < need){ toast(`Pick at least ${need}`, "pink"); return; }
        // grouped exercises sit together, in their current order
        const chosen = [...sel].sort((a, b) => a - b).map(i => p.exercises[i]);
        chosen.forEach(e => e.group = g);
        const rest = p.exercises.filter(e => !chosen.includes(e));
        const at = Math.min(...[...sel]);
        p.exercises = [...rest.slice(0, at), ...chosen, ...rest.slice(at)];
        save(); closeModal(); hvRender();
      };
    });
  };
  o.querySelector("#hvSuper").onclick = () => pickGroup("superset");
  o.querySelector("#hvCircuit").onclick = () => pickGroup("circuit");
  const ug = o.querySelector("#hvUngroup"); if(ug) ug.onclick = () => { p.exercises.forEach(e => delete e.group); save(); hvRender(); };
};

// ---- 9. NOTES ------------------------------------------------------------
HV_SCREENS.notes = (dateKey, params) => {
  const p = _wkGet(dateKey);
  const ex = typeof params.idx === "number" ? p.exercises[params.idx] : null;
  return hvHead({ title: ex ? ex.name : "Notes", right:`<button type="button" class="hv-link pink" id="hvNotesSave">Save</button>` }) + `
  <div class="hv-body">
    <textarea class="hv-notes tall" id="hvNotesTa" placeholder="${ex ? "Cues, seat height, what to change…" : "Felt strong today. Bench felt good. Increase to 140 next week."}">${escape(ex ? (ex.note || "") : (p.notes || ""))}</textarea>
  </div>`;
};
HV_BIND.notes = (o, dateKey, params) => {
  const p = _wkGet(dateKey);
  const ta = o.querySelector("#hvNotesTa"); setTimeout(() => ta.focus(), 80);
  o.querySelector("#hvNotesSave").onclick = () => {
    const v = ta.value.trim();
    if(typeof params.idx === "number"){ const ex = p.exercises[params.idx]; if(ex){ if(v) ex.note = v; else delete ex.note; } }
    else { if(v) p.notes = v; else delete p.notes; }
    save(); toast("Saved", "cyan"); hvBack();
  };
};

// ---- 10. MORE OPTIONS ---------------------------------------------------
HV_SCREENS.more = (dateKey) => {
  const p = _wkGet(dateKey);
  const li = (a, ic, l, danger) => `<button type="button" class="hv-li ${danger ? "danger" : ""}" data-act="${a}"><i>${ic}</i><div><b>${l}</b></div>${danger ? "" : HV_I.chev}</button>`;
  return hvHead({ title: p.type }) + `
  <div class="hv-body"><div class="hv-list">
    ${li("rename", HV_I.pencil, "Edit Workout Name")}
    ${li("move", HV_I.cal, "Move to Different Day")}
    ${li("dup", HV_I.copy, "Duplicate Workout")}
    ${li("template", HV_I.bookmark, "Save as Template")}
    ${li("replace", HV_I.swap, "Replace Exercises")}
    ${li("note", HV_I.note, "Add Note")}
    ${li("stats", HV_I.bars, "View Stats")}
    ${li("share", HV_I.share, "Share Workout")}
    ${li("delete", HV_I.trash, "Delete Workout", true)}
  </div></div>`;
};
HV_BIND.more = (o, dateKey) => {
  const p = _wkGet(dateKey);
  const pickDate = (title, cb) => openModal(title, `
    <label class="sfield-lbl"><span>Day</span><input id="hvDate" type="date" value="${dateKey}"></label>
    <div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-cyan" id="hvDateOk">OK</button></div>`, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    root.querySelector("#hvDateOk").onclick = () => { const v = root.querySelector("#hvDate").value; if(!v || v === dateKey){ closeModal(); return; } closeModal(); cb(v); };
  });
  o.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => {
    const a = b.getAttribute("data-act");
    if(a === "rename") openNameModal({ title:"Workout name", value:p.type, cta:"Save" }, (v) => { p.type = v; const l = planLinesFor(dateKey); if(l.length){ l[0].text = v; setPlanLines(dateKey, l); } save(); hvRender(); });
    if(a === "move") pickDate("Move to which day?", (to) => {
      const src = _dayPlanRef(dateKey), dst = _dayPlanRef(to);
      dst.plan[dst.wk][dst.dn] = src.plan[src.wk][src.dn]; delete src.plan[src.wk][src.dn];
      const names = p.exercises.map(e => e.name);
      const from = state.days[dateKey]; if(from && from.sessions){ const mv = from.sessions.filter(x => names.includes(x.name)); from.sessions = from.sessions.filter(x => !names.includes(x.name)); const td = dayObj(to); td.sessions = (td.sessions || []).concat(mv); }
      save(); hvOpen(to, "select");
    });
    if(a === "dup") pickDate("Duplicate to which day?", (to) => {
      const dst = _dayPlanRef(to);
      dst.plan[dst.wk][dst.dn] = { type: p.type, lines: [{ id: uid(), text: p.type, done:false }], exercises: p.exercises.map(e => ({ name: e.name, group: e.group, sets: e.sets.map(s => ({ reps: s.reps, weight: s.weight, done:false })) })) };
      save(); toast(`Copied to ${fmtDate(to)}`, "cyan"); hvBack();
    });
    if(a === "template"){ const lib = getWorkoutLib(); lib.push({ id: uid(), name: p.type, exercises: p.exercises.map(e => ({ name: e.name, scheme: e.sets.length ? `${e.sets.length}x${e.sets[0].reps || ""}` : "" })) }); save(); toast("Saved as a template", "cyan"); hvBack(); }
    if(a === "replace") openBuildWorkout(dateKey, p.exercises.map(e => e.name), (picked) => { const by = {}; p.exercises.forEach(e => by[e.name] = e); p.exercises = picked.map(n => by[n] || { name: n, sets: [] }); save(); hvRender(); });
    if(a === "note") hvPush("notes");
    if(a === "stats"){ hvClose(); go("fitness"); }
    if(a === "share") hvShare(dateKey);
    if(a === "delete") confirmDestructive({ title:"Delete this workout?", body:`${p.type} on ${fmtDate(dateKey)}, including anything logged for it.`, cta:"Delete" }, () => {
      const names = p.exercises.map(e => e.name);
      const day = state.days[dateKey]; if(day) day.sessions = (day.sessions || []).filter(x => !names.includes(x.name));
      const r = _dayPlanRef(dateKey); delete r.plan[r.wk][r.dn]; save(); hvClose();
    });
  }));
};


// =================================================================
// v48 EXERCISE LIBRARY — free-exercise-db, public domain. 873 movements
// with photos, primary/secondary muscles and equipment. Our own names
// and the muscle resolver still win where we have them; the library
// fills everything else. Lookup is by lowercase name.
// =================================================================
const _LIB_STOP = new Set(["the","a","of","with","and","on","in","to","machine","exercise"]);
const _LIB_SYN = {
  "back squat":["squat","barbell squat","barbell back squat"], "barbell squat":["squat","back squat","barbell back squat"], "squat":["squat","barbell squat"],
  "bench press":["bench press","barbell bench press","barbell bench press - medium grip"], "barbell bench press":["bench press","barbell bench press - medium grip"],
  "deadlift":["deadlift","barbell deadlift"], "rdl":["romanian deadlift"], "hip thrust":["hip thrust","barbell hip thrust"],
  "lat pulldown":["lat pulldown","wide-grip lat pulldown"], "shoulder press":["overhead press","dumbbell shoulder press"], "overhead press":["overhead press","standing military press"],
  "leg curl":["lying leg curl","lying leg curls","seated leg curl"], "leg extension":["leg extension","leg extensions"], "cable tricep pushdown":["tricep pushdown","triceps pushdown"], "tricep pushdown":["tricep pushdown","triceps pushdown"],
  "seated cable row":["seated cable row","seated cable rows"], "pec deck":["pec deck","butterfly"], "cable fly":["cable fly","cable crossover"], "hip abductor":["hip abduction","thigh abductor"],
  "hip adductor":["hip adduction","thigh adductor"], "calf raise":["standing calf raise","standing calf raises"], "dips":["dip","dips","dips - triceps version"], "pull-up":["pull-up","pullups"], "pull up":["pull-up","pullups"],
  "push-up":["push-up","pushups"], "push up":["push-up","pushups"], "chin-up":["chin-up","chin up"], "face pull":["face pull","face pulls"] };
// Words that CHANGE the movement. A library name may not carry one of these
// unless ours does too — her rule: never substitute a visually similar
// exercise for a different one. Show the placeholder instead.
const _LIB_HARD = new Set(["barbell","dumbbell","kettlebell","cable","machine","smith","ez","trx","band","bands","ring","rings","medicine","ball",
  "incline","decline","seated","standing","lying","single","one","alternating","reverse","front","back","sumo","bulgarian","split","box","jump",
  "assisted","weighted","wide","close","neutral","overhead","behind","pause","paused","tempo","deficit","pin"]);
// Words that do NOT change the movement — safe to drop and retry.
const _LIB_SOFT = /\b(pause|paused|tempo|deficit|pin|regular|basic|classic|standard)\b/g;
function _libToks(n){ return n.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(t => t && !_LIB_STOP.has(t)); }
function _libMatch(idx, key){
  if(idx.by[key]) return idx.by[key];
  if(key in idx.fuzz) return idx.fuzz[key];
  let hit = null;
  if(_LIB_SYN[key]) for(const cand of _LIB_SYN[key]){ if(idx.by[cand]){ hit = idx.by[cand]; break; } }
  if(!hit){
    const mine = _libToks(key), mineSet = new Set(mine);
    if(mine.length){
      let best = null;
      idx.tok.forEach(([x, set]) => {
        if(x.c === "stretching" || x.st) return;
        const covered = mine.every(t => set.has(t) || [...set].some(w => w.startsWith(t) && t.length >= 4));
        if(!covered) return;
        // extra words in the library name must not change the movement
        const extra = [...set].filter(w => !mineSet.has(w) && !mine.some(t => w.startsWith(t) && t.length >= 4));
        if(extra.some(w => _LIB_HARD.has(w))) return;
        const exact = extra.length === 0;
        if(!best || (exact && !best[2]) || (exact === !!best[2] && set.size < best[1].size)) best = [x, set, exact];
      });
      hit = best ? best[0] : null;
    }
  }
  if(!hit){ const base = key.replace(_LIB_SOFT, " ").replace(/\s+/g, " ").trim(); if(base && base !== key) hit = _libMatch(idx, base); }
  idx.fuzz[key] = hit || null;
  return hit;
}
function _libIndex(list){ const idx = { by:{}, tok:[], fuzz:{} }; list.forEach(x => { idx.by[x.n.toLowerCase()] = x; idx.tok.push([x, new Set(_libToks(x.n))]); }); return idx; }
let _EXDB_IDX = null, _REPDB_IDX = null, _BRYL_IDX = null;
function brylGet(name){
  if(!window.BRYL) return null;
  if(!_BRYL_IDX) _BRYL_IDX = _libIndex(window.BRYL);
  const key = (name || "").toLowerCase().trim(); return key ? _libMatch(_BRYL_IDX, key) : null;
}
function brylArt(name){ const x = brylGet(name); return x && x.f ? window.BRYL_IMG(x.f) : null; }
const _BRYL_PART = { chest:"chest", back:"back", lats:"back", traps:"back", "lower back":"back", shoulders:"shoulders", biceps:"arms", triceps:"arms", forearms:"arms",
  quadriceps:"legs", quads:"legs", hamstrings:"legs", calves:"legs", glutes:"glutes", abs:"core", core:"core", obliques:"core", "hip flexors":"legs", adductors:"legs", abductors:"legs" };
function exdbGet(name){
  if(!window.EXDB) return null;
  if(!_EXDB_IDX) _EXDB_IDX = _libIndex(window.EXDB);
  const key = (name || "").toLowerCase().trim(); return key ? _libMatch(_EXDB_IDX, key) : null;
}
function repdbGet(name){
  if(!window.REPDB) return null;
  if(!_REPDB_IDX) _REPDB_IDX = _libIndex(window.REPDB);
  const key = (name || "").toLowerCase().trim(); return key ? _libMatch(_REPDB_IDX, key) : null;
}
// RepDB anatomy -> our seven parts
const _REPDB_PART = { gluteus_maximus:"glutes", gluteus_medius:"glutes", gluteus_minimus:"glutes", quadriceps:"legs", hamstrings:"legs",
  gastrocnemius:"legs", soleus:"legs", adductors:"legs", abductors:"legs", hip_flexors:"legs", tibialis_anterior:"legs",
  pectoralis_major:"chest", pectoralis_minor:"chest", serratus_anterior:"chest", latissimus_dorsi:"back", trapezius:"back", rhomboids:"back",
  erector_spinae:"back", teres_major:"back", anterior_deltoid:"shoulders", lateral_deltoid:"shoulders", posterior_deltoid:"shoulders", rotator_cuff:"shoulders",
  biceps_brachii:"arms", brachialis:"arms", brachioradialis:"arms", triceps_brachii:"arms", forearm_flexors:"arms", forearm_extensors:"arms",
  rectus_abdominis:"core", obliques:"core", transverse_abdominis:"core" };
function repdbParts(name){
  const x = repdbGet(name); if(!x) return null;
  const out = []; (x.p || []).concat(x.s || []).forEach(m => { const pt = _REPDB_PART[m]; if(pt && !out.includes(pt)) out.push(pt); });
  return out.length ? out : null;
}
const _EXDB_PART = {
  quadriceps:"legs", hamstrings:"legs", calves:"legs", adductors:"legs", abductors:"legs",
  glutes:"glutes", chest:"chest", lats:"back", "middle back":"back", "lower back":"back", traps:"back",
  shoulders:"shoulders", biceps:"arms", triceps:"arms", forearms:"arms", abdominals:"core", neck:"shoulders",
};
function exdbParts(name){
  const x = exdbGet(name); if(!x) return null;
  const out = []; (x.p || []).concat(x.s || []).forEach(m => { const pt = _EXDB_PART[m]; if(pt && !out.includes(pt)) out.push(pt); });
  return out.length ? out : null;
}
const _EXDB_EQUIP = { barbell:"Barbell", dumbbell:"Dumbbell", cable:"Cable", machine:"Machine", "body only":"Bodyweight",
  kettlebells:"Kettlebell", bands:"Bands", "medicine ball":"Medicine ball", "exercise ball":"Exercise ball", "e-z curl bar":"EZ bar", "foam roll":"Foam roller" };
function exdbEquip(name){ const x = exdbGet(name); return x && _EXDB_EQUIP[x.e] || null; }


// =================================================================
// v53 LIFTS — a read-only page, by lift. "Show the PR, click it, see the
// date, reps and volume by date." Reads day.sessions only; writes nothing.
//   list:  every lift ever logged — best set · est 1RM · last done
//   detail: PR tiles, then every session by date with sets, volume, best
// =================================================================
function _liftIndex(){
  const by = {};
  Object.keys(state.days).forEach(k => {
    ((state.days[k] || {}).sessions || []).forEach(x => {
      if(x.type === "cardio" || !x.name || !x.reps) return;
      const L = by[x.name] = by[x.name] || { name:x.name, days:{}, sessions:0 };
      const D = L.days[k] = L.days[k] || { date:k, sets:[] };
      D.sets.push({ weight:x.weight || 0, reps:x.reps, est:_epley(x.weight, x.reps) });
    });
  });
  Object.values(by).forEach(L => {
    const days = Object.values(L.days).sort((a, b) => b.date.localeCompare(a.date));
    days.forEach(D => {
      D.volume = D.sets.reduce((n, s) => n + s.weight * s.reps, 0);
      D.top = D.sets.reduce((b, s) => s.weight > b.weight || (s.weight === b.weight && s.reps > b.reps) ? s : b, D.sets[0]);
      D.est = Math.max(...D.sets.map(s => s.est));
    });
    L.list = days; L.sessions = days.length; L.last = days[0].date;
    L.heaviest = days.reduce((b, D) => !b || D.top.weight > b.top.weight || (D.top.weight === b.top.weight && D.top.reps > b.top.reps) ? D : b, null);
    L.bestEst = days.reduce((b, D) => !b || D.est > b.est ? D : b, null);
    L.bestVol = days.reduce((b, D) => !b || D.volume > b.volume ? D : b, null);
    L.mostReps = days.flatMap(D => D.sets.map(s => Object.assign({ date:D.date }, s))).reduce((b, s) => !b || s.reps > b.reps ? s : b, null);
  });
  return by;
}
function renderLifts(){
  const root = document.getElementById("lifts");
  if(!root) return;
  const ui = state.ui = state.ui || {};
  const idx = _liftIndex();
  const sel = ui.liftsSel && idx[ui.liftsSel] ? idx[ui.liftsSel] : null;
  const fmtK = (n) => n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(Math.round(n));

  if(sel){
    const L = sel;
    const rows = L.list.map(D => {
      const isPR = D.date === L.heaviest.date, isEst = D.date === L.bestEst.date;
      return `<button type="button" class="lf-day ${isPR ? "pr" : ""}" data-date="${D.date}">
        <div class="lf-day-l"><b>${fmtDate(D.date)}</b><span>${D.sets.map(s => `${s.weight || "BW"}×${s.reps}`).join(", ")}</span></div>
        <div class="lf-day-r"><b>${D.top.weight || "BW"}<small>${D.top.weight ? " " + unit() : ""} × ${D.top.reps}</small></b><span>${fmtK(D.volume)} ${unit()} vol${isPR ? " · PR" : isEst ? " · best est" : ""}</span></div>
      </button>`;
    }).join("");
    root.innerHTML = `
      <div class="view-head"><div><button type="button" class="lf-back" id="lfBack">${HV_I.back}</button><h1 class="view-h1">${escape(L.name)}</h1></div></div>
      <div class="lf-hero">${exTile(L.name, "lf-tile")}<div><b>${L.sessions} session${L.sessions === 1 ? "" : "s"}</b><span>Last ${fmtDate(L.last)}</span></div></div>
      ${emphasisPanelHtml(L.name)}
      <div class="lf-tiles">
        <div><b>${L.heaviest.top.weight || "BW"}<small>${L.heaviest.top.weight ? " " + unit() : ""}</small></b><span>Heaviest · ×${L.heaviest.top.reps}</span><i>${fmtDate(L.heaviest.date)}</i></div>
        <div><b>${Math.round(L.bestEst.est)}<small> ${unit()}</small></b><span>Est. 1RM</span><i>${fmtDate(L.bestEst.date)}</i></div>
        <div><b>${fmtK(L.bestVol.volume)}<small> ${unit()}</small></b><span>Best session vol</span><i>${fmtDate(L.bestVol.date)}</i></div>
        <div><b>${L.mostReps.reps}</b><span>Most reps · ${L.mostReps.weight || "BW"}${L.mostReps.weight ? " " + unit() : ""}</span><i>${fmtDate(L.mostReps.date)}</i></div>
      </div>
      <div class="lf-h">By date</div>
      <div class="lf-days">${rows}</div>`;
    root.querySelector("#lfBack").onclick = () => { delete ui.liftsSel; save(); renderLifts(); };
    root.querySelectorAll("[data-date]").forEach(b => b.addEventListener("click", () => {
      // READ-ONLY page: look the day up without creating a plan for it.
      const k = b.getAttribute("data-date");
      const pk = _dayPlan(k); const i = pk && pk.exercises ? pk.exercises.findIndex(e => e.name === L.name) : -1;
      if(i >= 0) hvOpen(k, "sets", { idx:i, tab:"history" }); else { currentDate = k; openDaySheet(k); }
    }));
    return;
  }

  const sort = ui.liftsSort || "recent", q = (ui.liftsQ || "").toLowerCase();
  let lifts = Object.values(idx).filter(L => !q || L.name.toLowerCase().includes(q));
  if(sort === "heaviest") lifts.sort((a, b) => b.heaviest.top.weight - a.heaviest.top.weight);
  else if(sort === "az")  lifts.sort((a, b) => a.name.localeCompare(b.name));
  else lifts.sort((a, b) => b.last.localeCompare(a.last));
  root.innerHTML = `
    <div class="view-head"><div><h1 class="view-h1">Lifts</h1></div></div>
    <label class="hv-search lf-search">${HV_I.search}<input type="search" id="lfQ" placeholder="Search lifts" value="${escape(ui.liftsQ || "")}" autocomplete="off"></label>
    <div class="hm-seg lf-seg" id="lfSort">${[["recent","Recent"],["heaviest","Heaviest"],["az","A–Z"]].map(([id, l]) => `<button type="button" class="${id === sort ? "on" : ""}" data-sort="${id}">${l}</button>`).join("")}</div>
    ${lifts.length ? `<ul class="lrows lf-list">${lifts.map(L => mrowHtml({
        attr:`data-lift="${escape(L.name)}"`, thumb: exTile(L.name, "mrow-thumb"),
        eyebrow:`${L.sessions} session${L.sessions === 1 ? "" : "s"} · last ${fmtDate(L.last)}`,
        title:L.name,
        meta:`Best ${L.heaviest.top.weight || "BW"}${L.heaviest.top.weight ? " " + unit() : ""} × ${L.heaviest.top.reps} · ${fmtDate(L.heaviest.date)}`,
      })).join("")}</ul>`
      : `<div class="hv-empty">${q ? "No lift called that." : "No lifts logged yet."}</div>`}`;
  root.querySelector("#lfQ").addEventListener("input", (e) => { ui.liftsQ = e.target.value; const v = e.target.value; renderLifts(); const i2 = root.querySelector("#lfQ"); if(i2){ i2.focus(); i2.setSelectionRange(v.length, v.length); } });
  root.querySelectorAll("[data-sort]").forEach(b => b.addEventListener("click", () => { ui.liftsSort = b.getAttribute("data-sort"); save(); renderLifts(); }));
  root.querySelectorAll("[data-lift]").forEach(li => li.addEventListener("click", () => { ui.liftsSel = li.getAttribute("data-lift"); save(); renderLifts(); }));
}

// =================================================================
// ONE ADD-WORKOUT SHELL
// There were five different modals for "add a workout" — Log a lift, Log
// cardio, Log intervals, Add an exercise, Plan the day, plus Write it out —
// each with a different layout and no way to get between them. Reaching the
// same job from Home, from Fitness, or from inside a session gave three
// different screens. They now all wear the same tab strip and switching is
// one tap.
// =================================================================
const WORKOUT_TABS = [
  { id:"write",    label:"Write it out" },
  { id:"lift",     label:"One lift" },
  { id:"cardio",   label:"Cardio" },
];
function workoutTabsHtml(active){
  // "plan" prints its own day line right below, so it does not get a second
  // banner saying the same thing twice.
  const isSide = active === "interval";
  return `<div class="seg wk-tabs">
    ${WORKOUT_TABS.map(t => `<button type="button" class="seg-btn wk-tab ${t.id === active ? "active" : ""}" data-wktab="${t.id}">${t.label}</button>`).join("")}
  </div>
  ${isSide ? `<div class="wk-side">Interval blocks</div>` : ""}`;
}
// The two rarer jobs live at the BOTTOM of the sheet, not in the tab row.
function workoutFooterHtml(active){
  const bits = [];
  if(active !== "plan")     bits.push(`<button type="button" class="wk-more" data-wktab="plan">Plan a day ahead instead</button>`);
  if(active !== "interval") bits.push(`<button type="button" class="wk-more" data-wktab="interval">Log interval blocks</button>`);
  return bits.length ? `<div class="wk-foot">${bits.join("")}</div>` : "";
}
function bindWorkoutTabs(root, active, dateKey){
  const key = dateKey || currentDate;
  // The footer is appended here, not written into five modal bodies, so the
  // five sheets cannot drift apart again.
  if(!root.querySelector(".wk-foot")) root.insertAdjacentHTML("beforeend", workoutFooterHtml(active));
  root.querySelectorAll("[data-wktab]").forEach(b => b.addEventListener("click", () => {
    const to = b.getAttribute("data-wktab");
    if(to === active) return;
    closeModal();
    setTimeout(() => openWorkoutTab(to, key), 90);
  }));
}
// v39: there is ONE fitness screen. "There should be no other add
// fitness options outside this. This feeds all of it." Every tab, every
// old modal, every entry point lands on the day sheet. Write-it-out is
// the one exception — it is text entry, not a different add screen, and
// it writes into this same day.
function openWorkoutTab(tab, dateKey){
  const key = dateKey || currentDate;
  if(tab === "write") return openLogWorkoutText(key);
  return openDaySheet(key);
}
// The single entry point every screen should call.
function openAddWorkout(dateKey, tab){
  if(tab === "write") return openLogWorkoutText(dateKey || currentDate);
  openDaySheet(dateKey || currentDate);
}


// ---- Wire "Start workout" button on planner day cards ----
function getExerciseStats(liftName){
  const sets = [];
  Object.entries(state.days).forEach(([date, day]) => {
    (day.sessions || []).forEach(s => { if(s.name === liftName) sets.push({...s, date}); });
  });
  if(!sets.length) return null;
  const heaviest = sets.reduce((b,s) => !b || s.weight > b.weight ? s : b, null);
  const mostReps = sets.reduce((b,s) => !b || s.reps > b.reps ? s : b, null);
  const bestSetVol = sets.reduce((b,s) => {
    const v = s.weight * s.reps;
    return !b || v > (b.weight * b.reps) ? s : b;
  }, null);
  // Best session volume: sum of all sets per day for this lift, find max
  const byDay = {};
  sets.forEach(s => { byDay[s.date] = (byDay[s.date] || 0) + s.weight * s.reps; });
  const bestSession = Object.entries(byDay).sort((a,b)=>b[1]-a[1])[0];
  // True 1RM (any set with reps=1) vs projected (Epley)
  const true1RM = sets.filter(s => s.reps === 1).reduce((m,s) => Math.max(m, s.weight), 0);
  const proj1RM = sets.reduce((m,s) => {
    const e = Math.round(s.weight * (1 + s.reps/30));
    return Math.max(m, e);
  }, 0);
  // Delta vs 30 days ago
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 30);
  const oldProj = sets.filter(s => new Date(s.date) < cutoff).reduce((m,s) => Math.max(m, Math.round(s.weight*(1+s.reps/30))), 0);
  const delta = oldProj ? proj1RM - oldProj : 0;
  return { heaviest, mostReps, bestSetVol, bestSessionDate: bestSession?bestSession[0]:null, bestSessionVol: bestSession?bestSession[1]:0, true1RM, proj1RM, delta, total:sets.length };
}

// Hook into lift detail to add Hevy-style stats panel
// Pipeline step (extracted from a wrapper patch; composed at EOF).
function openLiftDetailStep_OpenLiftDetail(lift){
  const root = document.getElementById("liftsContent");
  if(!root) return;
  const stats = getExerciseStats(lift);
  if(!stats) return;
  // Insert after rep-grid
  const repGrid = root.querySelector(".rep-grid");
  if(!repGrid || root.querySelector(".lift-summary")) return;
  const summary = document.createElement("div");
  summary.className = "lift-summary";
  summary.innerHTML = `
    <div class="lift-section-h">Summary</div>
    <div class="lift-summary-grid">
      <div class="ls-cell"><div class="ls-lbl">Heaviest weight</div><div class="ls-val">${stats.heaviest.weight}${unit()}</div><div class="ls-sub">× ${stats.heaviest.reps} · ${fmtDate(stats.heaviest.date)}</div></div>
      <div class="ls-cell"><div class="ls-lbl">True 1RM</div><div class="ls-val">${stats.true1RM || "—"}${stats.true1RM?unit():""}</div><div class="ls-sub">${stats.true1RM ? "actual single" : "log a 1-rep set"}</div></div>
      <div class="ls-cell"><div class="ls-lbl">Projected 1RM</div><div class="ls-val">${stats.proj1RM}${unit()} ${stats.delta > 0 ? `<i class="ls-up">▲ ${stats.delta}</i>` : stats.delta < 0 ? `<i class="ls-dn">▼ ${Math.abs(stats.delta)}</i>` : ""}</div><div class="ls-sub">vs 30 days ago</div></div>
      <div class="ls-cell"><div class="ls-lbl">Best set volume</div><div class="ls-val">${Math.round(stats.bestSetVol.weight*stats.bestSetVol.reps)}${unit()}</div><div class="ls-sub">${stats.bestSetVol.weight}${unit()} × ${stats.bestSetVol.reps}</div></div>
      <div class="ls-cell"><div class="ls-lbl">Best session</div><div class="ls-val">${Math.round(stats.bestSessionVol)}${unit()}</div><div class="ls-sub">${stats.bestSessionDate ? fmtDate(stats.bestSessionDate) : "—"}</div></div>
      <div class="ls-cell"><div class="ls-lbl">Most reps</div><div class="ls-val">${stats.mostReps.reps}</div><div class="ls-sub">${stats.mostReps.weight}${unit()} · ${fmtDate(stats.mostReps.date)}</div></div>
    </div>
  `;
  repGrid.parentNode.insertBefore(summary, repGrid.nextSibling);
}


// =================================================================
// FIXES — day-strip swaps hub date (not popup), body part coverage
// =================================================================

// ---- Day strip click NOW changes the hub date instead of popup ----
let _hubViewDate = todayKey();
function setHubViewDate(dateKey){
  _hubViewDate = dateKey;
  currentDate = dateKey;
  if(typeof renderAll === "function") renderAll();
  // Visual: highlight selected day in strips
  document.querySelectorAll(".aw-day,.nw-day").forEach(d => {
    d.classList.toggle("selected", d.dataset.date === dateKey);
  });
}

// Override the prior delegated day-click (kept popup) — replace with hub-swap behavior
document.addEventListener("click", (e) => {
  const aw = e.target.closest(".aw-day, .nw-day");
  if(!aw) return;
  if(!aw.dataset.date) return;
  e.stopPropagation();
  e.preventDefault();
  setHubViewDate(aw.dataset.date);
}, true);

// "Today" indicator click in dashboard header returns to today
onReady(() => {
  const dash = document.getElementById("dashDate");
  if(dash){
    dash.style.cursor = "pointer";
    dash.title = "Click to return to today";
    dash.addEventListener("click", () => {
      setHubViewDate(todayKey());
      toast("Back to today", "cyan");
    });
  }
  // Add explicit "Today" button when viewing a different date
  const head = document.querySelector("#view-dashboard .view-head");
  if(head && !document.getElementById("dashTodayBtn")){
    const btn = document.createElement("button");
    btn.id = "dashTodayBtn";
    btn.className = "btn btn-ghost dash-today-btn hidden";
    btn.textContent = "← Today";
    btn.addEventListener("click", () => { setHubViewDate(todayKey()); btn.classList.add("hidden"); });
    head.querySelector(".view-head-actions").prepend(btn);
  }
});


// =================================================================
// BODY PART COVERAGE — accountability for hitting all muscle groups
// =================================================================
const BODY_PART_MAP = {
  // Squats / lower
  "back squat":["legs","glutes"], "front squat":["legs","glutes","core"],
  "box squat":["legs","glutes"], "front box squat":["legs","glutes"],
  "front pause squat":["legs","glutes"], "high bar back squat":["legs","glutes"],
  "low bar back squat":["legs","glutes"], "overhead squat":["legs","glutes","shoulders","core"],
  "pause squat":["legs","glutes"], "split squat":["legs","glutes"],
  "zercher squat":["legs","glutes","core"],
  // Deadlifts / posterior
  "deadlift":["back","legs","glutes"], "sumo deadlift":["legs","glutes","back"],
  "romanian deadlift":["back","glutes","legs"], "stiff-leg deadlift":["back","glutes","legs"],
  "trap-bar deadlift":["back","legs","glutes"], "deficit deadlift":["back","legs","glutes"],
  // Cleans / oly
  "clean":["legs","glutes","back","shoulders"], "power clean":["legs","glutes","back","shoulders"],
  "hang clean":["back","shoulders","legs"], "hang power clean":["back","shoulders","legs"],
  "squat clean":["legs","glutes","back","shoulders"], "clean pull":["back","legs"],
  "clean extension":["back","legs"], "block clean":["back","shoulders","legs"],
  // Snatches
  "snatch":["legs","glutes","back","shoulders"], "power snatch":["legs","back","shoulders"],
  "hang snatch":["back","shoulders"], "hang power snatch":["back","shoulders"],
  "squat snatch":["legs","glutes","back","shoulders"], "snatch pull":["back","legs"],
  "snatch balance":["shoulders","legs"], "block snatch":["back","shoulders"],
  // Press / chest+shoulders
  "strict press":["shoulders","arms"], "push press":["shoulders","legs","arms"],
  "push jerk":["shoulders","legs"], "split jerk":["shoulders","legs"],
  "bench press":["chest","arms","shoulders"], "incline bench press":["chest","shoulders","arms"],
  "close-grip bench":["chest","arms"], "db bench":["chest","arms","shoulders"],
  "db press":["shoulders","arms"],
  // Pull / back
  "pull-up":["back","arms"], "strict pull-up":["back","arms"], "weighted pull-up":["back","arms"],
  "chin-up":["back","arms"], "chest-to-bar":["back","arms"],
  "muscle-up":["back","arms","chest"], "bent row":["back","arms"], "pendlay row":["back","arms"],
  // Other
  "thruster":["legs","glutes","shoulders","arms"], "hip thrust":["glutes","legs"],
  "good morning":["back","glutes","legs"], "clean & jerk":["legs","glutes","back","shoulders"],
  "floor press":["chest","arms"]
};
const ALL_BODY_PARTS = ["chest","back","shoulders","arms","legs","glutes","core"];

function getBodyCoverage(daysBack){
  daysBack = daysBack || 14;
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - daysBack);
  const tally = {}; ALL_BODY_PARTS.forEach(p => tally[p] = 0);
  Object.entries(state.days).forEach(([date, day]) => {
    if(new Date(date) < cutoff) return;
    (day.sessions || []).forEach(s => {
      const parts = partsForExercise(s.name);
      parts.forEach(p => { tally[p] = (tally[p] || 0) + 1; });
    });
  });
  return tally;
}

const PART_SUGGESTIONS = {
  chest: "Bench Press, Incline DB Press, Push-ups, Cable Fly",
  back: "Pull-ups, Bent Row, Lat Pulldown, Deadlift",
  shoulders: "Strict Press, Lateral Raise, Push Press, Face Pull",
  arms: "Curls, Triceps Pushdown, Close-grip Bench, Chin-ups",
  legs: "Back Squat, Front Squat, Leg Press, Lunges",
  glutes: "Hip Thrust, Romanian Deadlift, Glute Bridge, Bulgarian Split Squat",
  core: "Plank, Toes-to-Bar, Hollow Hold, Hanging Leg Raise"
};

function renderBodyCoverage(){
  const fitView = document.getElementById("view-fitness");
  if(!fitView) return;
  let card = document.getElementById("bodyCoverageCard");
  if(!card){
    const grid = fitView.querySelector(".grid-12");
    if(!grid) return;
    card = document.createElement("div");
    card.id = "bodyCoverageCard";
    card.className = "card span-12";
    const dayCard = document.getElementById("fitDayCard");
    if(dayCard && dayCard.nextSibling) grid.insertBefore(card, dayCard.nextSibling);
    else grid.appendChild(card);
  }

  const cov14 = getBodyCoverage(14);
  const totalSessions = Object.values(cov14).reduce((a,b)=>a+b, 0);
  const sortedParts = ALL_BODY_PARTS.slice().sort((a,b) => cov14[b] - cov14[a]);
  const max = Math.max(1, ...Object.values(cov14));

  const barsHtml = sortedParts.map(p => {
    const n = cov14[p];
    const pct = (n / max) * 100;
    const status = n === 0 ? "missing" : n < 2 ? "low" : "good";
    return `<div class="bp-row bp-${status}">
      <div class="bp-name">${p.charAt(0).toUpperCase()+p.slice(1)}</div>
      <div class="bp-bar"><span style="width:${pct}%"></span></div>
      <div class="bp-count">${n} ${n===1?"set":"sets"}</div>
    </div>`;
  }).join("");

  const missing = ALL_BODY_PARTS.filter(p => cov14[p] === 0);
  const low = ALL_BODY_PARTS.filter(p => cov14[p] > 0 && cov14[p] < 2);

  let suggestion = "";
  if(missing.length){
    suggestion = `<div class="bp-suggest"><b>Missing in last 14 days:</b> ${missing.map(m=>m.charAt(0).toUpperCase()+m.slice(1)).join(", ")}.<br><i>Try: ${PART_SUGGESTIONS[missing[0]]}</i></div>`;
  } else if(low.length){
    suggestion = `<div class="bp-suggest bp-suggest-low"><b>👀 Under-trained:</b> ${low.map(m=>m.charAt(0).toUpperCase()+m.slice(1)).join(", ")} (only 1 set each).<br><i>Try: ${PART_SUGGESTIONS[low[0]]}</i></div>`;
  } else if(totalSessions > 0){
    suggestion = `<div class="bp-suggest bp-suggest-good"><b>✓ Balanced training</b> — every body part hit in the last 14 days.</div>`;
  }

  card.innerHTML = `
    <div class="card-head">
      <span class="card-eyebrow">Body Part Coverage · last 14 days</span>
      <span class="card-meta">${totalSessions} sets logged</span>
    </div>
    ${totalSessions === 0
      ? `<div class="bp-empty">No lifts logged in the last 14 days. Log a session to see coverage.</div>`
      : `<div class="bp-list">${barsHtml}</div>${suggestion}`}
  `;
}


// ============================================================
// FEATURES 2-7 — appended block
// ============================================================

function _ensureSection(stateKey, fallback){
  if(!state[stateKey]) state[stateKey] = fallback;
  return state[stateKey];
}
function _readImageAsBase64(file, maxSize){
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const m = maxSize || 1280;
        let w = img.width, h = img.height;
        if(w > m || h > m){
          const ratio = Math.min(m/w, m/h);
          w = Math.round(w*ratio); h = Math.round(h*ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve({ base64: dataUrl.split(",")[1], thumb: dataUrl });
      };
      img.onerror = reject;
      img.src = r.result;
    };
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

// Manual InBody / DEXA / smart-scale entry. This is the path that always
// works; the photo parser is the convenience on top of it.
function openInBodyManualModal(){
  const lastW = _latestWeight() || "";
  openModal("Body composition", `
    <p class="hn-intro">Type the numbers straight off your InBody, DEXA or scale printout. Body fat % is the one that matters most — it unlocks lean-mass protein targets and body-fat goals in <b>Design my plan</b>.</p>
    <div class="form-grid">
      <label><span>Date</span><input id="ibmDate" type="date" value="${todayKey()}"></label>
      <label><span>Weight (${unit()})</span><input id="ibmW" type="number" step="0.1" value="${lastW}"></label>
      <label><span>Body fat %</span><input id="ibmBF" type="number" step="0.1" placeholder="e.g. 28.4"></label>
      <label><span>Lean / muscle mass (${unit()})</span><input id="ibmLean" type="number" step="0.1" placeholder="optional"></label>
      <label><span>Visceral fat level</span><input id="ibmVisc" type="number" step="0.1" placeholder="optional"></label>
      <label><span>Body water (${unit()})</span><input id="ibmWater" type="number" step="0.1" placeholder="optional"></label>
    </div>
    <p class="gd-note">If lean mass is blank it's worked out from weight and body fat %.</p>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      ${(state.ai && state.ai.key) ? `<button class="btn btn-ghost" id="ibmPhoto">Use a photo instead</button>` : ""}
      <button class="btn btn-cyan" id="ibmSave">Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const ph = document.getElementById("ibmPhoto");
    if(ph) ph.addEventListener("click", () => { closeModal(); setTimeout(openInBodyModal, 120); });
    document.getElementById("ibmSave").addEventListener("click", () => {
      const num = (id) => { const v = parseFloat((document.getElementById(id)||{}).value); return isNaN(v) ? null : v; };
      const date = document.getElementById("ibmDate").value || todayKey();
      const w = num("ibmW"), bf = num("ibmBF");
      let lean = num("ibmLean");
      if(lean == null && w != null && bf != null) lean = Math.round(w * (1 - bf/100) * 10) / 10;
      if(w == null && bf == null){ toast("Enter at least weight or body fat %", "pink"); return; }
      const added = [];
      if(w != null){ state.weights.push({ date, val: w, source:"scan" }); added.push("weight"); }
      if(bf != null){ state.measurements.push({ date, type:"bodyfat", val: bf }); added.push("body fat %"); }
      if(lean != null){ state.measurements.push({ date, type:"lean", val: lean }); added.push("lean mass"); }
      const visc = num("ibmVisc");
      if(visc != null){ state.measurements.push({ date, type:"visceral", val: visc }); added.push("visceral fat"); }
      const bw = num("ibmWater");
      if(bw != null){ state.measurements.push({ date, type:"bodywater", val: bw }); added.push("body water"); }
      state.weights.sort((a,b) => a.date.localeCompare(b.date));
      save(); closeModal(); renderAll();
      toast(`Saved ${added.join(", ")}`, "cyan");
    });
  });
}

// ---------- FEATURE 2: InBody scan ----------
function openInBodyModal(){
  if(!state.ai || !state.ai.key){
    // No AI key — don't dead-end. Typing four numbers off the printout
    // takes twenty seconds and gives the app everything it needs.
    openInBodyManualModal();
    return;
  }
  openModal("Upload InBody scan",
    `<p style="font-size:13px;color:#555;line-height:1.6;margin:0 0 12px">
       Snap or upload your latest InBody printout. We'll extract weight, body fat %, lean mass, and visceral fat — then save it to your Body history.
     </p>
     <input type="file" id="ibFile" accept="image/*" capture="environment" style="display:block;margin-bottom:14px">
     <div id="ibPreview" style="margin-bottom:12px"></div>
     <button type="button" class="btn btn-cyan" id="ibParseBtn" disabled>Parse scan</button>
     <div id="ibStatus" style="font-size:12px;color:#888;margin-top:10px"></div>`,
    () => {
      let pendingThumb = null, pendingBase64 = null;
      $("#ibFile").addEventListener("change", async (e) => {
        const f = e.target.files[0]; if(!f) return;
        $("#ibStatus").textContent = "Processing image...";
        try{
          const { base64, thumb } = await _readImageAsBase64(f, 1280);
          pendingThumb = thumb; pendingBase64 = base64;
          $("#ibPreview").innerHTML = `<img src="${thumb}" style="max-width:100%;border-radius:8px;max-height:240px;display:block">`;
          $("#ibParseBtn").disabled = false;
          $("#ibStatus").textContent = "Ready to parse.";
        }catch(err){ $("#ibStatus").textContent = "Couldn't read image: "+err.message; }
      });
      $("#ibParseBtn").addEventListener("click", async () => {
        if(!pendingBase64) return;
        $("#ibParseBtn").disabled = true;
        $("#ibStatus").textContent = "Sending to AI...";
        const prompt = `This is an InBody body composition scan. Extract the values you can read and return ONLY a JSON object (no markdown, no commentary) with this shape:
{"weightLb":number|null,"weightKg":number|null,"bodyFatPct":number|null,"skeletalMuscleMassLb":number|null,"skeletalMuscleMassKg":number|null,"leanBodyMassLb":number|null,"visceralFatLevel":number|null,"bmr":number|null,"bodyFatMassLb":number|null,"scanDate":"YYYY-MM-DD"|null}
Use null for any field you cannot confidently read. Return ONLY the JSON.`;
        try{
          const text = await aiRequest(prompt, pendingBase64);
          const cleaned = text.replace(/```json\s*|```\s*/g, "").trim();
          const parsed = JSON.parse(cleaned);
          let wLb = parsed.weightLb || (parsed.weightKg ? parsed.weightKg * 2.2046 : null);
          let smLb = parsed.skeletalMuscleMassLb || (parsed.skeletalMuscleMassKg ? parsed.skeletalMuscleMassKg * 2.2046 : null);
          const date = parsed.scanDate || todayKey();
          _ensureSection("inbodyScans", []).push({
            id: uid(), date, source:"inbody", thumb: pendingThumb,
            weightLb: wLb, bodyFatPct: parsed.bodyFatPct,
            skeletalMuscleMassLb: smLb, leanBodyMassLb: parsed.leanBodyMassLb,
            visceralFatLevel: parsed.visceralFatLevel, bmr: parsed.bmr,
            bodyFatMassLb: parsed.bodyFatMassLb,
          });
          if(wLb) state.weights.push({ date, val: Math.round(wLb*10)/10, source:"inbody" });
          if(parsed.bodyFatPct) state.measurements.push({ date, type:"Body Fat %", val: parsed.bodyFatPct });
          save();
          $("#ibStatus").innerHTML = `<span style="color:#0a8">✓ Parsed. Weight: ${wLb ? Math.round(wLb*10)/10+" lb" : "—"} · BF: ${parsed.bodyFatPct ?? "—"}% · LBM: ${parsed.leanBodyMassLb ?? "—"}</span>`;
          setTimeout(() => { closeModal(); renderAll(); toast("InBody scan saved", "ok"); }, 900);
        }catch(err){
          $("#ibStatus").innerHTML = `<span style="color:#c33">Parse failed: ${escape(err.message)}. Try a clearer photo.</span>`;
          $("#ibParseBtn").disabled = false;
        }
      });
    }
  );
}


// ---------- FEATURE 4: Barcode scan ----------
function _barcodeCacheGet(upc){
  const cache = _ensureSection("barcodeCache", {});
  return cache[upc] || null;
}
function _barcodeCacheSet(upc, food){
  const cache = _ensureSection("barcodeCache", {});
  cache[upc] = food; save();
}
async function _fetchOpenFoodFacts(upc){
  const cached = _barcodeCacheGet(upc);
  if(cached) return cached;
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(upc)}.json`;
  const r = await fetch(url);
  const j = await r.json();
  if(j.status !== 1 || !j.product) throw new Error("Product not found in OpenFoodFacts");
  const p = j.product, n = p.nutriments || {};
  const food = {
    upc,
    name: (p.product_name || p.brands || "Unknown product").slice(0,60),
    brand: p.brands || "",
    serving: p.serving_size || "100 g",
    cal: Math.round(n["energy-kcal_serving"] || n["energy-kcal_100g"] || 0),
    p: Math.round((n.proteins_serving || n.proteins_100g || 0) * 10) / 10,
    c: Math.round((n.carbohydrates_serving || n.carbohydrates_100g || 0) * 10) / 10,
    f: Math.round((n.fat_serving || n.fat_100g || 0) * 10) / 10,
    fiber: Math.round((n.fiber_serving || n.fiber_100g || 0) * 10) / 10,
    sugar: Math.round((n.sugars_serving || n.sugars_100g || 0) * 10) / 10,
    micros: _microsFromOFF(n, true),
  };
  _barcodeCacheSet(upc, food);
  return food;
}

// ---- OpenFoodFacts search (free, no key, ~2M items) ----
const _offSearchCache = new Map(); // query → { ts, items }
const _OFF_TTL_MS = 24 * 60 * 60 * 1000;
async function _searchOpenFoodFacts(query, signal){
  const q = query.trim().toLowerCase();
  if(q.length < 3) return [];
  const cached = _offSearchCache.get(q);
  if(cached && (Date.now() - cached.ts) < _OFF_TTL_MS) return cached.items;
  // OFF's v2 search is frequently slow or rate-limited; fall back to the
  // long-standing CGI endpoint before giving up, and always time out so a
  // hanging request can't leave the list empty forever.
  const withTimeout = (url) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    if(signal) signal.addEventListener("abort", () => ctl.abort(), { once:true });
    return fetch(url, { signal: ctl.signal }).finally(() => clearTimeout(timer));
  };
  const FIELDS = "code,product_name,brands,serving_size,nutriments";
  let j = null;
  try {
    const r = await withTimeout(`https://world.openfoodfacts.org/api/v2/search?search_terms=${encodeURIComponent(q)}&fields=${FIELDS}&page_size=20&sort_by=popularity_key`);
    if(r.ok) j = await r.json();
  } catch(e){ if(e.name === "AbortError" && signal && signal.aborted) throw e; }
  if(!j || !(j.products || []).length){
    const r2 = await withTimeout(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=20&fields=${FIELDS}`);
    if(!r2.ok) throw new Error("Food database unreachable");
    j = await r2.json();
  }
  const items = (j.products || [])
    .filter(p => p.product_name && p.nutriments && (p.nutriments["energy-kcal_100g"] || p.nutriments["energy-kcal_serving"]))
    .slice(0, 12)
    .map(p => {
      const n = p.nutriments || {};
      const hasServing = n["energy-kcal_serving"] != null && p.serving_size;
      const cal = Math.round(hasServing ? n["energy-kcal_serving"] : (n["energy-kcal_100g"] || 0));
      const pr  = Math.round((hasServing ? n.proteins_serving       : n.proteins_100g       || 0) * 10) / 10;
      const cb  = Math.round((hasServing ? n.carbohydrates_serving  : n.carbohydrates_100g  || 0) * 10) / 10;
      const ft  = Math.round((hasServing ? n.fat_serving            : n.fat_100g            || 0) * 10) / 10;
      return {
        id: "off-" + p.code,
        name: ((p.brands ? p.brands.split(",")[0].trim() + " · " : "") + p.product_name).slice(0,70),
        serving: hasServing ? p.serving_size : "100 g",
        cal, p: pr, c: cb, f: ft,
        fiber: (() => { const v = hasServing ? n.fiber_serving : n.fiber_100g; return v != null ? Math.round(v*10)/10 : undefined; })(),
        sugar: (() => { const v = hasServing ? n.sugars_serving : n.sugars_100g; return v != null ? Math.round(v*10)/10 : undefined; })(),
        micros: _microsFromOFF(n, hasServing),
        _source: "off", _upc: p.code,
      };
    });
  _offSearchCache.set(q, { ts: Date.now(), items });
  return items;
}
// Lazy-load ZXing for iOS / browsers that lack BarcodeDetector
let _zxingPromise = null;
function _loadZXing(){
  if(window.ZXingBrowser) return Promise.resolve(window.ZXingBrowser);
  if(_zxingPromise) return _zxingPromise;
  _zxingPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://unpkg.com/@zxing/browser@0.1.5/umd/index.min.js";
    s.onload = () => window.ZXingBrowser ? resolve(window.ZXingBrowser) : reject(new Error("ZXing failed to expose globals"));
    s.onerror = () => reject(new Error("Failed to load ZXing barcode library"));
    document.head.appendChild(s);
  });
  return _zxingPromise;
}

async function openBarcodeScanner(meal){
  const hasNativeDetector = "BarcodeDetector" in window;
  openModal("Scan barcode",
    `
    ${foodTabsHtml("barcode")}<video id="bcVideo" playsinline muted autoplay style="width:100%;border-radius:8px;background:#000;max-height:50vh"></video>
     <p id="bcStatus" style="font-size:12px;color:#888;margin-top:10px">Point your camera at the barcode…</p>
     <button type="button" class="btn btn-ghost btn-sm" id="bcManualSwitch" style="margin-top:8px;width:100%">Type UPC instead</button>`,
    async (root) => {
      bindFoodTabs(root, "barcode", meal);
      const video = root.querySelector("#bcVideo");
      const status = root.querySelector("#bcStatus");
      let stream, raf, zxControls, stopped = false;
      const stop = () => {
        stopped = true;
        if(raf) cancelAnimationFrame(raf);
        if(zxControls){ try{ zxControls.stop(); }catch(e){ _report("caught", e); } zxControls = null; }
        if(stream) stream.getTracks().forEach(t => t.stop());
      };
      root.querySelector("#bcManualSwitch").addEventListener("click", () => { stop(); openBarcodeManual(meal); });
      $("#modal").addEventListener("transitionend", stop, { once:true });

      const onUPC = async (upc) => {
        if(stopped) return;
        status.textContent = `Found ${upc} — looking up…`;
        stop();
        try{
          const food = await _fetchOpenFoodFacts(upc);
          _barcodeAddFlow(meal, food);
        }catch(err){
          status.innerHTML = `<span style="color:var(--pink)">Lookup failed: ${escape(err.message)}.</span> <a href="#" id="bcRetry" style="color:var(--cyan)">Try another</a>`;
          const retry = root.querySelector("#bcRetry");
          if(retry) retry.addEventListener("click", (e) => { e.preventDefault(); closeModal(); openBarcodeScanner(meal); });
        }
      };

      try{
        if(hasNativeDetector){
          // Native path (Chrome/Edge desktop, some Android)
          stream = await navigator.mediaDevices.getUserMedia({ video:{ facingMode:"environment" }});
          video.srcObject = stream; await video.play();
          const detector = new BarcodeDetector({ formats:["ean_13","ean_8","upc_a","upc_e","code_128"] });
          const tick = async () => {
            if(stopped) return;
            try{
              const codes = await detector.detect(video);
              if(codes && codes.length){ onUPC(codes[0].rawValue); return; }
            }catch(e){ /* keep scanning */ }
            raf = requestAnimationFrame(tick);
          };
          raf = requestAnimationFrame(tick);
        } else {
          // ZXing path (iOS Safari, Firefox)
          status.textContent = "Loading scanner…";
          const ZX = await _loadZXing();
          if(stopped) return;
          status.textContent = "Point your camera at the barcode…";
          const reader = new ZX.BrowserMultiFormatReader();
          zxControls = await reader.decodeFromVideoDevice(undefined, video, (result, err, controls) => {
            if(stopped) { try{ controls.stop(); }catch(e){ _report("caught", e); } return; }
            if(result){
              const text = result.getText ? result.getText() : (result.text || "");
              if(text) onUPC(text);
            }
          });
        }
      }catch(err){
        status.innerHTML = `<span style="color:var(--pink)">Camera unavailable: ${escape(err.message || "permission denied")}.</span>`;
        setTimeout(() => { if(!stopped){ stop(); openBarcodeManual(meal); } }, 1200);
      }
    }
  );
}
function openBarcodeManual(meal, prefix){
  openModal("Enter UPC manually",
    `
    ${foodTabsHtml("barcode")}${prefix ? `<p style="color:#c80;font-size:13px;margin:0 0 10px">${escape(prefix)}</p>` : ""}
     <label style="display:block;margin-bottom:10px">
       <span style="font-size:11px;letter-spacing:1px;color:#888">UPC / EAN code</span>
       <input type="text" id="bcManualUpc" placeholder="012345678901" style="width:100%;padding:10px;border:1px solid #ddd;border-radius:6px;font-size:16px" autocomplete="off" inputmode="numeric">
     </label>
     <button type="button" class="btn btn-cyan" id="bcManualGo">Look up</button>
     <p id="bcManualStatus" style="font-size:12px;color:#888;margin-top:10px"></p>`,
    (root) => {
      bindFoodTabs(root, "barcode", meal);
      $("#bcManualUpc").focus();
      $("#bcManualGo").addEventListener("click", async () => {
        const upc = $("#bcManualUpc").value.trim();
        if(!upc) return;
        $("#bcManualStatus").textContent = "Looking up...";
        try{
          const food = await _fetchOpenFoodFacts(upc);
          _barcodeAddFlow(meal, food);
        }catch(err){
          $("#bcManualStatus").innerHTML = `<span style="color:#c33">${escape(err.message)}</span>`;
        }
      });
    }
  );
}
function _barcodeAddFlow(meal, food){
  openModal(`Add: ${food.name}`,
    `<div style="font-size:12px;color:#888;margin-bottom:6px">${escape(food.brand||"")} · UPC ${escape(food.upc)}</div>
     <p style="font-size:13px;color:#555;margin:0 0 12px">Per <b>${escape(food.serving)}</b>: ${food.cal} cal · P ${food.p} · C ${food.c} · F ${food.f}</p>
     <label style="display:block;margin-bottom:10px">
       <span style="font-size:11px;letter-spacing:1px;color:#888">Servings</span>
       <input type="number" id="bcServings" value="1" min="0.1" max="20" step="0.1" style="width:100%;padding:10px;border:1px solid #ddd;border-radius:6px;font-size:16px">
     </label>
     <button type="button" class="btn btn-cyan" id="bcAddBtn">Add to ${capitalize(meal)}</button>
     <button type="button" class="btn btn-ghost btn-sm" id="bcSaveCustom" style="margin-top:8px">Also save as custom food</button>`,
    () => {
      $("#bcAddBtn").addEventListener("click", () => {
        const mult = parseFloat($("#bcServings").value) || 1;
        dayObj(currentDate).meals[meal].push(mealItemFrom(food, mult));
        save(); closeModal(); renderAll();
        toast(`Added ${food.name}`, "cyan");
      });
      $("#bcSaveCustom").addEventListener("click", () => {
        const id = "f-bc-" + food.upc;
        if(!state.customFoods.find(x => x.id === id)){
          state.customFoods.push({ id, name: food.name, serving: food.serving,
            cal: food.cal, p: food.p, c: food.c, f: food.f,
            fiber: food.fiber, sugar: food.sugar, micros: food.micros,
            custom:true, upc: food.upc });
          save(); toast("Saved to custom foods", "ok");
        }else{ toast("Already saved", "ok"); }
      });
    }
  );
}

// ---------- FEATURE 5: Anatomy heatmap ----------
const ANATOMY_TARGETS = { chest:10, back:12, shoulders:8, arms:8, legs:12, glutes:8, core:6 };
function _anatomyVolumeByPart(daysBack){
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - (daysBack||7));
  const counts = { chest:0, back:0, shoulders:0, arms:0, legs:0, glutes:0, core:0 };
  if(typeof BODY_PART_MAP === "undefined") return counts;
  Object.keys(state.days).forEach(k => {
    if(new Date(k) < cutoff) return;
    const day = state.days[k];
    (day.sessions || []).forEach(s => {
      const parts = partsForExercise(s.lift || s.exercise || s.name);
      const sets = (s.sets && s.sets.length) || 1;
      parts.forEach(p => { if(counts[p] !== undefined) counts[p] += sets; });
    });
  });
  return counts;
}
function openAnatomyDetail(part, sets){
  const target = ANATOMY_TARGETS[part] || 10;
  const status = sets === 0 ? "Missing" : sets < target * 0.6 ? "Under-trained" : "On track";
  const candidates = [];
  if(typeof BODY_PART_MAP !== "undefined"){
    Object.keys(BODY_PART_MAP).forEach(ex => {
      if(BODY_PART_MAP[ex].includes(part)) candidates.push(ex);
    });
  }
  const list = candidates.slice(0, 8).map(c => `<li style="padding:6px 0;border-bottom:1px solid #eee;text-transform:capitalize">${escape(c)}</li>`).join("");
  openModal(`${capitalize(part)} · ${status}`,
    `<p style="margin:0 0 10px;color:#555">Last 7 days: <strong>${sets} sets</strong> (target: ~${target}).</p>
     <p style="font-size:13px;color:#888;margin:0 0 14px">Suggested exercises:</p>
     <ul style="list-style:none;padding:0;margin:0 0 14px">${list || `<li style="color:#bbb">No suggestions available.</li>`}</ul>
     <button type="button" class="btn btn-cyan" id="anaGoFitness" data-go="fitness">Log a lift</button>`,
    () => { $("#anaGoFitness").addEventListener("click", closeModal); }
  );
}

// ---------- FEATURE 6: Programs ----------
function openProgramsModal(){
  const programs = (DATA.programs || []);
  if(!programs.length) return openModal("Programs", `<p>No programs available.</p>`);
  const cards = programs.map(p => `
    <div class="prog-card">
      <div class="prog-name">${escape(p.name)}</div>
      <div class="prog-meta">${p.days} days/week</div>
      <p class="prog-focus">${escape(p.focus)}</p>
      <div class="prog-sample">${escape(p.sample)}</div>
      <button type="button" class="btn btn-cyan btn-sm prog-apply" data-id="${p.id}">Apply program</button>
    </div>
  `).join("");
  openModal("Browse programs", `<div class="prog-list">${cards}</div>`, () => {
    $$(".prog-apply").forEach(b => b.addEventListener("click", () => openApplyProgramByIdModal(b.dataset.id)));
  });
}
function openApplyProgramByIdModal(programId){
  const prog = (DATA.programs || []).find(p => p.id === programId);
  if(!prog) return;
  const start = todayKey();
  openModal(`Apply: ${prog.name}`,
    `<p style="font-size:13px;color:#555;margin:0 0 12px">Write this program into your planner. Past weeks stay locked. Existing planned days are preserved.</p>
     <label style="display:block;margin-bottom:10px">
       <span style="font-size:11px;letter-spacing:1px;color:#888">Start date</span>
       <input type="date" id="papStart" value="${start}" style="width:100%;padding:10px;border:1px solid #ddd;border-radius:6px;font-size:16px">
     </label>
     <label style="display:block;margin-bottom:10px">
       <span style="font-size:11px;letter-spacing:1px;color:#888">Number of weeks</span>
       <input type="number" id="papWeeks" value="4" min="1" max="12" style="width:100%;padding:10px;border:1px solid #ddd;border-radius:6px;font-size:16px">
     </label>
     <button type="button" class="btn btn-cyan" id="papGo">Apply ${escape(prog.name)}</button>`,
    () => {
      $("#papGo").addEventListener("click", () => applyProgram(prog, $("#papStart").value, parseInt($("#papWeeks").value, 10)));
    }
  );
}
function _isoWeekKeyForDate(date){
  if(typeof weekKey === "function") return weekKey(date);
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(),0,1));
  const wk = Math.ceil((((d - yearStart)/86400000)+1)/7);
  return `${d.getUTCFullYear()}-W${String(wk).padStart(2,"0")}`;
}
const _PROG_DAY_NAMES = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
function applyProgram(prog, startDateStr, nWeeks){
  const plan = _ensureSection("plan", {});
  const start = new Date(startDateStr + "T00:00:00");
  let conflicts = 0, scheduled = 0;
  const cur = new Date(start);
  const offset = (cur.getDay() + 6) % 7;
  cur.setDate(cur.getDate() - offset);
  for(let w = 0; w < nWeeks; w++){
    const wkDate = new Date(cur); wkDate.setDate(cur.getDate() + w*7);
    const wk = _isoWeekKeyForDate(wkDate);
    if(!plan[wk]) plan[wk] = {};
    Object.keys(prog.dayTemplates).forEach(idx => {
      const dayName = _PROG_DAY_NAMES[parseInt(idx,10)];
      const existing = plan[wk][dayName];
      if(existing && existing.type){ conflicts++; return; }
      plan[wk][dayName] = { type: prog.dayTemplates[idx], notes: `${prog.name} · auto-scheduled` };
      scheduled++;
    });
  }
  save();
  closeModal();
  toast(`Scheduled ${scheduled} workouts${conflicts ? " ("+conflicts+" days kept)" : ""}`, "ok");
}

// ---------- FEATURE 7: Apple Health workaround ----------
const AH_TEMPLATE = {
  exportedAt: "2026-04-26T23:00:00Z",
  date: "2026-04-26",
  weightLb: 150.0,
  steps: 8500,
  sleepHours: 7.5,
  activeEnergyKcal: 420
};
function copyHealthTemplate(){
  const txt = JSON.stringify(AH_TEMPLATE, null, 2);
  if(navigator.clipboard){
    navigator.clipboard.writeText(txt).then(
      () => toast("Template copied — paste into your Shortcut", "ok"),
      () => toast("Copy failed", "err")
    );
  }
}
function importHealthFile(file){
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      try{
        const data = JSON.parse(r.result);
        const records = Array.isArray(data) ? data : [data];
        let imported = 0;
        records.forEach(rec => {
          if(!rec.date) return;
          if(rec.weightLb) state.weights.push({ date: rec.date, val: rec.weightLb, source:"applehealth" });
          _ensureSection("appleHealth", []).push({
            date: rec.date, steps: rec.steps, sleepHours: rec.sleepHours,
            activeEnergyKcal: rec.activeEnergyKcal, importedAt: new Date().toISOString()
          });
          imported++;
        });
        save();
        const status = $("#ahStatus");
        if(status) status.textContent = `Imported ${imported} record(s) at ${new Date().toLocaleString()}.`;
        toast(`Imported ${imported} health record(s)`, "ok");
        renderAll();
        resolve(imported);
      }catch(err){ reject(err); }
    };
    r.onerror = reject;
    r.readAsText(file);
  });
}

// ---------- QUICK LOG + MEAL TEMPLATES ----------
function _trackRecent(food){
  if(!state.recentFoods) state.recentFoods = [];
  // Keep last 12, dedupe by name
  state.recentFoods = state.recentFoods.filter(x => x.name !== food.name);
  state.recentFoods.unshift({ name:food.name, serving:food.serving, cal:food.cal, p:food.p, c:food.c, f:food.f });
  state.recentFoods = state.recentFoods.slice(0, 12);
}
function renderQuickLogPane(meal, allFoods, filter){
  const recents = (state.recentFoods || []).slice(0, 8);
  const filterLower = (filter || "").toLowerCase();
  const matchAll = filter ? allFoods.filter(x => x.name.toLowerCase().includes(filterLower)) : allFoods;
  const recFiltered = recents.filter(x => !filter || x.name.toLowerCase().includes(filterLower));
  const flash = (food, li) => {
    const b = li.querySelector(".lrow-add");
    if(b){ b.textContent = "✓"; b.classList.add("added"); setTimeout(() => { b.textContent = "+"; b.classList.remove("added"); }, 700); }
    toast(`Added ${food.name}`, "cyan");
    if(typeof renderAll === "function") renderAll();
  };
  const recList = $("#qlRecents");
  if(recList){
    recList.innerHTML = recFiltered.length
      ? recFiltered.map((f, i) => foodRowHtml(f, { key: i })).join("")
      : `<li class="lrow-empty">Nothing logged yet. Anything you add shows up here for one tap next time.</li>`;
    wireFoodRows(recList, (k) => recFiltered[parseInt(k, 10)], flash);
  }
  const allList = $("#qlAll");
  if(allList){
    const shown = matchAll.slice(0, 120);
    allList.innerHTML = shown.length
      ? shown.map((f, i) => foodRowHtml(f, { key: i })).join("")
      : `<li class="lrow-empty">No matches in your foods. Try the Search tab — it also looks online.</li>`;
    wireFoodRows(allList, (k) => shown[parseInt(k, 10)], flash);
  }
}
function renderTemplatesPane(meal){
  const list = $("#tplList");
  if(!list) return;
  const tpls = state.mealTemplates || [];
  if(!tpls.length){
    list.innerHTML = `<li class="lrow-empty">No saved meals yet. Build a plate in your diary, tap <b>SELECT</b>, pick the items, then <b>SAVE AS MEAL</b> — or use the button below to save what you've already logged today.</li>`;
    return;
  }
  list.innerHTML = tpls.map(t => `
    <li class="lrow tpl-row" data-id="${t.id}">
      <div class="lrow-main">
        <div class="lrow-title">${escape(t.name)}</div>
        <div class="lrow-sub">${(() => {
          const tt = t.totals || (t.items||[]).reduce((a,b) => ({
            cal:a.cal+(+b.cal||0), p:a.p+(+b.p||0), c:a.c+(+b.c||0), f:a.f+(+b.f||0)
          }), {cal:0,p:0,c:0,f:0});
          return `${t.items.length} item${t.items.length===1?"":"s"} · ${Math.round(tt.cal)} cal · P${Math.round(tt.p)} C${Math.round(tt.c)} F${Math.round(tt.f)}`;
        })()}</div>
      </div>
      <button class="lrow-del" type="button" data-act="del" aria-label="Delete">×</button>
      <button class="lrow-add" type="button" data-act="apply">+</button>
    </li>
  `).join("");
  list.querySelectorAll(".tpl-row").forEach(row => {
    const applyIt = () => {
      const tpl = (state.mealTemplates || []).find(x => x.id === row.dataset.id);
      if(!tpl) return;
      const targetMeal = (typeof _activeFoodMeal === "string") ? _activeFoodMeal : meal;
      tpl.items.forEach(it => {
        dayObj(currentDate).meals[targetMeal].push(mealItemFrom(it));
      });
      save();
      toast(`Added ${tpl.name} to ${targetMeal}`, "cyan");
      closeModal();
      if(typeof renderAll === "function") renderAll();
    };
    row.addEventListener("click", applyIt);
    row.querySelector("[data-act='del']").addEventListener("click", (e) => {
      e.stopPropagation();
      state.mealTemplates = (state.mealTemplates || []).filter(x => x.id !== row.dataset.id);
      save();
      renderTemplatesPane(meal);
    });
  });
}
function saveCurrentMealAsTemplate(meal){
  const items = dayObj(currentDate).meals[meal] || [];
  if(!items.length){ toast(`Add some items to ${capitalize(meal)} first`, "pink"); return; }
  openNameModal({
    title: "Save this meal",
    intro: `${items.length} item${items.length===1?"":"s"} from today's ${meal}. It'll be one tap from now on.`,
    label: "Call it",
    value: `My ${capitalize(meal)}`,
    cta: "SAVE MEAL",
  }, (name) => {
    const t = saveMealTemplate(items, name);
    if(!t) return;
    toast(`Saved: ${t.name}`, "cyan");
    renderTemplatesPane(meal);
    renderAll();
  });
}

// ---------- WIRING ----------
(function wireFeatures(){
  const ib = document.getElementById("inbodyBtn");
  if(ib) ib.addEventListener("click", openInBodyModal);
  const ibm = document.getElementById("inbodyManualBtn");
  if(ibm) ibm.addEventListener("click", openInBodyManualModal);
  const rerun = document.getElementById("rerunSetupBtn");
  if(rerun) rerun.addEventListener("click", window.bermoRerunSetup);
  const pb = document.getElementById("planBrowsePrograms");
  if(pb) pb.addEventListener("click", openProgramsModal);
  const ahCopy = document.getElementById("ahCopyTemplate");
  if(ahCopy) ahCopy.addEventListener("click", copyHealthTemplate);

  // Layout settings save
  const layoutSave = document.getElementById("setLayoutSave");
  if(layoutSave) layoutSave.addEventListener("click", () => {
    const stStart = document.getElementById("setStartTab");
    const stFood = document.getElementById("setFoodMode");
    state.profile.startTab = stStart ? stStart.value : "dashboard";
    state.profile.foodMode = stFood ? stFood.value : "search";
    save();
    toast("Layout saved", "ok");
  });
  const ahImp = document.getElementById("ahImportBtn");
  const ahFile = document.getElementById("ahFileInput");
  if(ahImp && ahFile){
    ahImp.addEventListener("click", () => ahFile.click());
    ahFile.addEventListener("change", (e) => {
      const f = e.target.files[0]; if(!f) return;
      importHealthFile(f).catch(err => toast("Import failed: " + err.message, "err"));
      ahFile.value = "";
    });
  }
})();


// =================================================================
// REMINDERS + IN-APP ACCOUNTABILITY BANNERS
// =================================================================
function getReminders(){
  if(!state.reminders) state.reminders = {
    enabled: true,
    notify: false,
    workoutOn: true,  workout: "05:30",
    waterOn:   true,  water:   "14:00",
    eodOn:     true,  eod:     "21:00",
  };
  // Migrate old meal-based reminder shape if present
  const r = state.reminders;
  if(r.workoutOn === undefined && r.breakfast !== undefined){
    r.workoutOn = true;  r.workout = "05:30";
    r.waterOn   = true;  r.water   = "14:00";
    r.eodOn     = true;  r.eod     = "21:00";
    delete r.breakfast; delete r.lunch; delete r.dinner; delete r.evening;
    save();
  }
  return state.reminders;
}
function _hmToMinutes(hm){
  if(!hm || typeof hm !== "string") return 0;
  const [h, m] = hm.split(":").map(n => parseInt(n,10));
  return (h||0) * 60 + (m||0);
}
function _nowMinutes(){
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}
function _todayHasAnyLog(){
  const day = state.days[currentDate];
  if(!day) return false;
  const meals = day.meals || {};
  const anyMeal = ["breakfast","lunch","dinner","snacks"].some(m => (meals[m] || []).length > 0);
  const anySession = (day.sessions || []).length > 0;
  const anyWater = (day.water || 0) > 0;
  const anyActivity = day.activity && ((day.activity.move||0) > 0 || (day.activity.exercise||0) > 0);
  const anyWeigh = (state.weights || []).some(w => w.date === currentDate);
  return anyMeal || anySession || anyWater || anyActivity || anyWeigh;
}
function _todayHasWorkout(){
  const day = state.days[currentDate];
  if(!day) return false;
  if((day.sessions || []).length > 0) return true;
  const ex = day.activity && (day.activity.exercise || 0);
  return ex >= 15; // count ≥15min cardio as a workout
}
function _todayWaterPct(){
  const day = state.days[currentDate];
  const goal = (state.goals && state.goals.water) || 64;
  const cur = (day && day.water) || 0;
  return goal > 0 ? cur / goal : 0;
}
function _bannerDismissed(key){
  return localStorage.getItem(`bermo.tracker.banner.${todayKey()}.${key}`) === "1";
}
function _dismissBanner(key){
  localStorage.setItem(`bermo.tracker.banner.${todayKey()}.${key}`, "1");
}

function renderSmartBanners(){
  const wrap = document.getElementById("smartBanners");
  if(!wrap) return;
  const r = getReminders();
  if(!r.enabled){ wrap.innerHTML = ""; return; }

  const now = _nowMinutes();
  const banners = [];

  // Morning workout call — fires from the set time until +3h, while no workout logged
  if(r.workoutOn){
    const t = _hmToMinutes(r.workout);
    if(now >= t && now < t + 180 && !_todayHasWorkout() && !_bannerDismissed("workout")){
      banners.push({
        key: "workout",
        title: "GET TO THE GYM.",
        sub: "Workout window is open. Hit start — even 20 minutes counts. Future you is watching.",
        primary: { label: "Log a lift now", action: "lift" },
        secondary: { label: "Quick activity", action: "activity" },
      });
    }
  }

  // 💧 Water-too-low — fires from the check time onward, at <50% of goal
  if(r.waterOn){
    const t = _hmToMinutes(r.water);
    const pct = _todayWaterPct();
    if(now >= t && pct < 0.5 && !_bannerDismissed("water")){
      const goal = (state.goals && state.goals.water) || 64;
      const cur = (state.days[currentDate] && state.days[currentDate].water) || 0;
      banners.push({
        key: "water",
        title: "WATER IS LOW.",
        sub: `${Math.round(cur)} of ${goal} ${unitVol()} so far · ${Math.round(pct*100)}% of goal. Crush a glass right now.`,
        primary: { label: "+ 16 oz", action: "water", oz: 16 },
      });
    }
  }

  // 🌙 End-of-day untracked alert — fires from the EOD time, when nothing logged today
  if(r.eodOn){
    const t = _hmToMinutes(r.eod);
    if(now >= t && !_todayHasAnyLog() && !_bannerDismissed("eod")){
      banners.push({
        key: "eod",
        title: "NOTHING TRACKED TODAY.",
        sub: "30-day chain is about to break. Log ANYTHING — water, a walk, what you ate. 10 seconds.",
        primary: { label: "Log activity", action: "activity" },
        secondary: { label: "Log food", action: "food" },
      });
    }
  }

  wrap.innerHTML = banners.map(b => `
    <div class="smart-banner" data-banner-key="${escape(b.key)}">
      <div class="sb-body">
        <div class="sb-title">${b.title}</div>
        <div class="sb-sub">${b.sub}</div>
      </div>
      <div class="sb-actions">
        <button class="btn btn-cyan btn-sm" data-banner-primary>${escape(b.primary.label)}</button>
        ${b.secondary ? `<button class="btn btn-ghost btn-sm" data-banner-secondary>${escape(b.secondary.label)}</button>` : ""}
        <button class="btn btn-ghost btn-sm" data-banner-dismiss aria-label="Dismiss">✕</button>
      </div>
    </div>
  `).join("");

  const runAction = (a) => {
    if(!a) return;
    if(a.action === "lift" && typeof openLiftModal === "function") openLiftModal();
    else if(a.action === "activity" && typeof openActivityLogModal === "function") openActivityLogModal();
    else if(a.action === "food" && typeof openFoodModal === "function"){
      const h = new Date().getHours();
      const meal = h < 10 ? "breakfast" : h < 14 ? "lunch" : h < 18 ? "snacks" : "dinner";
      openFoodModal(meal);
    } else if(a.action === "water" && typeof addWater === "function"){
      addWater(a.oz || 8);
      toast(`+${a.oz || 8} ${unitVol()} water`, "cyan");
    }
  };

  wrap.querySelectorAll("[data-banner-dismiss]").forEach(btn => {
    btn.addEventListener("click", () => {
      const card = btn.closest(".smart-banner");
      _dismissBanner(card.dataset.bannerKey);
      card.remove();
    });
  });
  wrap.querySelectorAll("[data-banner-primary]").forEach(btn => {
    btn.addEventListener("click", () => {
      const card = btn.closest(".smart-banner");
      const b = banners.find(x => x.key === card.dataset.bannerKey);
      runAction(b && b.primary);
    });
  });
  wrap.querySelectorAll("[data-banner-secondary]").forEach(btn => {
    btn.addEventListener("click", () => {
      const card = btn.closest(".smart-banner");
      const b = banners.find(x => x.key === card.dataset.bannerKey);
      runAction(b && b.secondary);
    });
  });
}


// ---- Browser notifications (best-effort, while app/PWA is open) ----
let _reminderTimers = [];
function clearReminderTimers(){
  _reminderTimers.forEach(t => clearTimeout(t));
  _reminderTimers = [];
}
function scheduleReminderNotifications(){
  clearReminderTimers();
  if(!("Notification" in window)) return;
  if(Notification.permission !== "granted") return;
  const r = getReminders();
  if(!r.notify) return;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const items = [];
  if(r.workoutOn) items.push({ key:"workout", time:r.workout, title:"Workout time", body:"Get up. Get to the gym. 20 minutes minimum. No excuses." });
  if(r.waterOn)   items.push({ key:"water",   time:r.water,   title:"Water check",  body:"Half the day gone — how's your water? Tap to add a glass." });
  if(r.eodOn)     items.push({ key:"eod",     time:r.eod,     title:"Don't break the chain", body:"You haven't tracked anything today. Log something — anything — before bed." });
  for(const it of items){
    const [h, m] = (it.time || "00:00").split(":").map(n => parseInt(n,10));
    const target = new Date(today.getTime() + h*3600000 + m*60000);
    const delay = target - now;
    if(delay <= 0 || delay > 18*3600000) continue;
    const t = setTimeout(() => fireReminder(it.key, it.body, it.title), delay);
    _reminderTimers.push(t);
  }
}
async function fireReminder(key, body, title){
  // Skip if dismissed in-app today
  if(_bannerDismissed(key)) return;
  // Skip workout reminder if a workout is already logged
  if(key === "workout" && _todayHasWorkout()) return;
  // Skip water reminder if already at goal
  if(key === "water" && _todayWaterPct() >= 1) return;
  // Skip end-of-day reminder if anything is logged
  if(key === "eod" && _todayHasAnyLog()) return;
  const opts = {
    body,
    icon: "/favicon.svg",
    badge: "/favicon.svg",
    tag: "bermo-tracker-" + key,
    data: { url: "/tracker/" },
  };
  try{
    const reg = navigator.serviceWorker && await navigator.serviceWorker.ready;
    if(reg && reg.showNotification){ await reg.showNotification(title || "BERMO Tracker", opts); return; }
  }catch(e){ /* fall through */ }
  try{ new Notification(title || "BERMO Tracker", opts); }catch(e){ _report("caught", e); }
}

onReady(() => {
  const enabledEl    = document.getElementById("remEnabled");
  const workoutOnEl  = document.getElementById("remWorkoutOn");
  const workoutEl    = document.getElementById("remWorkout");
  const waterOnEl    = document.getElementById("remWaterOn");
  const waterEl      = document.getElementById("remWater");
  const eodOnEl      = document.getElementById("remEodOn");
  const eodEl        = document.getElementById("remEod");
  const status       = document.getElementById("remStatus");
  const updateStatus = () => {
    if(!status) return;
    if(!("Notification" in window)){ status.textContent = "This browser doesn't support notifications."; return; }
    const r = getReminders();
    const perm = Notification.permission;
    const installedHint = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
      ? "PWA installed ✓"
      : "Tip: Add to Home Screen on iPhone for the best chance of receiving notifications.";
    status.textContent = `Permission: ${perm}. Browser notifications: ${r.notify ? "on" : "off"}. ${installedHint}`;
  };

  // Populate fields from saved state
  const r = getReminders();
  if(enabledEl)   enabledEl.checked  = !!r.enabled;
  if(workoutOnEl) workoutOnEl.checked = !!r.workoutOn;
  if(workoutEl)   workoutEl.value     = r.workout || "05:30";
  if(waterOnEl)   waterOnEl.checked   = !!r.waterOn;
  if(waterEl)     waterEl.value       = r.water   || "14:00";
  if(eodOnEl)     eodOnEl.checked     = !!r.eodOn;
  if(eodEl)       eodEl.value         = r.eod     || "21:00";

  const saveBtn = document.getElementById("remSaveBtn");
  if(saveBtn) saveBtn.addEventListener("click", () => {
    const r = getReminders();
    if(enabledEl)   r.enabled    = enabledEl.checked;
    if(workoutOnEl) r.workoutOn  = workoutOnEl.checked;
    if(workoutEl)   r.workout    = workoutEl.value;
    if(waterOnEl)   r.waterOn    = waterOnEl.checked;
    if(waterEl)     r.water      = waterEl.value;
    if(eodOnEl)     r.eodOn      = eodOnEl.checked;
    if(eodEl)       r.eod        = eodEl.value;
    state.reminders = r;
    save();
    scheduleReminderNotifications();
    if(typeof renderSmartBanners === "function") renderSmartBanners();
    toast("Reminders saved", "cyan");
    updateStatus();
  });

  const permBtn = document.getElementById("remPermBtn");
  if(permBtn) permBtn.addEventListener("click", async () => {
    if(!("Notification" in window)){ toast("Notifications not supported here", "pink"); return; }
    let perm = Notification.permission;
    if(perm === "default"){
      perm = await Notification.requestPermission();
    }
    const r = getReminders();
    r.notify = perm === "granted";
    state.reminders = r;
    save();
    if(perm === "granted"){
      scheduleReminderNotifications();
      toast("Notifications enabled", "cyan");
    } else if(perm === "denied"){
      toast("Permission denied — change in browser settings", "pink");
    }
    updateStatus();
  });

  const testBtn = document.getElementById("remTestBtn");
  if(testBtn) testBtn.addEventListener("click", () => {
    if(!("Notification" in window)){ toast("Notifications not supported here", "pink"); return; }
    if(Notification.permission !== "granted"){ toast("Enable notifications first", "pink"); return; }
    fireReminder("test", "If you see this, notifications work while the app is open. Add to Home Screen for best results.", "BERMO Tracker · test");
  });

  updateStatus();
  // Schedule today's notifications on load (if previously enabled)
  setTimeout(scheduleReminderNotifications, 500);
});

// Re-evaluate banners on tab focus + every 5 min
document.addEventListener("visibilitychange", () => {
  if(document.visibilityState === "visible"){
    if(typeof renderSmartBanners === "function") try{ renderSmartBanners(); }catch(e){ _report("caught", e); }
    scheduleReminderNotifications();
  }
});
setInterval(() => { try{ renderSmartBanners(); }catch(e){ _report("caught", e); } }, 5*60*1000);

// Service worker is already registered earlier in the file — reused for showNotification


// Per-day goal verdicts. food: hit = logged and within 5% of cal goal.
// workout: hit = any session or 15+ exercise min; fail only when a workout
// was planned or the past day has nothing at all.
function dayGoalStatus(k){
  const day = state.days[k];
  const isFuture = k > todayKey();
  const isToday = k === todayKey();
  const g = goalsForDay(k);
  const out = { food: "none", workout: "none" };
  if(isFuture) return out;

  const t = totalsFor(k);
  const anyFood = t.cal > 0;
  if(anyFood){
    out.food = (t.cal <= (g.cal || 2200) * 1.05) ? "hit" : "fail";
  } else if(!isToday){
    out.food = "fail";
  }

  const sessions = (day && day.sessions) || [];
  const act = getActivityForDay(k);
  const worked = sessions.length > 0 || (act.exercise || 0) >= 15;
  const dt = new Date(k + "T12:00:00");
  const dayName = ["sun","mon","tue","wed","thu","fri","sat"][dt.getDay()];
  const wk = weekKey(weekStart(dt));
  const planned = state.plan && state.plan[wk] && state.plan[wk][dayName] && state.plan[wk][dayName].type;
  const isRest = planned && /rest|recov/i.test(planned);
  if(worked) out.workout = "hit";
  else if(isRest) out.workout = "rest";
  else if(planned && !isToday) out.workout = "fail";
  else if(!isToday) out.workout = "miss";
  return out;
}

// Ring deck v3 — Apple-style. The day strip reads/writes currentDate:
// ONE selected-day state for the whole app, so the dashboard, nutrition,
// fitness, and every calendar stay in sync. Never add a second date state.

function drawRingStack(canvasId, rings){
  const canvas = document.getElementById(canvasId);
  if(!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  const cx = w/2, cy = h/2;
  rings.forEach(ring => {
    ctx.beginPath();
    ctx.lineWidth = ring.lw;
    ctx.lineCap = "butt";
    ctx.strokeStyle = ring.track;
    ctx.arc(cx, cy, ring.r, 0, Math.PI*2);
    ctx.stroke();
    const pct = Math.min(1, ring.val / Math.max(1, ring.goal));
    if(pct > 0.005){
      ctx.beginPath();
      ctx.lineCap = "round";
      ctx.strokeStyle = ring.color;
      ctx.arc(cx, cy, ring.r, -Math.PI/2, -Math.PI/2 + pct * Math.PI*2);
      ctx.stroke();
    }
  });
}

function _liftedLbFor(k){
  return ((state.days[k] || {}).sessions || [])
    .reduce((n, x) => n + (x.weight||0)*(x.reps||0)*(x.sets||1), 0);
}

function _drawDayMini(canvas, k){
  // 3 tiny concentric rings per day: move / exercise / calories
  const ctx = canvas.getContext("2d");
  const g = getActivityGoals();
  const a = getActivityForDay(k);
  const cal = totalsFor(k).cal;
  const calG = state.goals.cal || 2200;
  const rings = [
    { color:("" + TC.acc + ""), track:("" + TC.cell2 + ""), val:a.move,     goal:g.move,     r:13, lw:3.5 },
    { color:("" + TC.acc + ""), track:("" + TC.cell2 + ""), val:a.exercise, goal:g.exercise, r:9,  lw:3.5 },
    { color:("" + TC.acc3 + ""), track:("" + TC.cell2 + ""), val:cal,        goal:calG,       r:5,  lw:3.5 },
  ];
  const w = canvas.width, h = canvas.height, cx = w/2, cy = h/2;
  ctx.clearRect(0,0,w,h);
  rings.forEach(ring => {
    ctx.beginPath(); ctx.lineWidth = ring.lw; ctx.lineCap = "butt";
    ctx.strokeStyle = ring.track; ctx.arc(cx, cy, ring.r, 0, Math.PI*2); ctx.stroke();
    const pct = Math.min(1, ring.val / Math.max(1, ring.goal));
    if(pct > 0.02){
      ctx.beginPath(); ctx.lineCap = "round"; ctx.strokeStyle = ring.color;
      ctx.arc(cx, cy, ring.r, -Math.PI/2, -Math.PI/2 + pct*Math.PI*2); ctx.stroke();
    }
  });
}

function renderDeck(){
  if(!document.getElementById("commandDeck")) return;
  const g = getActivityGoals();
  const gl = state.goals || {};
  const calG = gl.cal || 2200;
  const watG = gl.water || 64;

  // ---- Day selector strip (Mon–Sun, mini rings, tap to switch) ----
  const days = document.getElementById("deckDays");
  if(days){
    const mon = weekStart(new Date(currentDate + "T12:00:00"));
    let html = "";
    for(let i = 0; i < 7; i++){
      const d = new Date(mon.getTime() + i*86400000);
      const k = todayKey(d);
      const isSel = k === currentDate;
      const isToday = k === todayKey();
      html += `<button class="dk-dc ${isSel?"sel":""}" data-date="${k}">
        <span class="dk-dc-l ${isToday?"today":""}">${d.toLocaleDateString(undefined,{weekday:"narrow"})}</span>
        <canvas width="34" height="34"></canvas>
      </button>`;
    }
    days.innerHTML = html;
    days.querySelectorAll(".dk-dc").forEach(b => {
      _drawDayMini(b.querySelector("canvas"), b.dataset.date);
      b.addEventListener("click", () => { currentDate = b.dataset.date; renderAll(); });
    });
  }

  // ---- Fitness ring stack + stats for the selected day ----
  const a = getActivityForDay(currentDate);
  const lifted = _liftedLbFor(currentDate);
  drawRingStack("deckFitRings", [
    { color:("" + TC.acc + ""), track:("" + TC.cell2 + ""), val:a.move,     goal:g.move,     r:56, lw:13 },
    { color:("" + TC.acc + ""), track:("" + TC.cell2 + ""), val:a.exercise, goal:g.exercise, r:41, lw:13 },
    { color:("" + TC.acc3 + ""), track:("" + TC.cell2 + ""), val:a.stand,    goal:g.stand,    r:26, lw:13 },
  ]);
  const fs = document.getElementById("deckFitStats");
  if(fs) fs.innerHTML = `
    <div class="dds-h">FITNESS</div>
    <div class="dds"><i style="color:${TC.acc}">Move</i><b>${Math.round(a.move)}</b><s>/${g.move} cal</s></div>
    <div class="dds"><i style="color:${TC.acc}">Exercise</i><b>${Math.round(a.exercise)}</b><s>/${g.exercise} min</s></div>
    <div class="dds"><i style="color:${TC.acc3}">Stand</i><b>${Math.round(a.stand)}</b><s>/${g.stand} hr</s></div>
    <div class="dds"><i style="color:${TC.txt2}">Lifted</i><b>${Math.round(lifted).toLocaleString()}</b><s>${unit()}</s></div>`;

  // ---- Nutrition ring stack + stats for the selected day ----
  const t = totalsFor(currentDate);
  drawRingStack("deckNutRings", [
    { color:("" + TC.acc2 + ""), track:("" + TC.cell2 + ""), val:t.cal, goal:calG,           r:56, lw:13 },
    { color:("" + TC.acc3 + ""), track:("" + TC.cell2 + ""), val:t.p,   goal:gl.protein||1,  r:41, lw:13 },
    { color:("" + TC.acc + ""), track:("" + TC.cell2 + ""), val:t.c,   goal:gl.carbs||1,    r:26, lw:13 },
  ]);
  const ns = document.getElementById("deckNutStats");
  if(ns) ns.innerHTML = `
    <div class="dds-h">NUTRITION</div>
    <div class="dds"><i style="color:${TC.acc2}">Calories</i><b>${Math.round(t.cal)}</b><s>/${calG}</s></div>
    <div class="dds"><i style="color:${TC.acc3}">Protein</i><b>${Math.round(t.p)}</b><s>/${gl.protein||0} g</s></div>
    <div class="dds"><i style="color:${TC.acc}">Carbs</i><b>${Math.round(t.c)}</b><s>/${gl.carbs||0} g</s></div>
    <div class="dds"><i style="color:${TC.acc}">Fat</i><b>${Math.round(t.f)}</b><s>/${gl.fat||0} g</s></div>`;

  // ---- Water row (one line, one-tap +8) ----
  const wr = document.getElementById("deckWaterRow");
  if(wr){
    const water = (state.days[currentDate] || {}).water || 0;
    wr.innerHTML = `
      <span class="dw-lbl">WATER</span>
      <div class="bar dw-bar"><div class="bar-fill" style="width:${Math.min(100,(water/watG)*100)}%;background:${TC.acc3}"></div></div>
      <b>${Math.round(water)}/${watG} oz</b>
      <button class="dn-w-add" id="deckWaterAdd">+8</button>`;
    wr.querySelector("#deckWaterAdd").addEventListener("click", () => {
      const day = dayObj(currentDate);
      day.water = (day.water || 0) + 8;
      save(); renderDeck();
      toast("+8 oz water", "cyan");
    });
  }

}

onReady(() => {
});


// =================================================================
// CARDIO LOGGER — type picker, MET calories, live timer or manual
// =================================================================
const CARDIO_TYPES = [
  { id:"bike",      name:"Indoor Bike",     met:6.8 },
  { id:"walk",      name:"Walk",            met:3.3 },
  { id:"speedwalk", name:"Speed Walk",      met:4.8 },
  { id:"uphill",    name:"Uphill Walk",     met:6.0, incline:true },
  { id:"run",       name:"Run",             met:9.8 },
  { id:"elliptical",name:"Elliptical",      met:5.0 },
  { id:"stair",     name:"Stairmaster",     met:9.0 },
  { id:"row",       name:"Row Erg",         met:7.0 },
  { id:"swim",      name:"Swim",            met:7.0 },
  { id:"crossfit",  name:"CrossFit",        met:8.0 },
  { id:"hiitclass", name:"HIIT Class",      met:8.0 },
  { id:"spin",      name:"Spin Class",      met:8.5 },
  { id:"bootcamp",  name:"Bootcamp",        met:8.0 },
  { id:"zumba",     name:"Zumba",           met:6.6 },
  { id:"pilates",   name:"Pilates",         met:3.8 },
  { id:"yoga",      name:"Yoga",            met:3.0 },
];

let _cardioTimer = null, _cardioStart = null, _cardioElapsed = 0;


// =================================================================
// WORKOUT LIBRARY — build named workouts, assign to days, start
// =================================================================
const MACHINE_LIST = [
  "Leg Press","Hack Squat","Leg Extension","Leg Curl","Calf Raise Machine",
  "Hip Thrust Machine","Hip Abductor","Hip Adductor","Smith Machine Squat",
  "Lat Pulldown","Seated Cable Row","T-Bar Row","Assisted Pull-up",
  "Chest Press Machine","Pec Deck","Cable Fly","Shoulder Press Machine",
  "Lateral Raise Machine","Cable Tricep Pushdown","Cable Curl","Preacher Curl Machine",
  "Ab Crunch Machine","Cable Woodchop","Back Extension"
];
const WORKOUT_STYLES = ["Lift Day","HIIT · Grouped Superset","Circuit","CrossFit","Cardio + Lift"];

function getWorkoutLib(){
  if(!state.workoutLib) state.workoutLib = [];
  return state.workoutLib;
}

function renderWorkoutLib(){
  let card = document.getElementById("workoutLibCard");
  const planView = document.getElementById("view-plan");
  if(!planView) return;
  if(!card){
    card = document.createElement("div");
    card.id = "workoutLibCard";
    card.className = "card wl-card";
    planView.appendChild(card);
  }
  const lib = getWorkoutLib();
  const rows = lib.map(w => `
    <div class="wl-row" data-id="${w.id}">
      <div class="wl-info">
        <div class="wl-name">${escape(w.name)}</div>
        <div class="wl-meta">${escape(w.style)} · ${w.exercises.length} exercises</div>
      </div>
      <div class="wl-actions">
        <button class="wl-btn wl-start" data-wl-start title="Start now">Start</button>
        <button class="wl-btn" data-wl-assign title="Put on a weekday">Assign</button>
        <button class="wl-btn" data-wl-edit title="Edit">✎</button>
        <button class="wl-btn wl-del" data-wl-del title="Delete">×</button>
      </div>
    </div>
  `).join("");
  card.innerHTML = `
    <div class="card-head">
      <span class="card-eyebrow">MY WORKOUTS — build once, run forever</span>
      <button class="link-btn-sm" id="wlNew">+ Build workout</button>
    </div>
    ${rows || `<p class="wl-empty">No saved workouts yet. Build Leg Day, Back Day, your HIIT circuit — pick the exact machines and lifts, then assign to weekdays.</p>`}
  `;
  card.querySelector("#wlNew").addEventListener("click", () => openWorkoutBuilder());
  card.querySelectorAll(".wl-row").forEach(row => {
    const w = lib.find(x => x.id === row.dataset.id);
    if(!w) return;
    row.querySelector("[data-wl-start]").addEventListener("click", () => startLibWorkout(w));
    row.querySelector("[data-wl-assign]").addEventListener("click", () => assignLibWorkout(w));
    row.querySelector("[data-wl-edit]").addEventListener("click", () => openWorkoutBuilder(w));
    row.querySelector("[data-wl-del]").addEventListener("click", () => {
      confirmDestructive({
        title: `Delete "${w.name}"?`,
        body: `${(w.exercises||[]).length} movement${(w.exercises||[]).length===1?"":"s"}. Workouts already logged from it stay in your history.`,
        cta: "DELETE",
      }, () => {
        state.workoutLib = lib.filter(x => x.id !== w.id);
        save(); renderWorkoutLib();
        toast(`Deleted ${w.name}`, "pink");
      });
    });
  });
}

function openWorkoutBuilder(existing){
  const w = existing || { name:"", style:"Lift Day", exercises:[] };
  const chosen = new Set(w.exercises.map(e => e.name));
  const favLifts = getFavLifts();
  const favCatHtml = favLifts.length ? `
    <div class="wb-cat">
      <div class="wb-cat-h">Favorites</div>
      <div class="wb-cat-list">
        ${favLifts.map(l => `
          <label class="wb-ex ${chosen.has(l)?"on":""}">
            <input type="checkbox" data-wb-ex="${escape(l)}" ${chosen.has(l)?"checked":""}>
            <span>${escape(l)}</span>
          </label>
        `).join("")}
      </div>
    </div>` : "";
  const catHtml = favCatHtml + LIFT_CATEGORIES.map(cat => `
    <div class="wb-cat">
      <div class="wb-cat-h">${escape(cat.name)}</div>
      <div class="wb-cat-list">
        ${cat.lifts.map(l => `
          <label class="wb-ex ${chosen.has(l)?"on":""}">
            <input type="checkbox" data-wb-ex="${escape(l)}" ${chosen.has(l)?"checked":""}>
            <span>${escape(l)}</span>
          </label>
        `).join("")}
      </div>
    </div>
  `).join("");
  const machHtml = `
    <div class="wb-cat">
      <div class="wb-cat-h">Machines</div>
      <div class="wb-cat-list">
        ${MACHINE_LIST.map(l => `
          <label class="wb-ex ${chosen.has(l)?"on":""}">
            <input type="checkbox" data-wb-ex="${escape(l)}" ${chosen.has(l)?"checked":""}>
            <span>${escape(l)}</span>
          </label>
        `).join("")}
      </div>
    </div>
  `;
  const styleOpts = WORKOUT_STYLES.map(st => `<option ${st===w.style?"selected":""}>${st}</option>`).join("");
  openModal(existing ? "Edit workout" : "Build workout", `
    <div class="form-grid">
      <label><span>Name it</span><input id="wbName" type="text" maxlength="30" placeholder="Leg Day / Back + Bis / HIIT A" value="${escape(w.name)}"></label>
      <label><span>Style</span><select id="wbStyle">${styleOpts}</select></label>
    </div>
    <p class="wb-hint">Tap every lift + machine that belongs in this workout. Log sets live when you run it.</p>
    <div class="wb-picker">${catHtml}${machHtml}</div>
    <label style="margin-top:8px"><span>Custom exercise (optional)</span><input id="wbCustom" type="text" placeholder="e.g. Sled Push — press Enter to add" maxlength="40"></label>
    <div id="wbCustomList" class="wb-custom-list">${w.exercises.filter(e => e.custom).map(e => `<span class="wb-chip" data-name="${escape(e.name)}">${escape(e.name)} <b>×</b></span>`).join("")}</div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="wbSave">${existing ? "SAVE CHANGES" : "SAVE WORKOUT"}</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    root.querySelectorAll(".wb-ex input").forEach(cb => cb.addEventListener("change", () => {
      cb.closest(".wb-ex").classList.toggle("on", cb.checked);
    }));
    const customInput = document.getElementById("wbCustom");
    const customList = document.getElementById("wbCustomList");
    const addChip = (name) => {
      const span = document.createElement("span");
      span.className = "wb-chip"; span.dataset.name = name;
      span.innerHTML = `${escape(name)} <b>×</b>`;
      span.querySelector("b").addEventListener("click", () => span.remove());
      customList.appendChild(span);
    };
    customList.querySelectorAll(".wb-chip b").forEach(b => b.addEventListener("click", () => b.closest(".wb-chip").remove()));
    customInput.addEventListener("keydown", (e) => {
      if(e.key === "Enter"){
        e.preventDefault();
        const v = customInput.value.trim();
        if(v){ addChip(v); customInput.value = ""; }
      }
    });
    document.getElementById("wbSave").addEventListener("click", () => {
      const name = document.getElementById("wbName").value.trim();
      if(!name){ toast("Name the workout", "pink"); return; }
      const picked = Array.from(root.querySelectorAll(".wb-ex input:checked")).map(cb => ({ name: cb.dataset.wbEx }));
      const customs = Array.from(customList.querySelectorAll(".wb-chip")).map(c => ({ name: c.dataset.name, custom: true }));
      const exercises = [...picked, ...customs];
      if(!exercises.length){ toast("Pick at least one exercise", "pink"); return; }
      const lib = getWorkoutLib();
      if(existing){
        existing.name = name;
        existing.style = document.getElementById("wbStyle").value;
        existing.exercises = exercises;
      } else {
        lib.unshift({ id: uid(), name, style: document.getElementById("wbStyle").value, exercises });
      }
      save(); closeModal(); renderWorkoutLib();
      toast(`Saved: ${name} (${exercises.length} exercises)`, "cyan");
    });
  });
}

function assignLibWorkout(w){
  const names = ["sun","mon","tue","wed","thu","fri","sat"];
  const labels = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
  openModal(`Assign "${w.name}"`, `
    <p class="wb-hint">Pick the day(s) this week. It lands on the planner with the full exercise list — the session logger reads it from there.</p>
    <div class="wb-days">
      ${labels.map((l,i) => `<label class="wb-dayrow"><input type="checkbox" data-day="${names[i]}"><span>${l}</span></label>`).join("")}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="wbAssignGo">Assign</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    document.getElementById("wbAssignGo").addEventListener("click", () => {
      const days = Array.from(root.querySelectorAll("[data-day]:checked")).map(cb => cb.dataset.day);
      if(!days.length){ toast("Pick a day", "pink"); return; }
      const plan = getPlan();
      const wk = weekKey(weekStart(new Date()));
      if(!plan[wk]) plan[wk] = {};
      days.forEach(d => {
        plan[wk][d] = { type: w.name, exercises: w.exercises.map(e => ({ name: e.name, scheme: e.scheme || "" })) };
      });
      save(); closeModal();
      renderDeck();
      toast(`${w.name} → ${days.length} day${days.length===1?"":"s"}`, "cyan");
    });
  });
}

function startLibWorkout(w){
  const plan = getPlan();
  const wk = weekKey(weekStart(new Date()));
  const dayName = ["sun","mon","tue","wed","thu","fri","sat"][new Date().getDay()];
  if(!plan[wk]) plan[wk] = {};
  plan[wk][dayName] = { type: w.name, exercises: w.exercises.map(e => ({ name: e.name, scheme: e.scheme || "" })) };
  save();
  hvOpen(todayKey(), "logger");
}


// Resolve body parts for ANY exercise name: exact map first, then keywords
// (covers machines like Lat Pulldown / Leg Press and free-typed customs).
function partsForExercise(name){
  const n = (name || "").toLowerCase();
  if(BODY_PART_MAP[n]) return BODY_PART_MAP[n];
  const fromRep = (typeof repdbParts === "function") ? repdbParts(n) : null;
  if(fromRep) return fromRep;
  const fromDb = (typeof exdbParts === "function") ? exdbParts(n) : null;
  if(fromDb) return fromDb;
  const out = new Set();
  if(/squat|lunge|leg press|leg extension|leg curl|hamstring|quad|calf|step.?up|sled|thruster|\brdl\b/.test(n)){ out.add("legs"); }
  if(/squat|deadlift|\brdl\b|hip thrust|thruster|glute|kick.?back|abduct|bridge/.test(n)){ out.add("glutes"); }
  if(/deadlift|\brdl\b|row\b|pull.?down|pull.?up|chin.?up|pullover|back extension|shrug|face pull|t-bar|lat\b/.test(n)){ out.add("back"); }
  if(/bench|push.?up|chest|pec|fly|dip/.test(n)){ out.add("chest"); }
  if(/press$|overhead|shoulder|lateral raise|front raise|arnold|jerk|snatch/.test(n)){ out.add("shoulders"); }
  if(/curl|tricep|extension$|pushdown|skull|close.?grip|dip/.test(n)){ out.add("arms"); }
  if(/ab |abs\b|crunch|plank|sit.?up|woodchop|core|hollow|l-sit|leg raise/.test(n)){ out.add("core"); }
  // leg-machine names must not hit arms via "curl"/"extension$"
  if(/leg (curl|extension)|hamstring/.test(n)){ out.delete("arms"); }
  return Array.from(out);
}

function _bodyPartLastHit(){
  const lastHit = {};
  const keys = Object.keys(state.days).sort().reverse().slice(0, 60);
  for(const k of keys){
    ((state.days[k] || {}).sessions || []).forEach(s => {
      const parts = partsForExercise(s.name);
      parts.forEach(p => { if(!lastHit[p] || k > lastHit[p]) lastHit[p] = k; });
    });
  }
  return lastHit;
}


onReady(() => {
  // v41: was go("plan") — a view deleted in v18. The week lives on Fitness,
  // and tapping a day there opens the day sheet.
});


// =================================================================
// GOALS VIEW — contract + targets + weight-vs-goal
// =================================================================
function renderGoalsView(){
  try{ renderPlanCard(); }catch(e){ console.warn("plan card", e); }
  try{ renderMacroCalc("goalsMacroCalc"); }catch(e){ console.warn("goals macro calc", e); }
  const grid = document.getElementById("gsGrid");
  if(grid){
    const gl = state.goals || {};
    const cells = [
      ["Calories", (gl.cal||0) + " kcal"],
      ["Protein", (gl.protein||0) + " g"],
      ["Carbs", (gl.carbs||0) + " g"],
      ["Fat", (gl.fat||0) + " g"],
      ["Water", (gl.water||0) + " " + unitVol()],
      ["Goal weight", gl.weight ? gl.weight + " " + unit() : "not set"],
    ];
    grid.innerHTML = cells.map(([l,v]) => `<div class="gs-cell"><span>${l}</span><b>${escape(String(v))}</b></div>`).join("");
  }
  // Weight vs goal mini chart (plain canvas, newest 20 weigh-ins)
  const cv = document.getElementById("gpChart");
  if(cv && cv.getContext){
    const ctx = cv.getContext("2d");
    const wts = (state.weights || []).slice(-20);
    const goalW = (state.goals || {}).weight;
    cv.width = cv.clientWidth || 320;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const meta = document.getElementById("gpMeta");
    if(wts.length < 2){
      if(meta) meta.textContent = "log 2+ weigh-ins to see the trend";
    } else {
      const vals = wts.map(w => w.val);
      const min = Math.min(...vals, goalW || Infinity) - 2;
      const max = Math.max(...vals, goalW || -Infinity) + 2;
      const X = (i) => 6 + (i/(wts.length-1)) * (cv.width - 12);
      const Y = (v) => 6 + (1 - (v - min)/(max - min)) * (cv.height - 12);
      if(goalW){
        ctx.strokeStyle = ("" + TC.acc + ""); ctx.setLineDash([4,4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, Y(goalW)); ctx.lineTo(cv.width, Y(goalW)); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = ("" + TC.acc3 + ""); ctx.lineWidth = 2;
      ctx.beginPath();
      wts.forEach((w, i) => { i ? ctx.lineTo(X(i), Y(w.val)) : ctx.moveTo(X(i), Y(w.val)); });
      ctx.stroke();
      const last = vals[vals.length-1];
      if(meta) meta.textContent = goalW
        ? `${last} ${unit()} now · ${Math.abs(last - goalW).toFixed(1)} ${unit()} to ${goalW}`
        : `${last} ${unit()} — set a goal weight in Settings`;
    }
  }
}

onReady(() => {
  on("#goalsEditBtn", "click", () => {
    go("settings");
    setTimeout(() => {
      const f = document.getElementById("goalsForm");
      if(f) f.scrollIntoView({ behavior:"smooth", block:"center" });
    }, 150);
  });
});


// =================================================================
// MUSCLE MAP v2 — Fitbod-style recency map + fresh groups stats
// =================================================================
const MUSCLE_PARTS = ["chest","back","shoulders","arms","legs","glutes","core"];
function _daysSincePart(){
  // days since each part was last trained (null = never in 60d window)
  const lastHit = _bodyPartLastHit();
  const today = new Date(); today.setHours(0,0,0,0);
  const out = {};
  MUSCLE_PARTS.forEach(p => {
    out[p] = lastHit[p] ? Math.round((today - new Date(lastHit[p] + "T00:00:00")) / 86400000) : null;
  });
  return out;
}
function _muscleFill(days){
  if(days === null) return ("" + TC.fig + "");       // never trained — neutral
  if(days <= 2) return ("" + TC.acc + "");           // just hit — recovering (red like Fitbod's worked)
  if(days <= 5) return ("" + TC.acc2 + "");           // recently
  if(days <= 8) return ("" + TC.acc + "");           // fresh — ready to train
  return ("" + TC.fig + "");                          // stale — going cold
}
// The body figure: male or female, front or back, one view at a time with
// a flip button. Shapes are from react-native-body-highlighter (MIT),
// shipped in body.js; each muscle carries data-part so recency colour and
// tap-through work as before.
// Finer than the seven parts: each drawn muscle (biceps, triceps, quads,
// hamstrings, lats/mid-back, traps…) gets its own recency, from the same
// region resolver the Muscle coverage card uses. A lift the resolver
// cannot place falls back to colouring its whole body part.
const SLUG_REGIONS = {
  chest:["chest.upperchest","chest.midchest","chest.lowerchest"], abs:["core.abs","core.deepcore"], obliques:["core.obliques"],
  "lower-back":["back.erectors"], "upper-back":["back.lats","back.midback"], trapezius:["back.traps"],
  deltoids:["shoulders.frontdelt","shoulders.sidedelt","shoulders.reardelt","back.reardelt"],
  biceps:["arms.biceps"], triceps:["arms.triceps"], forearm:["arms.forearms"], gluteal:["glutes.glutemax","glutes.glutemed"],
  quadriceps:["legs.quads"], knees:["legs.quads"], hamstring:["legs.hams"], adductors:["legs.adductors"], calves:["legs.calves"], tibialis:["legs.calves"],
};
const SLUG_PART = { chest:"chest", abs:"core", obliques:"core", "lower-back":"back", "upper-back":"back", trapezius:"back", deltoids:"shoulders", biceps:"arms", triceps:"arms", forearm:"arms", gluteal:"glutes", quadriceps:"legs", knees:"legs", hamstring:"legs", adductors:"legs", calves:"legs", tibialis:"legs" };
// How hard one lift works each drawn muscle: { slug: 1..5 } from the emphasis
// ratings; a lift nothing can place falls back to its whole body part.
function _slugLevelsForLift(name){
  const out = {}; let lv = {}; try{ lv = emphasisForExercise(name).levels; }catch(e){ _report("slug levels", e); }
  Object.keys(SLUG_REGIONS).forEach(slug => { const m = Math.max(0, ...SLUG_REGIONS[slug].map(r => lv[r] || 0)); if(m) out[slug] = m; });
  if(!Object.keys(out).length){ const parts = partsForExercise(name) || []; Object.keys(SLUG_PART).forEach(slug => { if(parts.includes(SLUG_PART[slug])) out[slug] = 4; }); }
  return out;
}
// muscles a lift trains at all (directly or assisting)
function _slugsForLift(name){ const lv = _slugLevelsForLift(name); return Object.keys(lv).filter(k => lv[k] >= 2); }
// Recovery counts direct work only: a muscle that only assisted is not "trained" for rest purposes.
function _daysSinceSlug(){
  const last = {};
  Object.keys(state.days).sort().reverse().slice(0, 60).forEach(k => ((state.days[k] || {}).sessions || []).forEach(s => {
    if(!s || !s.name || s.type === "cardio") return;
    const lv = _slugLevelsForLift(s.name); Object.keys(lv).forEach(slug => { if(lv[slug] >= 4 && (!last[slug] || k > last[slug])) last[slug] = k; });
  }));
  const today = new Date(); today.setHours(0,0,0,0); const out = {};
  Object.keys(last).forEach(slug => { out[slug] = Math.round((today - new Date(last[slug] + "T00:00:00")) / 86400000); });
  return out;
}
// THIS WORKOUT: only the muscles the selected day's lifts used.
const SLUG_NAME = { chest:"Chest", abs:"Abs", obliques:"Obliques", "lower-back":"Lower back", "upper-back":"Lats and upper back", trapezius:"Traps", deltoids:"Shoulders", biceps:"Biceps", triceps:"Triceps", forearm:"Forearms", gluteal:"Glutes", quadriceps:"Quads", hamstring:"Hamstrings", adductors:"Inner thigh", calves:"Calves" };
// { slug: highest level any of the day's lifts gave it }
function _slugLevelsOn(dateKey){
  const out = {};
  (((state.days || {})[dateKey] || {}).sessions || []).forEach(s => { if(!s || !s.name || s.type === "cardio") return;
    const lv = _slugLevelsForLift(s.name); Object.keys(lv).forEach(k => { if(lv[k] >= 2 && lv[k] > (out[k] || 0)) out[k] = lv[k]; }); });
  return out;
}
function _slugsWorkedOn(dateKey){ return new Set(Object.keys(_slugLevelsOn(dateKey))); }
// One concrete suggestion for a workout: the group it skipped that has gone
// longest without work (never-trained first), with a lift that fixes it.
function _addOneMore(worked){
  if(!worked || !worked.size) return null;
  const sd = _daysSinceSlug();
  const missed = Object.keys(SLUG_NAME).filter(k => !worked.has(k));
  if(!missed.length) return null;
  missed.sort((a, b) => (sd[b] === undefined ? 9999 : sd[b]) - (sd[a] === undefined ? 9999 : sd[a]));
  const slug = missed[0]; const region = (SLUG_REGIONS[slug] || []).find(r => SUB_FIX[r]);
  return { slug, name: SLUG_NAME[slug], fix: region ? SUB_FIX[region] : "One lift for " + SLUG_NAME[slug].toLowerCase() };
}
function bodyFigureHtml(F){
  const ui = state.ui = state.ui || {};
  const sex = ui.mmSex || (profileSex() === "male" ? "male" : "female");
  const side = ui.mmSide === "back" ? "back" : "front";
  const fig = window.BODYFIG && window.BODYFIG[sex] && window.BODYFIG[sex][side];
  if(!fig) return `<div class="hv-empty">Body figure unavailable.</div>`;
  // one <path> per shape: the female paths start with relative moves, so
  // merging left + right into a single path scatters them across the figure
  const wLv = _slugLevelsOn(currentDate), worked = new Set(Object.keys(wLv));
  const lvOf = (slug) => wLv[slug] || (slug === "knees" ? wLv.quadriceps : slug === "tibialis" ? wLv.calves : 0) || 0;
  // "This workout" is the default whenever the selected day has lifts.
  const mode = ui.mmMode === "recovery" || (!worked.size && ui.mmMode !== "workout") ? "recovery" : "workout";
  const sd = mode === "recovery" ? _daysSinceSlug() : null;
  const fillFor = (slug) => mode === "workout" ? (lvOf(slug) >= 4 ? ("" + TC.acc + "") : lvOf(slug) ? "url(#mmHatch)" : ("" + TC.fig + ""))
                                               : _muscleFill(sd[slug] === undefined ? null : sd[slug]);
  const shapes = fig.p.map(([part, slug, ds]) => ds.map(d => part
    ? `<path data-part="${part}" data-slug="${slug}" class="mm-m" d="${d}" fill="${fillFor(slug)}"/>`
    : `<path class="mm-b ${slug === "hair" ? "mm-hair" : ""}" d="${d}"/>`).join("")).join("");
  return `<div class="mm-wrap">
      <div class="hm-seg mm-mode">${[["workout","This workout"],["recovery","Recovery"]].map(([id, l]) => `<button type="button" class="${mode === id ? "on" : ""}" data-mmmode="${id}">${l}</button>`).join("")}</div>
      <div class="mm-ctl">
        <div class="hm-seg mm-sex">${[["female","Female"],["male","Male"]].map(([id, l]) => `<button type="button" class="${sex === id ? "on" : ""}" data-mmsex="${id}">${l}</button>`).join("")}</div>
        <span class="mm-side">Swipe to turn</span>
      </div>
      <svg class="mm-svg" viewBox="${fig.vb}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${sex} body, ${side}">${_emHatch("mmHatch", fig.vb)}
        <path class="mm-o" d="${fig.o}"/>${shapes}
      </svg>
      <button type="button" class="mm-flip" id="mmFlip" aria-label="Flip to ${side === "front" ? "back" : "front"}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 5 0 0 1 16 0"/><path d="M20 12a8 5 0 0 1-12 4.3"/><path d="M5 16.5l3-.2-.3 3"/></svg></button>
      ${mode === "workout"
        ? `<div class="mm-legend"><span><i style="background:${TC.acc}"></i>Trained directly</span><span><i style="${_emSwatch()}"></i>Assisted</span><span><i style="background:${TC.fig}"></i>Not worked</span></div>
           <div class="mm-lists">
             <div><span>${escape(fmtDate(currentDate))} · trained directly</span><b>${Object.keys(SLUG_NAME).filter(k => wLv[k] >= 4).map(k => SLUG_NAME[k]).join(" · ") || (worked.size ? "Nothing directly" : "No lifts logged this day")}</b></div>
             ${Object.keys(SLUG_NAME).some(k => wLv[k] && wLv[k] < 4) ? `<div><span>Assisted</span><em>${Object.keys(SLUG_NAME).filter(k => wLv[k] && wLv[k] < 4).map(k => SLUG_NAME[k]).join(" · ")}</em></div>` : ""}
             <div><span>Not worked</span><em>${Object.keys(SLUG_NAME).filter(k => !worked.has(k)).map(k => SLUG_NAME[k]).join(" · ") || "Nothing: every group was hit"}</em></div>
             ${(() => { const add = _addOneMore(worked); return add ? `<div class="mm-add"><span>Add one more</span><b>${escape(add.name)}</b><em>${escape(add.fix)}</em></div>` : ""; })()}
           </div>`
        : `<div class="mm-legend"><span><i style="background:${TC.acc}"></i>0–2 days</span><span><i style="background:${TC.acc2}"></i>3–5</span><span><i style="background:${TC.acc}"></i>6–8</span><span><i style="background:${TC.fig}"></i>9+ or none</span></div>`}
    </div>`;
}
function renderMuscleMap(){
  const fit = document.getElementById("view-fitness");
  if(!fit) return;
  let card = document.getElementById("muscleMapCard");
  const grid = fit.querySelector(".grid-12");
  if(!card){
    card = document.createElement("div");
    card.id = "muscleMapCard";
    card.className = "card span-12";
    card.dataset.fsec = "summary";
    if(grid) grid.insertBefore(card, grid.firstChild);
    else fit.appendChild(card);
  }
  const ds = _daysSincePart();
  // Fitbod-style headline stats
  const allDays = Object.values(ds).filter(v => v !== null);
  const daysSinceWorkout = allDays.length ? Math.min(...allDays) : null;
  const fresh = MUSCLE_PARTS.filter(p => ds[p] === null || ds[p] >= 3).length;
  const stale = MUSCLE_PARTS.filter(p => ds[p] !== null && ds[p] >= 9);
  const F = (p) => _muscleFill(ds[p]);
  card.innerHTML = `
    <div class="mm-stats">
      <div class="mm-stat"><b>${daysSinceWorkout === null ? "—" : daysSinceWorkout}</b><span>${daysSinceWorkout === 1 ? "DAY" : "DAYS"} SINCE<br>LAST WORKOUT</span></div>
      <div class="mm-stat mm-right"><b>${fresh}</b><span>FRESH MUSCLE<br>GROUPS</span></div>
    </div>
    ${bodyFigureHtml(F)}
    ${stale.length ? `<div class="mm-callout">GOING COLD: ${stale.map(p => p.toUpperCase()).join(" · ")} — ${ds[stale[0]]}+ days. Build them into this week.</div>` : ""}
  `;
  card.querySelectorAll("[data-mmmode]").forEach(b => b.addEventListener("click", () => { (state.ui = state.ui || {}).mmMode = b.getAttribute("data-mmmode"); save(); renderMuscleMap(); }));
  card.querySelectorAll("[data-mmsex]").forEach(b => b.addEventListener("click", () => { (state.ui = state.ui || {}).mmSex = b.getAttribute("data-mmsex"); save(); renderMuscleMap(); }));
  // Turn her: the round button, or swipe the figure sideways. She turns in
  // 3D — rotate to edge-on, swap front/back, rotate out — no label needed.
  const turn = (dir) => { const svg = card.querySelector(".mm-svg"); const ui = state.ui = state.ui || {}; if(!svg || card._turning) return; card._turning = true;
    svg.style.transition = "transform .16s ease-in"; svg.style.transform = `perspective(900px) rotateY(${dir * 90}deg)`;
    setTimeout(() => { ui.mmSide = ui.mmSide === "back" ? "front" : "back"; save(); renderMuscleMap();
      const n = card.querySelector(".mm-svg"); if(n){ n.style.transform = `perspective(900px) rotateY(${-dir * 90}deg)`; requestAnimationFrame(() => requestAnimationFrame(() => { n.style.transition = "transform .2s ease-out"; n.style.transform = "perspective(900px) rotateY(0deg)"; })); }
      card._turning = false; }, 170); };
  const flip = card.querySelector("#mmFlip"); if(flip) flip.addEventListener("click", () => turn(1));
  const fig = card.querySelector(".mm-svg");
  if(fig){ let x0 = null, moved = false;
    fig.addEventListener("pointerdown", (e) => { x0 = e.clientX; moved = false; });
    fig.addEventListener("pointermove", (e) => { if(x0 == null) return; const dx = e.clientX - x0; if(Math.abs(dx) > 12){ moved = true; fig.style.transform = `perspective(900px) rotateY(${Math.max(-80, Math.min(80, dx * 0.6))}deg)`; } });
    const end = (e) => { if(x0 == null) return; const dx = e.clientX - x0; x0 = null; if(Math.abs(dx) > 45) turn(dx > 0 ? 1 : -1); else if(moved){ fig.style.transition = "transform .15s"; fig.style.transform = "none"; } };
    fig.addEventListener("pointerup", end); fig.addEventListener("pointercancel", end);
    fig.addEventListener("click", (e) => { if(moved){ e.stopPropagation(); e.preventDefault(); } }, true); }
  card.querySelectorAll("[data-part]").forEach(el => {
    el.style.cursor = "pointer";
    el.addEventListener("click", () => {
      const counts = _anatomyVolumeByPart(7);
      openAnatomyDetail(el.dataset.part, counts[el.dataset.part] || 0);
    });
  });
}


// =================================================================
// SUB-NAVS — fitness (Summary/PRs/Progress/Calendar/Saved) +
//            nutrition (Tracker/Summary/Saved/Calendar)
// =================================================================
function _tagFitnessSections(){
  // Assign each fitness card to a sub-section so chips can toggle them
  const tag = (sel, sec) => { const el = document.querySelector(sel); if(el){ const card = el.closest(".card, .plan-mini") || el; card.dataset.fsec = sec; } };
  tag("#muscleMapCard", "summary");
  tag("#fitWeekCard", "summary");
  tag("#fitDayCard", "summary");
  tag("#sessionCard", "summary");
  tag("#calCard", "calendar");
  tag("#liftsCard", "prs");
  tag("#heatmap", "progress");
  tag("#fitWodTitle", "summary");
  const bp = document.getElementById("bodyCoverageCard");
  if(bp) bp.dataset.fsec = "progress";
  const an = document.getElementById("anatomyCard");
  if(an) an.dataset.fsec = "summary";
}
let _fitSub = "summary";
function applyFitSub(){
  _tagFitnessSections();
  document.querySelectorAll("#fitSubnav .sub-chip").forEach(c =>
    c.classList.toggle("active", c.dataset.fsub === _fitSub));
  document.querySelectorAll('#view-fitness [data-fsec]').forEach(el => {
    el.classList.toggle("hidden", el.dataset.fsec !== _fitSub);
  });
}
onReady(() => {
  document.querySelectorAll("#fitSubnav .sub-chip").forEach(c => {
    c.addEventListener("click", () => {
      const sub = c.dataset.fsub;
      if(sub === "saved"){ go("library"); return; }
      _fitSub = sub;
      applyFitSub();
    });
  });
  // Nutrition chips: toggle sub-sections; Calendar opens the full
  // nutrition history overlay (Day/Week/Month/90D/Year)
  const NUT_SECTIONS = {
    diary:     ["#diaryCard", "#usualsRow"],
    calories:  ["#calSubCard"],
    nutrients: ["#nutSummaryCard", "#nutCalcCard", "#detailCard"],
    macros:    ["#macroSubCard"],
  };
  const applyNutSub = (sub) => {
    document.querySelectorAll("#nutSubnav .sub-chip").forEach(x =>
      x.classList.toggle("active", x.dataset.nsub === sub));
    const all = new Set(Object.values(NUT_SECTIONS).flat());
    all.forEach(sel => {
      document.querySelectorAll("#view-nutrition " + sel).forEach(el => el.classList.add("nsec-hide"));
    });
    (NUT_SECTIONS[sub] || []).forEach(sel => {
      document.querySelectorAll("#view-nutrition " + sel).forEach(el => el.classList.remove("nsec-hide"));
    });
    window._nutSub = sub;
    // Charts must draw AFTER their canvas is visible
    if(sub === "calories") renderCalSub();
    else if(sub === "macros") renderMacroSub();
    else if(sub === "nutrients"){
      const d = document.getElementById("detailCard");
      if(d) d.open = true;
      renderNutrientsTable();
    }
  };
  window._nutSub = "diary";
  document.querySelectorAll("#nutSubnav .sub-chip").forEach(c => {
    c.addEventListener("click", () => applyNutSub(c.dataset.nsub));
  });
});


// ONE stat band for every page. Was: a tiny ring canvas floating in dead
// space on the left with the numbers stacked in a single column beside it —
// five rows tall to show four numbers. Now: equal-width cells across the
// full width, each with its own progress bar, which is the job the ring was
// failing to do at that size.
function statBandHtml(items){
  return items.map(it => {
    const pct = (it.goal && it.goal > 0)
      ? Math.max(0, Math.min(100, (it.val / it.goal) * 100)) : null;
    const val = typeof it.val === "number"
      ? (it.val >= 10000 ? Math.round(it.val).toLocaleString() : Math.round(it.val * 10) / 10)
      : it.val;
    return `<span class="sb-cell">
      <i style="color:${it.color}">${escape(it.label)}</i>
      <b>${escape(String(val))}${it.unit ? `<u>${escape(it.unit)}</u>` : ""}</b>
      <em>${it.goal != null ? escape("of " + it.goal + (it.goalUnit || "")) : escape(it.sub || "")}</em>
      <span class="sb-bar">${pct != null ? `<i style="width:${pct}%;background:${it.color}"></i>` : ""}</span>
    </span>`;
  }).join("");
}


// ---- Training volume progress (Fitbod Overall Strength style) ----
let _fpScale = "m";
let _fpChartRef = null;
function _volumeBuckets(scale){
  // Returns [{label, vol}] oldest -> newest
  const out = [];
  const today = new Date(); today.setHours(0,0,0,0);
  const dayVol = (k) => ((state.days[k] || {}).sessions || [])
    .reduce((n, s) => n + (s.weight||0)*(s.reps||0)*(s.sets||1), 0);
  if(scale === "w"){
    for(let i = 6; i >= 0; i--){
      const d = new Date(today.getTime() - i*86400000);
      out.push({ label: d.toLocaleDateString(undefined,{weekday:"narrow"}), vol: dayVol(todayKey(d)) });
    }
  } else if(scale === "m" || scale === "6m"){
    const weeks = scale === "m" ? 5 : 26;
    for(let w = weeks-1; w >= 0; w--){
      const start = new Date(weekStart(today).getTime() - w*7*86400000);
      let v = 0;
      for(let i = 0; i < 7; i++) v += dayVol(todayKey(new Date(start.getTime() + i*86400000)));
      out.push({ label: start.toLocaleDateString(undefined,{month:"numeric",day:"numeric"}), vol: v });
    }
  } else {
    for(let m = 11; m >= 0; m--){
      const d = new Date(today.getFullYear(), today.getMonth()-m, 1);
      const end = new Date(d.getFullYear(), d.getMonth()+1, 1);
      let v = 0;
      Object.keys(state.days).forEach(k => {
        const dk = new Date(k + "T12:00:00");
        if(dk >= d && dk < end) v += dayVol(k);
      });
      out.push({ label: d.toLocaleDateString(undefined,{month:"narrow"}), vol: v });
    }
  }
  return out;
}
function renderFitProgress(){
  const cv = document.getElementById("fpChart");
  if(!cv || typeof Chart === "undefined") return;
  const data = _volumeBuckets(_fpScale);
  const vols = data.map(d => d.vol);
  const total = vols.reduce((a,b) => a+b, 0);
  const nonzero = vols.filter(v => v > 0);
  const best = nonzero.length ? Math.max(...nonzero) : 0;
  const avg = nonzero.length ? total/nonzero.length : 0;
  const half = Math.floor(vols.length/2);
  const firstHalf = vols.slice(0, half).reduce((a,b)=>a+b,0);
  const secondHalf = vols.slice(half).reduce((a,b)=>a+b,0);
  const set = (id, v) => { const el = document.getElementById(id); if(el) el.textContent = v; };
  set("fpBig", total > 0 ? Math.round(total).toLocaleString() + " " + unit() : "No data");
  set("fpSub", total > 0 ? `total volume (${unit()} × reps) this period` : "log lifts to see your volume trend");
  set("fpBest", best ? Math.round(best).toLocaleString() : "—");
  set("fpAvg", avg ? Math.round(avg).toLocaleString() : "—");
  set("fpTrend", (firstHalf > 0 || secondHalf > 0)
    ? (secondHalf >= firstHalf
        ? "▲ up " + (firstHalf ? Math.round(((secondHalf-firstHalf)/firstHalf)*100) + "%" : "")
        : "▼ down " + Math.round(((firstHalf-secondHalf)/Math.max(1,firstHalf))*100) + "%")
    : "—");
  document.querySelectorAll(".fp-scale").forEach(b =>
    b.classList.toggle("active", b.dataset.fp === _fpScale));
  if(_fpChartRef){ _fpChartRef.destroy(); _fpChartRef = null; }
  _fpChartRef = new Chart(cv.getContext("2d"), {
    type: "bar",
    data: {
      labels: data.map(d => d.label),
      datasets: [{ data: vols, backgroundColor: vols.map(v => v > 0 ? ("" + TC.acc + "") : ("" + TC.cell2 + "")), borderRadius: 2 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { enabled: true } },
      scales: {
        x: { grid: { display: false }, ticks: { color: ("" + TC.txt2 + ""), font: { size: 9 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } },
        y: { grid: { color: "rgba(255,255,255,.06)" }, ticks: { color: ("" + TC.txt2 + ""), font: { size: 9 }, maxTicksLimit: 5 } },
      },
    },
  });
}
onReady(() => {
  document.querySelectorAll(".fp-scale").forEach(b => {
    b.addEventListener("click", () => { _fpScale = b.dataset.fp; renderFitProgress(); });
  });
});

// ---- Nutrients table (MFP-style Total / Goal / Left) ----
function renderNutrientsTable(){
  const el = document.getElementById("ntTable");
  if(!el) return;
  const day = dayObj(currentDate);
  let cal=0,p=0,c=0,f=0,fiber=0,sugar=0;
  ["breakfast","lunch","dinner","snacks"].forEach(m => {
    (day.meals[m]||[]).forEach(it => {
      cal += it.cal||0; p += it.p||0; c += it.c||0; f += it.f||0;
      fiber += it.fiber||0; sugar += it.sugar||0;
    });
  });
  const g = goalsForDay(currentDate);
  const rows = [
    ["Calories", Math.round(cal), g.cal || 2200, ""],
    ["Protein", Math.round(p), g.protein || 0, "g"],
    ["Carbohydrates", Math.round(c), g.carbs || 0, "g"],
    ["Fiber", Math.round(fiber), g.fiber || 25, "g"],
    ["Sugar", Math.round(sugar), g.sugar || 25, "g"],
    ["Fat", Math.round(f), g.fat || 0, "g"],
  ];
  el.innerHTML = `
    <div class="nt-row nt-head"><span>Nutrient</span><b>Total</b><b>Goal</b><b>Left</b></div>
    ${rows.map(([name, tot, goal, u]) => {
      const left = Math.max(0, goal - tot);
      const over = tot > goal && goal > 0;
      const pct = goal > 0 ? Math.min(100, (tot/goal)*100) : 0;
      return `<div class="nt-block">
        <div class="nt-row">
          <span>${name}</span>
          <b>${tot}${u}</b>
          <b class="nt-goal">${goal}${u}</b>
          <b class="${over ? "nt-over" : "nt-left"}">${over ? (tot-goal)+u+" over" : left+u}</b>
        </div>
        <div class="nt-bar"><i style="width:${pct}%;background:${over ? "var(--iron-red)" : "var(--iron-volt)"}"></i></div>
      </div>`;
    }).join("")}
  `;
}

// ---- Body composition (Fitbod Results style) ----
function renderBodyComp(){
  const grid = document.getElementById("bcGrid");
  if(!grid) return;
  const wts = state.weights || [];
  const lastW = wts.length ? wts[wts.length-1] : null;
  const bfEntry = (state.measurements || []).slice().reverse().find(m => m.type === "bodyfat");
  const bf = bfEntry ? parseFloat(bfEntry.val) : null;
  const wLb = lastW ? (state.profile.units === "metric" ? lastW.val * 2.2046 : lastW.val) : null;
  const heightIn = state.profile.heightIn || null;
  const fatMass = (wLb != null && bf != null) ? wLb * bf/100 : null;
  const leanMass = (wLb != null && bf != null) ? wLb - fatMass : null;
  const bmi = (wLb != null && heightIn) ? (wLb * 703) / (heightIn * heightIn) : null;
  // Katch-McArdle when BF known, else Mifflin-St Jeor
  let bmr = null;
  if(wLb != null){
    const kg = wLb * 0.4536;
    if(leanMass != null){
      bmr = 370 + 21.6 * (leanMass * 0.4536);
    } else if(heightIn && state.profile.ageYears){
      const cm = heightIn * 2.54;
      const male = state.profile.sex === "male" || state.profile.sex === "m";
      bmr = 10*kg + 6.25*cm - 5*(state.profile.ageYears) + (male ? 5 : -161);
    }
  }
  const u = unit();
  const cells = [
    ["Weight", lastW ? `${lastW.val} ${u}` : "—", lastW ? fmtDate(lastW.date) : "log a weigh-in"],
    ["Body fat", bf != null ? `${bf}%` : "—", bfEntry ? fmtDate(bfEntry.date) : "add in measurements"],
    ["Lean mass", leanMass != null ? `${leanMass.toFixed(1)} lb` : "—", leanMass != null ? "" : "needs weight + BF%"],
    ["Fat mass", fatMass != null ? `${fatMass.toFixed(1)} lb` : "—", ""],
    ["BMI", bmi != null ? bmi.toFixed(1) : "—", bmi != null ? "" : "needs height"],
    ["Metabolic rate", bmr != null ? `${Math.round(bmr)} kcal` : "—", bmr != null ? "at rest (BMR)" : ""],
  ];
  grid.innerHTML = cells.map(([l, v, sub]) => `
    <div class="bc-cell">
      <span>${l}</span><b>${escape(String(v))}</b>${sub ? `<small>${escape(sub)}</small>` : ""}
    </div>`).join("");
}


// =================================================================
// COMPARE CARD — this week vs a chosen week
// =================================================================
function _weekMetrics(monDate){
  const out = { workouts:0, liftDays:0, lifts:0, sets:0, volume:0,
                calDays:0, calSum:0, waterSum:0, cardioMin:0, days:0, best:{} };
  for(let i = 0; i < 7; i++){
    const d = new Date(monDate.getTime() + i*86400000);
    const k = todayKey(d);
    if(k > todayKey()) break; // don't count future days
    out.days++;
    const day = state.days[k] || {};
    const sessions = day.sessions || [];
    if(sessions.length) out.workouts++;
    const lifted = sessions.filter(x => x.type !== "cardio" && (x.weight || x.reps));
    if(lifted.length) out.liftDays++;
    out.lifts += lifted.length;
    out.sets  += lifted.reduce((n,x) => n + (x.sets || 1), 0);
    out.cardioMin += sessions.filter(x => x.type === "cardio")
                             .reduce((n,x) => n + (x.durationMin || 0), 0);
    // heaviest set per exercise, so week-to-week strength is visible
    lifted.forEach(x => {
      const w = +x.weight || 0;
      if(!w) return;
      const nm = x.name || "";
      if(!out.best[nm] || w > out.best[nm]) out.best[nm] = w;
    });
    out.volume += sessions.reduce((n,x) => n + (x.weight||0)*(x.reps||0)*(x.sets||1), 0);
    const cal = totalsFor(k).cal;
    if(cal > 0){ out.calDays++; out.calSum += cal; }
    out.waterSum += day.water || 0;
  }
  return out;
}


// =================================================================
// v11 NUTRITION — MFP-style diary + sub-pages + item actions
// =================================================================
const MEAL_ORDER = ["breakfast","lunch","dinner","snacks"];
const MEAL_LABEL = { breakfast:"Breakfast", lunch:"Lunch", dinner:"Dinner", snacks:"Snacks" };
let _dySelectMode = false;
let _dySelected = new Set(); // "meal|id"

function getFavFoods(){
  if(!state.favFoods) state.favFoods = [];
  return state.favFoods;
}

function _mealTotals(meal){
  const day = dayObj(currentDate);
  return (day.meals[meal]||[]).reduce((a,it) => ({
    cal:a.cal+(it.cal||0), p:a.p+(it.p||0), c:a.c+(it.c||0), f:a.f+(it.f||0)
  }), {cal:0,p:0,c:0,f:0});
}

// ---- Top stat row (one line under the brain row) ----
function renderNutTopStats(){
  const el = document.getElementById("nutTopStats");
  if(!el) return;
  const t = totalsFor(currentDate);
  const g = goalsForDay(currentDate);
  const water = (state.days[currentDate]||{}).water || 0;
  el.innerHTML =
    (g.mode ? `<span class="cyc-tag cyc-${g.mode}">${g.mode === "training" ? "TRAINING" : "REST"} DAY CARBS</span>` : "")
    + statBandHtml([
      { label:"Cal",     val:t.cal,  goal:g.cal||0,     color:("" + TC.acc2 + "") },
      { label:"Protein", val:t.p,    goal:g.protein||0, color:("" + TC.acc3 + ""), unit:"g" },
      { label:"Carbs",   val:t.c,    goal:g.carbs||0,   color:("" + TC.acc + ""), unit:"g" },
      { label:"Fat",     val:t.f,    goal:g.fat||0,     color:("" + TC.acc + ""), unit:"g" },
      { label:"Water",   val:water,  goal:g.water||64,  color:("" + TC.acc3 + ""), unit:unitVol() },
    ]);
}
function renderFitTopStats(){
  const el = document.getElementById("fitTopStats");
  if(!el) return;
  const a = getActivityForDay(currentDate);
  const g = getActivityGoals();
  const lifted = _liftedLbFor(currentDate);
  el.innerHTML = statBandHtml([
    { label:"Move",     val:a.move,     goal:g.move,     color:("" + TC.acc + "") },
    { label:"Exercise", val:a.exercise, goal:g.exercise, color:("" + TC.acc + ""), goalUnit:"m" },
    { label:"Stand",    val:a.stand,    goal:g.stand,    color:("" + TC.acc3 + ""), goalUnit:"h" },
    { label:"Lifted",   val:lifted,     color:("" + TC.acc2 + ""), unit:" "+unit(), sub:"today" },
  ]);
}
function renderBodyTopStats(){
  const el = document.getElementById("bodyTopStats");
  if(!el) return;
  const wts = state.weights || [];
  const last = wts.length ? wts[wts.length-1] : null;
  const goal = (state.goals||{}).weight;
  const bf = _latestBodyFat();
  if(!last){
    el.innerHTML = `<span class="sb-empty">No weigh-ins yet — tap <b>+ WEIGH IN</b> to start the chart.</span>`;
    return;
  }
  const items = [
    { label:"Now",  val:last.val, color:("" + TC.acc3 + ""), unit:" "+unit(), sub:"latest" },
    { label:"Goal", val:goal != null ? goal : "—", color:("" + TC.acc + ""), unit:goal != null ? " "+unit() : "", sub:goal != null ? "target" : "not set" },
    { label:"To go",val:goal != null ? Math.abs(last.val-goal).toFixed(1) : "—", color:("" + TC.acc2 + ""), unit:goal != null ? " "+unit() : "", sub:goal != null ? "remaining" : "set a goal" },
  ];
  if(bf != null) items.push({ label:"Body fat", val:bf, color:("" + TC.acc + ""), unit:"%", sub:"latest scan" });
  el.innerHTML = statBandHtml(items);
}

// ---- DIARY (one box, per-meal macros, item actions) ----
function renderDiary(){
  const list = document.getElementById("diaryList");
  if(!list) return;
  const day = dayObj(currentDate);
  list.innerHTML = MEAL_ORDER.map(meal => {
    const items = day.meals[meal] || [];
    const mt = _mealTotals(meal);
    const rows = items.map(it => {
      const key = meal + "|" + it.id;
      return `<div class="dy-item ${_dySelected.has(key) ? "sel" : ""}" data-meal="${meal}" data-id="${it.id}">
        ${_dySelectMode ? `<span class="dy-check">${_dySelected.has(key) ? "☑" : "☐"}</span>` : ""}
        <div class="dy-item-info">
          <b>${escape(it.name)}</b>
          <small>${escape(it.serving||"")}${it.serving ? " · " : ""}P${Math.round(it.p||0)} C${Math.round(it.c||0)} F${Math.round(it.f||0)}</small>
        </div>
        <span class="dy-item-cal">${Math.round(it.cal||0)}</span>
      </div>`;
    }).join("");
    return `<div class="dy-meal" data-meal="${meal}">
      <div class="dy-meal-head">
        <b>${MEAL_LABEL[meal]}</b>
        <small>${Math.round(mt.cal)} cal · P${Math.round(mt.p)} C${Math.round(mt.c)} F${Math.round(mt.f)}</small>
        <span class="dy-meal-btns">
          <button class="dy-add" data-dy-add="${meal}" title="Add food">+ Add</button>
          <button class="dy-macros" data-dy-macros="${meal}" title="Log macros only, no food item">±M</button>
        </span>
      </div>
      ${rows || `<div class="dy-empty">Nothing logged</div>`}
    </div>`;
  }).join("");

  list.querySelectorAll("[data-dy-add]").forEach(b =>
    b.addEventListener("click", () => openFoodModal(b.dataset.dyAdd)));
  list.querySelectorAll("[data-dy-macros]").forEach(b =>
    b.addEventListener("click", () => openMacrosOnlyModal(b.dataset.dyMacros)));
  list.querySelectorAll(".dy-item").forEach(row => {
    row.addEventListener("click", () => {
      const meal = row.dataset.meal, id = row.dataset.id;
      if(_dySelectMode){
        const key = meal + "|" + id;
        _dySelected.has(key) ? _dySelected.delete(key) : _dySelected.add(key);
        const cnt = document.getElementById("dySelCount");
        if(cnt) cnt.textContent = _dySelected.size + " selected";
        renderDiary();
      } else {
        openDiaryItemSheet(meal, id);
      }
    });
  });
  const bar = document.getElementById("dySelectBar");
  if(bar) bar.classList.toggle("hidden", !_dySelectMode);
  const selBtn = document.getElementById("dySelectBtn");
  if(selBtn) selBtn.textContent = _dySelectMode ? "DONE" : "SELECT";
}

// ---- Item action sheet: move / duplicate / favorite / delete ----
function openDiaryItemSheet(meal, id){
  const day = dayObj(currentDate);
  const it = (day.meals[meal]||[]).find(x => x.id === id);
  if(!it) return;
  const others = MEAL_ORDER.filter(m => m !== meal);
  openModal(escape(it.name), `
    <p class="wb-hint" style="margin:0 0 10px">${Math.round(it.cal||0)} cal · P${Math.round(it.p||0)} C${Math.round(it.c||0)} F${Math.round(it.f||0)}${it.serving ? " · " + escape(it.serving) : ""}</p>
    <div class="dy-sheet">
      <div class="dy-sheet-h">Move to</div>
      <div class="dy-sheet-row">${others.map(m => `<button class="btn btn-ghost btn-sm" data-mv="${m}">${MEAL_LABEL[m]}</button>`).join("")}</div>
      <div class="dy-sheet-h">Duplicate to</div>
      <div class="dy-sheet-row">
        <select id="dupMeal">${MEAL_ORDER.map(m => `<option value="${m}" ${m===meal?"selected":""}>${MEAL_LABEL[m]}</option>`).join("")}</select>
        <input type="date" id="dupDate" value="${currentDate}">
        <button class="btn btn-cyan btn-sm" id="dupGo">Copy</button>
      </div>
      <div class="dy-sheet-row" style="margin-top:10px">
        <button class="btn btn-ghost btn-sm" id="itFav">☆ Favorite</button>
        <button class="btn btn-ghost btn-sm" id="itEdit">✎ Edit</button>
        <button class="btn btn-pink btn-sm" id="itDel">Delete</button>
      </div>
    </div>
    <div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    root.querySelectorAll("[data-mv]").forEach(b => b.addEventListener("click", () => {
      day.meals[meal] = day.meals[meal].filter(x => x.id !== id);
      day.meals[b.dataset.mv].push(it);
      save(); closeModal(); renderAll();
      toast(`Moved to ${MEAL_LABEL[b.dataset.mv]}`, "cyan");
    }));
    document.getElementById("dupGo").addEventListener("click", () => {
      const dMeal = document.getElementById("dupMeal").value;
      const dDate = document.getElementById("dupDate").value;
      if(!dDate) return;
      const target = dayObj(dDate);
      target.meals[dMeal].push({ ...it, id: uid() });
      save(); closeModal(); renderAll();
      toast(`Copied to ${MEAL_LABEL[dMeal]} · ${fmtDate(dDate)}`, "cyan");
    });
    document.getElementById("itFav").addEventListener("click", () => {
      const favs = getFavFoods();
      if(!favs.find(f => f.name === it.name)){
        favs.unshift({ name:it.name, serving:it.serving, cal:it.cal, p:it.p, c:it.c, f:it.f });
        state.favFoods = favs.slice(0, 30);
        save(); toast("Saved to favorites ★", "cyan");
      } else toast("Already in favorites", "cyan");
    });
    document.getElementById("itEdit").addEventListener("click", () => {
      closeModal();
      openMacrosOnlyModal(meal, it);
    });
    document.getElementById("itDel").addEventListener("click", () => {
      day.meals[meal] = day.meals[meal].filter(x => x.id !== id);
      save(); closeModal(); renderAll();
      toast("Deleted", "pink");
    });
  });
}

// ---- Macros-only quick entry (also doubles as item editor) ----
function openMacrosOnlyModal(meal, existing){
  const it = existing || { name:"", cal:"", p:"", c:"", f:"", serving:"" };
  openModal(existing ? "Edit item" : "Log macros only", `
    <label><span>Name (optional)</span><input id="moName" type="text" maxlength="40" value="${escape(it.name||"")}" placeholder="e.g. Quick macros"></label>
    <div class="form-grid">
      <label><span>Calories</span><input id="moCal" type="number" min="0" max="4000" value="${it.cal !== "" ? Math.round(it.cal) : ""}"></label>
      <label><span>Protein g</span><input id="moP" type="number" min="0" max="300" step="0.1" value="${it.p !== "" ? it.p : ""}"></label>
      <label><span>Carbs g</span><input id="moC" type="number" min="0" max="500" step="0.1" value="${it.c !== "" ? it.c : ""}"></label>
      <label><span>Fat g</span><input id="moF" type="number" min="0" max="200" step="0.1" value="${it.f !== "" ? it.f : ""}"></label>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="moSave">${existing ? "SAVE" : "+ LOG"}</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    document.getElementById("moSave").addEventListener("click", () => {
      const cal = parseFloat(document.getElementById("moCal").value) || 0;
      const p = parseFloat(document.getElementById("moP").value) || 0;
      const c = parseFloat(document.getElementById("moC").value) || 0;
      const f = parseFloat(document.getElementById("moF").value) || 0;
      const name = document.getElementById("moName").value.trim() || "Quick macros";
      if(!cal && !p && !c && !f){ toast("Enter at least one number", "pink"); return; }
      const day = dayObj(currentDate);
      if(existing){
        existing.name = name; existing.cal = cal; existing.p = p; existing.c = c; existing.f = f;
      } else {
        day.meals[meal].push({ id: uid(), name, serving:"", cal, p, c, f });
      }
      save(); closeModal(); renderAll();
      toast(existing ? "Updated" : `Logged to ${MEAL_LABEL[meal]}`, "cyan");
    });
  });
}


// ---- Multi-select → save as meal ----
function saveSelectionAsMeal(){
  if(!_dySelected.size){ toast("Tap items to select first", "pink"); return; }
  const day = dayObj(currentDate);
  const items = [];
  _dySelected.forEach(key => {
    const [meal, id] = key.split("|");
    const it = (day.meals[meal]||[]).find(x => x.id === id);
    if(it) items.push({ name:it.name, serving:it.serving, cal:it.cal, p:it.p, c:it.c, f:it.f });
  });
  if(!items.length) return;
  openNameModal({
    title: "Save as a meal",
    intro: `${items.length} item${items.length===1?"":"s"} selected.`,
    label: "Call it",
    value: "My meal",
    cta: "SAVE MEAL",
  }, (name) => {
    const t = saveMealTemplate(items, name);
    if(!t) return;
    _dySelectMode = false; _dySelected.clear();
    renderDiary(); renderAll();
    toast(`Saved: ${t.name} (${items.length} item${items.length===1?"":"s"})`, "cyan");
  });
}

// ---- CALORIES sub-page (MFP: donut by meal + totals rows) ----
const MEAL_COLORS = { breakfast:("" + TC.acc2 + ""), lunch:("" + TC.accDeep + ""), dinner:("" + TC.acc3 + ""), snacks:("" + TC.accDeep + "") };
let _calDonutRef = null, _macroDonutRef = null;
function renderCalSub(){
  const cv = document.getElementById("calDonut");
  if(!cv || typeof Chart === "undefined") return;
  const totals = MEAL_ORDER.map(m => _mealTotals(m).cal);
  const totalCal = totals.reduce((a,b) => a+b, 0);
  if(_calDonutRef){ _calDonutRef.destroy(); _calDonutRef = null; }
  _calDonutRef = new Chart(cv.getContext("2d"), {
    type: "doughnut",
    data: {
      labels: MEAL_ORDER.map(m => MEAL_LABEL[m]),
      datasets: [{
        data: totalCal ? totals : [1],
        backgroundColor: totalCal ? MEAL_ORDER.map(m => MEAL_COLORS[m]) : [("" + TC.cell + "")],
        borderColor: ("" + TC.bg + ""), borderWidth: 2,
      }],
    },
    options: { responsive:true, maintainAspectRatio:false, cutout:"62%",
      plugins:{ legend:{ display:false }, tooltip:{ enabled: totalCal > 0 } } },
  });
  const legend = document.getElementById("calLegend");
  if(legend) legend.innerHTML = MEAL_ORDER.map((m,i) => {
    const pct = totalCal ? Math.round((totals[i]/totalCal)*100) : 0;
    return `<div class="dl-row"><span class="dl-swatch" style="background:${MEAL_COLORS[m]}"></span>
      <b>${MEAL_LABEL[m]}</b><small>${pct}% (${Math.round(totals[i])} cal)</small></div>`;
  }).join("");
  const t = totalsFor(currentDate);
  const a = getActivityForDay(currentDate);
  const g = goalsForDay(currentDate);
  const rowsEl = document.getElementById("calTotals");
  if(rowsEl) rowsEl.innerHTML = `
    <div class="mfp-row"><span>Total Calories</span><b>${Math.round(t.cal)}</b></div>
    <div class="mfp-row"><span>Exercise Burn</span><b>${a.move ? "-" + Math.round(a.move) : "0"}</b></div>
    <div class="mfp-row"><span>Net Calories</span><b>${Math.round(t.cal - (a.move||0))}</b></div>
    <div class="mfp-row"><span>Goal</span><b class="mfp-goal">${g.cal || 0}</b></div>`;
}

// ---- MACROS sub-page (MFP: split donut + total% vs goal%) ----
function renderMacroSub(){
  const cv = document.getElementById("macroDonut");
  if(!cv || typeof Chart === "undefined") return;
  const t = totalsFor(currentDate);
  const g = goalsForDay(currentDate);
  const calFrom = { c: t.c*4, f: t.f*9, p: t.p*4 };
  const totalMacroCal = calFrom.c + calFrom.f + calFrom.p;
  const goalCal = { c:(g.carbs||0)*4, f:(g.fat||0)*9, p:(g.protein||0)*4 };
  const goalTotal = goalCal.c + goalCal.f + goalCal.p || 1;
  const COLORS = { c:("" + TC.acc + ""), f:("" + TC.acc2 + ""), p:("" + TC.acc2 + "") };
  if(_macroDonutRef){ _macroDonutRef.destroy(); _macroDonutRef = null; }
  _macroDonutRef = new Chart(cv.getContext("2d"), {
    type:"doughnut",
    data:{
      labels:["Carbohydrates","Fat","Protein"],
      datasets:[{
        data: totalMacroCal ? [calFrom.c, calFrom.f, calFrom.p] : [1],
        backgroundColor: totalMacroCal ? [COLORS.c, COLORS.f, COLORS.p] : [("" + TC.cell + "")],
        borderColor:("" + TC.bg + ""), borderWidth:2,
      }],
    },
    options:{ responsive:true, maintainAspectRatio:false, cutout:"62%",
      plugins:{ legend:{ display:false }, tooltip:{ enabled: totalMacroCal > 0 } } },
  });
  const pct = (v) => totalMacroCal ? Math.round((v/totalMacroCal)*100) : 0;
  const gpct = (v) => Math.round((v/goalTotal)*100);
  const rows = document.getElementById("macroRows");
  if(rows) rows.innerHTML = `
    <div class="mfp-row mfp-head"><span></span><b>Total</b><b class="mfp-goal">Goal</b></div>
    <div class="mfp-row"><span><i class="dl-swatch" style="background:${COLORS.c}"></i>Carbohydrates (${Math.round(t.c)}g)</span><b>${pct(calFrom.c)}%</b><b class="mfp-goal">${gpct(goalCal.c)}%</b></div>
    <div class="mfp-row"><span><i class="dl-swatch" style="background:${COLORS.f}"></i>Fat (${Math.round(t.f)}g)</span><b>${pct(calFrom.f)}%</b><b class="mfp-goal">${gpct(goalCal.f)}%</b></div>
    <div class="mfp-row"><span><i class="dl-swatch" style="background:${COLORS.p}"></i>Protein (${Math.round(t.p)}g)</span><b>${pct(calFrom.p)}%</b><b class="mfp-goal">${gpct(goalCal.p)}%</b></div>`;
}

onReady(() => {
  // FULL PLANNER removed — it pointed at a view deleted in v18, and planning
  // is now a tab inside + LOG A WORKOUT
  on("#dySelectBtn", "click", () => {
    _dySelectMode = !_dySelectMode;
    if(!_dySelectMode) _dySelected.clear();
    renderDiary();
  });
  on("#dySaveMeal", "click", saveSelectionAsMeal);
  on("#dySelCancel", "click", () => { _dySelectMode = false; _dySelected.clear(); renderDiary(); });
});


// =================================================================
// v12 FITNESS — week plan mini-list + day view + hearts
// =================================================================
function getFavLifts(){
  if(!state.favLifts) state.favLifts = [];
  return state.favLifts;
}


// =================================================================
// v38 TOTALS — the Ladder stats block she photographed: totals with
// a filled bar and a completion grid. Ladder compares you to a team
// percentile; we have no team, so the honest comparison is against
// HER OWN best week. No invented cohort.
// =================================================================
function renderFitTotals(){
  const card = document.getElementById("fitTotalsCard");
  if(!card) return;
  const sun = weekStart(new Date(currentDate + "T12:00:00"));

  const statsFor = (start) => {
    const t = { workouts:0, minutes:0, reps:0, volume:0 };
    const dayHit = [];
    for(let i = 0; i < 7; i++){
      const k = todayKey(new Date(start.getTime() + i*86400000));
      const day = state.days[k] || {};
      const ss = day.sessions || [];
      dayHit.push(ss.length > 0);
      if(ss.length) t.workouts++;
      if(day.workoutSession && day.workoutSession.durationMin) t.minutes += day.workoutSession.durationMin;
      ss.forEach(x => {
        if(x.type === "cardio"){ t.minutes += x.durationMin || 0; return; }
        const r = (x.reps || 0) * (x.sets || 1);
        t.reps += r;
        t.volume += r * (x.weight || 0);
        t.minutes += (x.durationMin || 0);
      });
    }
    return { t, dayHit };
  };

  const cur = statsFor(sun);
  // best week she has ever had, for each measure independently
  let best = { workouts:0, minutes:0, reps:0, volume:0 };
  const keys = Object.keys(state.days).sort();
  if(keys.length){
    const seen = new Set();
    keys.forEach(k => {
      const ws = weekStart(new Date(k + "T12:00:00"));
      const wk = weekKey(ws);
      if(seen.has(wk)) return;
      seen.add(wk);
      const s2 = statsFor(ws).t;
      Object.keys(best).forEach(m => { if(s2[m] > best[m]) best[m] = s2[m]; });
    });
  }

  const fmt = (n) => n >= 1000 ? (n/1000).toFixed(n >= 10000 ? 0 : 2).replace(/\.?0+$/,"") + "k" : String(Math.round(n));
  const ROWS = [
    { m:"workouts", lbl:"Workouts" },
    { m:"minutes",  lbl:"Minutes" },
    { m:"reps",     lbl:"Total reps" },
    { m:"volume",   lbl:`Total volume (${unit()})` },
  ];
  const rows = ROWS.map(r => {
    const v = cur.t[r.m], b = best[r.m] || 0;
    const pct = b > 0 ? Math.min(100, Math.round(v / b * 100)) : (v > 0 ? 100 : 0);
    const isBest = b > 0 && v >= b;
    return `<div class="pstat">
      <div class="pstat-l">
        <div class="pstat-lbl">${escape(r.lbl)}</div>
        <div class="pstat-val">${fmt(v)}</div>
      </div>
      <div class="pstat-r">
        <div class="pstat-pct">${isBest && v > 0 ? "Best week" : (b > 0 ? pct + "% of best" : "\u2014")}</div>
        <div class="pstat-track"><div class="pstat-fill ${v > 0 ? "" : "dim"}" style="width:${pct}%"></div></div>
      </div>
    </div>`;
  }).join("");

  // four-week completion grid
  const today = todayKey(new Date());
  let grid = `<div class="wgrid-hd"><span></span>${
    ["S","M","T","W","T","F","S"].map(d => `<span>${d}</span>`).join("")}</div>`;
  for(let w = 3; w >= 0; w--){
    const ws = new Date(sun.getTime() - w*7*86400000);
    const hits = statsFor(ws).dayHit;
    grid += `<div class="wgrid-row"><span class="wgrid-lbl">${w === 0 ? "Now" : "W-" + w}</span>${
      hits.map((h, i) => {
        const k = todayKey(new Date(ws.getTime() + i*86400000));
        return `<div class="wgrid-cell ${h ? "on" : ""} ${k === today ? "today" : ""}"></div>`;
      }).join("")}</div>`;
  }

  card.innerHTML = `
    <div class="card-head"><span class="card-eyebrow">Your numbers</span></div>
    <div class="pstat-hd"><span>Totals</span><span>vs your best week</span></div>
    <div class="pstats">${rows}</div>
    <div class="wgrid">${grid}</div>`;
}

// Compact Sun–Sat plan list (mirrors the nutrition diary's density);
// tapping a row selects that day (shared currentDate) and shows it below.
function renderFitWeekList(){
  const el = document.getElementById("fitWeekList");
  if(!el) return;
  const sun = weekStart(new Date(currentDate + "T12:00:00"));
  const wk = weekKey(sun);
  const wkPlan = (state.plan && state.plan[wk]) || {};
  const names = ["sun","mon","tue","wed","thu","fri","sat"];
  let html = "";
  for(let i = 0; i < 7; i++){
    const d = new Date(sun.getTime() + i*86400000);
    const k = todayKey(d);
    const p = wkPlan[names[i]] || {};
    const done = ((state.days[k] || {}).sessions || []).length > 0;
    const isSel = k === currentDate;
    const label = p.type || "—";
    const extras = (p.extra || []).length ? ` +${p.extra.length}` : "";
    html += `<button class="fw-row ${isSel?"sel":""} ${done?"done":""}" data-date="${k}" data-day="${names[i]}">
      <span class="fw-d">${d.toLocaleDateString(undefined,{weekday:"short"}).toUpperCase()}</span>
      <b>${escape(label)}${extras}</b>
      ${p.time ? `<em>${escape(fmtTime12(p.time))}</em>` : ""}
      <span class="fw-mark">${done ? "✓" : ""}</span>
    </button>`;
  }
  el.innerHTML = html;
  el.querySelectorAll(".fw-row").forEach(r => {
    // Same list, same destination as the main screen.
    r.addEventListener("click", () => { currentDate = r.dataset.date; renderAll(); openDaySheet(r.dataset.date); });
  });
}

// Day view: planned workout(s) for the selected day — movements, gym,
// time — with START / EDIT / heart-to-save.
function renderFitDayCard(){
  const card = document.getElementById("fitDayCard");
  if(!card) return;
  const dt = new Date(currentDate + "T12:00:00");
  const dayName = ["sun","mon","tue","wed","thu","fri","sat"][dt.getDay()];
  const wk = weekKey(weekStart(dt));
  const p = (state.plan && state.plan[wk] && state.plan[wk][dayName]) || null;
  const sessions = ((state.days[currentDate] || {}).sessions || []);
  const head = `
    <div class="card-head">
      <span class="card-eyebrow">${fmtDate(currentDate)}${p && p.gym ? " · " + escape(p.gym) : ""}</span>
      <button class="link-btn-sm" id="fdEdit">${p ? "EDIT DAY" : "+ PLAN DAY"}</button>
    </div>`;
  if(!p || !p.type){
    // START WORKOUT used to live only in the planned branch, so on a day with
    // nothing planned there was no way to start a session at all — you had to
    // go and plan it first. That is the opposite of build-as-you-go.
    card.innerHTML = head + `<p class="wl-empty">Nothing planned. Start the clock and add lifts as you go, or log it after.</p>
      <div class="fd-actions">
        <button class="btn btn-lime" id="fdStart">▶ Start workout</button>
      </div>
      ${sessions.length ? `<p class="fd-logged">✓ ${sessions.length} entr${sessions.length===1?"y":"ies"} logged today</p>` : ""}`;
    on2(card, "#fdStart", () => hvOpen(currentDate, "select"));

  } else {
    const workouts = [{ name:p.type, time:p.time, why:p.why, exercises:p.exercises || [] }].concat(p.extra || []);
    card.innerHTML = head + workouts.map((w, wi) => `
      <div class="fd-workout">
        <div class="fd-w-head">
          <b>${escape(w.name)}</b>
          ${w.time ? `<em>${escape(fmtTime12(w.time))}</em>` : ""}
          <button class="fd-heart" data-fdw="${wi}" title="Save to My Workouts">♥</button>
        </div>
        ${w.why ? `<p class="fd-why">Why: ${escape(w.why)}</p>` : ""}
        ${w.durationMin ? `<p class="fd-dur">${w.durationMin} min</p>` : ""}
        ${(w.exercises || []).length
          ? `<ul class="fd-moves">${w.exercises.map(e => `<li>${escape(e.name)}${e.scheme ? ` <i>${escape(e.scheme)}</i>` : ""}</li>`).join("")}</ul>`
          : `<p class="fd-nomoves">No movements planned. START WORKOUT runs the clock and you add lifts as you go.</p>`}
      </div>`).join("") + `
      <div class="fd-actions">
        <button class="btn btn-lime" id="fdStart">▶ Start workout</button>
        ${(workouts.some(w => (w.exercises||[]).length) && !sessions.length)
          ? `<button class="btn btn-ghost" id="fdDone">Already did it</button>` : ""}
      </div>
      ${sessions.length ? `<p class="fd-logged">✓ ${sessions.length} entr${sessions.length===1?"y":"ies"} logged</p>` : ""}`;
    on2(card, "#fdStart", () => hvOpen(currentDate, "select"));

    on2(card, "#fdDone", () => {
      const n = logPlannedDay(currentDate);
      renderAll();
      toast(n ? `Logged ${n} entr${n===1?"y":"ies"} — add weights any time` : "Nothing to log", n ? "cyan" : "pink");
    });
    card.querySelectorAll(".fd-heart").forEach(b => b.addEventListener("click", () => {
      const w = workouts[parseInt(b.dataset.fdw, 10)];
      if(!w || !(w.exercises || []).length){ toast("Add movements first, then save", "pink"); return; }
      const lib = getWorkoutLib();
      if(lib.find(x => x.name === w.name)){ toast("Already in My Workouts", "cyan"); return; }
      lib.unshift({ id: uid(), name: w.name, style: "Lift Day", exercises: w.exercises.map(e => ({ name:e.name, scheme:e.scheme||"" })) });
      save(); toast(`♥ Saved: ${w.name}`, "cyan");
    }));
  }
  on2(card, "#fdEdit", () => openPlanDayModal(wk, dayName));
}
// bind inside a rerendered card without double-adding
function on2(root, sel, fn){
  const el = root.querySelector(sel);
  if(el) el.addEventListener("click", fn);
}


// =================================================================
// v17 — unified TODAY'S SESSION (lift + cardio in one, editable),
//        LIFT HUB (workouts, not single lifts), interval builder
// =================================================================

// ---- One session card for the selected day: lifts AND cardio ----
function renderSessionCard(){
  const card = document.getElementById("sessionCard");
  if(!card) return;
  const day = state.days[currentDate] || {};
  const sessions = day.sessions || [];
  const lifts = sessions.filter(s => s.type !== "cardio");
  const cardio = sessions.filter(s => s.type === "cardio");
  const vol = lifts.reduce((n,s) => n + (s.weight||0)*(s.reps||0)*(s.sets||1), 0);
  const kcal = cardio.reduce((n,s) => n + (s.calories||0), 0);
  const mins = sessions.reduce((n,s) => n + (s.durationMin||0), 0);

  const row = (s) => {
    const bits = [];
    if(s.type === "cardio"){
      if(s.durationMin) bits.push(`${s.durationMin} min`);
      if(s.level) bits.push(`L${s.level}`);
      if(s.mph) bits.push(`${s.mph} mph`);
      if(s.calories) bits.push(`${Math.round(s.calories)} kcal`);
    } else if(s.needsNumbers && !s.weight && !s.reps){
      // logged from a planned day — she said she did it, the numbers come later
      bits.push("tap to add weight + reps");
      if(s.durationMin) bits.push(`${s.durationMin} min`);
    } else {
      bits.push(`${s.weight||0} ${unit()} × ${s.reps||0}${(s.sets||1) > 1 ? ` × ${s.sets}` : ""}`);
      if(s.durationMin) bits.push(`${s.durationMin} min`);
    }
    return `<button class="se-row ${s.type === "cardio" ? "se-cardio" : "se-lift"} ${s.needsNumbers && !s.weight && !s.reps ? "se-todo" : ""}" data-sid="${s.id}">
      <span class="se-kind">${s.type === "cardio" ? "CARDIO" : "LIFT"}</span>
      <span class="se-info">
        <b>${escape(s.name || "Untitled")}</b>
        <small>${escape(bits.join(" · "))}${s.notes ? " · " + escape(s.notes) : ""}</small>
      </span>
      ${s.time ? `<em class="se-time">${escape(fmtTime12(s.time))}</em>` : ""}
      <span class="se-edit">EDIT</span>
    </button>`;
  };

  card.innerHTML = `
    <div class="card-head">
      <span class="card-eyebrow">Today's session · ${fmtDate(currentDate)}</span>
      <span class="card-meta">${sessions.length} ${sessions.length===1?"entry":"entries"}</span>
    </div>
    ${sessions.length ? `<div class="se-totals">
      ${vol ? `<span><i>Volume</i><b>${Math.round(vol).toLocaleString()}</b> ${unit()}</span>` : ""}
      ${kcal ? `<span><i>Burn</i><b>${Math.round(kcal)}</b> kcal</span>` : ""}
      ${mins ? `<span><i>Time</i><b>${mins}</b> min</span>` : ""}
    </div>` : ""}
    <div class="se-list">${sessions.map(row).join("") || `<p class="wl-empty">Nothing here yet — write out what you did, or add one at a time.</p>`}</div>
    <div class="se-actions">
      <button class="btn btn-cyan" id="seWrite">+ Add to this day</button>
    </div>`;

  card.querySelectorAll(".se-row").forEach(r =>
    r.addEventListener("click", () => openSessionEditor(r.dataset.sid)));
  const on2 = (sel, fn) => { const el = card.querySelector(sel); if(el) el.addEventListener("click", fn); };
  on2("#seWrite", () => openDaySheet(currentDate));

}

// ---- Edit ANY logged entry: date, time, type, and type-specific fields ----
function openSessionEditor(sid){
  let srcDate = currentDate, item = null;
  const d0 = state.days[currentDate];
  if(d0) item = (d0.sessions || []).find(x => x.id === sid);
  if(!item){
    for(const k of Object.keys(state.days)){
      const f = (state.days[k].sessions || []).find(x => x.id === sid);
      if(f){ item = f; srcDate = k; break; }
    }
  }
  if(!item) return;
  const isCardio = item.type === "cardio";
  const cardioOpts = CARDIO_TYPES.map(t =>
    `<option value="${t.id}" ${item.cardioId === t.id ? "selected" : ""}>${t.name}</option>`).join("");

  openModal("Edit entry", `
    <div class="form-grid">
      <label><span>Date</span><input id="seDate" type="date" value="${srcDate}"></label>
      <label><span>Time of day</span><input id="seTime" type="time" value="${escape(item.time || "")}"></label>
    </div>
    <label><span>Kind</span>
      <select id="seKind">
        <option value="lift" ${!isCardio ? "selected" : ""}>Lift / strength</option>
        <option value="cardio" ${isCardio ? "selected" : ""}>Cardio</option>
      </select>
    </label>
    <div id="seCardioFields" style="${isCardio ? "" : "display:none"}">
      <label><span>Cardio type</span><select id="seCardioType">${cardioOpts}</select></label>
      <div class="form-grid">
        <label><span>Minutes</span><input id="seMin" type="number" min="0" max="600" value="${item.durationMin || ""}"></label>
        <label><span>Calories</span><input id="seKcal" type="number" min="0" max="3000" value="${Math.round(item.calories || 0)}"></label>
        <label><span>Speed (mph)</span><input id="seMph" type="number" step="0.1" min="0" max="20" value="${escape(String(item.mph || ""))}"></label>
        <label><span>Incline / level</span><input id="seLevel" type="number" step="1" min="0" max="30" value="${escape(String(item.level || ""))}"></label>
      </div>
    </div>
    <div id="seLiftFields" style="${isCardio ? "display:none" : ""}">
      <label><span>Movement</span><input id="seName" type="text" value="${escape(item.name || "")}"></label>
      <div class="form-grid">
        <label><span>Weight (${unit()})</span><input id="seWeight" type="number" step="2.5" min="0" value="${item.weight || ""}"></label>
        <label><span>Reps</span><input id="seReps" type="number" min="0" max="500" value="${item.reps || ""}"></label>
        <label><span>Sets</span><input id="seSets" type="number" min="1" max="30" value="${item.sets || 1}"></label>
        <label><span>Minutes</span><input id="seLiftMin" type="number" min="0" max="600" value="${item.durationMin || ""}"></label>
      </div>
    </div>
    <label><span>Notes</span><input id="seNotes" type="text" value="${escape(item.notes || "")}"></label>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-pink" id="seDel">Delete</button>
      <button class="btn btn-cyan" id="seSave">Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const kind = document.getElementById("seKind");
    kind.addEventListener("change", () => {
      document.getElementById("seCardioFields").style.display = kind.value === "cardio" ? "" : "none";
      document.getElementById("seLiftFields").style.display = kind.value === "cardio" ? "none" : "";
    });
    document.getElementById("seDel").addEventListener("click", () => {
      const arr = state.days[srcDate].sessions;
      state.days[srcDate].sessions = arr.filter(x => x.id !== sid);
      save(); closeModal(); renderAll();
      toast("Deleted", "pink");
    });
    document.getElementById("seSave").addEventListener("click", () => {
      const newDate = document.getElementById("seDate").value || srcDate;
      const time = document.getElementById("seTime").value || "";
      const notes = document.getElementById("seNotes").value.trim();
      const asCardio = kind.value === "cardio";
      let updated;
      if(asCardio){
        const t = CARDIO_TYPES.find(x => x.id === document.getElementById("seCardioType").value) || CARDIO_TYPES[0];
        const mph = document.getElementById("seMph").value;
        const level = document.getElementById("seLevel").value;
        let nm = t.name;
        if(t.incline && (mph || level)) nm = `${t.name}${level ? ` · L${level}` : ""}${mph ? ` @ ${mph}mph` : ""}`;
        updated = { ...item, name: nm, lift: nm, type: "cardio", cardioId: t.id,
          durationMin: parseInt(document.getElementById("seMin").value,10) || 0,
          calories: parseInt(document.getElementById("seKcal").value,10) || 0,
          mph: mph || undefined, level: level || undefined,
          weight: 0, reps: 0, sets: 1 };
      } else {
        updated = { ...item,
          name: document.getElementById("seName").value.trim() || item.name,
          type: item.type === "cardio" ? "strength" : item.type,
          weight: parseFloat(document.getElementById("seWeight").value) || 0,
          reps: parseInt(document.getElementById("seReps").value,10) || 0,
          sets: parseInt(document.getElementById("seSets").value,10) || 1,
          durationMin: parseInt(document.getElementById("seLiftMin").value,10) || undefined,
          calories: undefined, cardioId: undefined, mph: undefined, level: undefined };
      }
      updated.time = time || undefined;
      updated.notes = notes || undefined;
      // remove from old day, add to (possibly new) day
      state.days[srcDate].sessions = (state.days[srcDate].sessions || []).filter(x => x.id !== sid);
      const target = dayObj(newDate);
      logSession(newDate, updated);   // one write path — PRs handled there
      closeModal(); renderAll();
      toast("Updated", "cyan");
    });
  });
}


// ---- LIFT HUB: workouts first, not a single-lift form ----


// =================================================================
// v17 — PR CALLOUTS + readable/editable PR list
// =================================================================
function _prsThisMonth(){
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`;
  const recent = [], stale = [];
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 30);
  Object.keys(state.prs || {}).forEach(name => {
    const pr = state.prs[name];
    if(!pr || !pr.date) return;
    if(pr.date >= todayKey(cutoff)) recent.push({ name, ...pr });
  });
  // Lifts trained this month but never within 10 lb of their PR
  const bestThisMonth = {};
  Object.keys(state.days).forEach(k => {
    if(!k.startsWith(ym)) return;
    ((state.days[k] || {}).sessions || []).forEach(s => {
      if(s.type === "cardio" || !s.weight || !s.reps) return;
      const est = Math.round(s.weight * (1 + s.reps/30));
      if(!bestThisMonth[s.name] || est > bestThisMonth[s.name]) bestThisMonth[s.name] = est;
    });
  });
  Object.keys(bestThisMonth).forEach(name => {
    const pr = (state.prs || {})[name];
    if(!pr || !pr.val) return;
    const gap = pr.val - bestThisMonth[name];
    if(gap > 10) stale.push({ name, gap: Math.round(gap), pr: pr.val, best: bestThisMonth[name] });
  });
  recent.sort((a,b) => b.date.localeCompare(a.date));
  stale.sort((a,b) => b.gap - a.gap);
  return { recent: recent.slice(0,6), stale: stale.slice(0,4) };
}

function renderPrCallout(){
  const el = document.getElementById("prCallout");
  if(!el) return;
  const { recent, stale } = _prsThisMonth();
  if(!recent.length && !stale.length){
    el.innerHTML = `<div class="prc-empty">Log lifts with reps and weight — new PRs and lifts drifting off pace show up here.</div>`;
    return;
  }
  el.innerHTML = `
    ${recent.length ? `<div class="prc-block prc-win">
      <div class="prc-h">NEW PRs · LAST 30 DAYS</div>
      <div class="prc-rows">${recent.map(r => `
        <div class="prc-row"><b>${escape(r.name)}</b><span>${r.val} ${r.unit || unit()}</span><em>${fmtDate(r.date)}</em></div>`).join("")}</div>
    </div>` : ""}
    ${stale.length ? `<div class="prc-block prc-warn">
      <div class="prc-h">OFF PACE THIS MONTH</div>
      <div class="prc-rows">${stale.map(r => `
        <div class="prc-row"><b>${escape(r.name)}</b><span>${r.gap} ${unit()} under</span><em>best ${r.best} · PR ${r.pr}</em></div>`).join("")}</div>
    </div>` : ""}`;
}

// ---- Readable, editable PR list (replaces the dark unreadable drill-down) ----
function renderPrList(){
  const el = document.getElementById("prSimpleList");
  if(!el) return;
  const entries = Object.keys(state.prs || {})
    .map(name => ({ name, ...state.prs[name] }))
    .filter(x => x.val)
    .sort((a,b) => (b.date||"").localeCompare(a.date||""));
  el.innerHTML = entries.length ? entries.map(e => `
    <button class="prl-row" data-pr="${escape(e.name)}">
      <span class="prl-name">${escape(e.name)}</span>
      <span class="prl-val">${e.val} <i>${e.unit || unit()}</i></span>
      <span class="prl-date">${e.date ? fmtDate(e.date) : ""}</span>
      <span class="prl-edit">EDIT</span>
    </button>`).join("")
    : `<p class="wl-empty">No PRs yet. They fill in automatically when you log a lift with weight and reps, or add one manually.</p>`;
  el.querySelectorAll(".prl-row").forEach(b =>
    b.addEventListener("click", () => openPrEditModal(b.dataset.pr)));
}

function openPrEditModal(name){
  const existing = name ? (state.prs || {})[name] : null;
  const moves = [...DATA.movements, ...DATA.prLifts].filter((v,i,a)=>a.indexOf(v)===i);
  openModal(existing ? `Edit PR: ${name}` : "Add a PR", `
    <label><span>Movement</span>
      <input list="prmovelist" id="prName" type="text" value="${escape(name || "")}" ${existing ? "readonly" : ""} placeholder="Back Squat">
      <datalist id="prmovelist">${moves.map(m=>`<option value="${escape(m)}">`).join("")}</datalist>
    </label>
    <div class="form-grid">
      <label><span>Best (${unit()})</span><input id="prVal" type="number" min="0" step="2.5" value="${existing ? existing.val : ""}"></label>
      <label><span>Date</span><input id="prDate" type="date" value="${existing && existing.date ? existing.date : currentDate}"></label>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      ${existing ? `<button class="btn btn-pink" id="prDel">Delete</button>` : ""}
      <button class="btn btn-cyan" id="prSave">Save</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const del = document.getElementById("prDel");
    if(del) del.addEventListener("click", () => {
      delete state.prs[name];
      save(); closeModal(); renderAll();
      toast("PR removed", "pink");
    });
    document.getElementById("prSave").addEventListener("click", () => {
      const nm = document.getElementById("prName").value.trim();
      const val = parseFloat(document.getElementById("prVal").value);
      const date = document.getElementById("prDate").value || currentDate;
      if(!nm || isNaN(val)){ toast("Name and weight required", "pink"); return; }
      state.prs[nm] = { val: Math.round(val * 10) / 10, date, unit: unit() };
      save(); closeModal(); renderAll();
      toast(`PR saved: ${nm} ${val}${unit()}`, "cyan");
    });
  });
}

onReady(() => {
  on("#prAddBtn", "click", () => openPrEditModal());
});


// =================================================================
// v17 — INLINE MACRO ⇄ CALORIE CALCULATOR (lives on the page, no modal)
// 4 kcal/g protein + carbs, 9 kcal/g fat. Editing macros updates
// calories live; editing calories offers a split you can dial in.
// =================================================================
const KCAL = { p:4, c:4, f:9 };
// =================================================================
// CARB CYCLING — training-day vs rest-day macro targets.
// state.goals stays the single base record; state.goals.cycle holds the
// two variants. Every DAY-SCOPED display reads goalsForDay(key) so the
// number on screen is the number that applies to THAT day.
// =================================================================
function goalsForDay(key){
  const g = state.goals || {};
  const base = { cal:g.cal, protein:g.protein, carbs:g.carbs, fat:g.fat, fiber:g.fiber, sugar:g.sugar, water:g.water, mode:null };
  const cyc = g.cycle;
  if(!cyc || !cyc.on) return base;
  const k = key || currentDate;
  const day = state.days[k];
  let trained = !!(day && ((day.sessions || []).length > 0 || ((day.activity || {}).exercise || 0) >= 20));
  if(!trained){
    // Today / future days have no log yet — fall back to what's PLANNED.
    const dt = new Date(k + "T12:00:00");
    const dayName = ["sun","mon","tue","wed","thu","fri","sat"][dt.getDay()];
    const wk = weekKey(weekStart(dt));
    const planned = state.plan && state.plan[wk] && state.plan[wk][dayName];
    if(planned && planned.type && !/rest|recov|off\b/i.test(planned.type)) trained = true;
  }
  return Object.assign({}, base, trained
    ? { carbs: cyc.trainC, fat: cyc.trainF, mode: "training" }
    : { carbs: cyc.restC,  fat: cyc.restF,  mode: "rest" });
}

// Split a base carb/fat target into a high-carb training day and a
// low-carb rest day at the SAME calories (carbs swap with fat 1:1 by kcal).
function buildCarbCycle(carbs, fat, weightLb){
  const fatFloor = Math.max(35, Math.round((weightLb || 150) * 0.25));
  let up = Math.round(carbs * 0.35);                       // +35% carbs on training days
  let fatCut = Math.round(up * 4 / 9);
  if(fat - fatCut < fatFloor){                             // never starve fat below the floor
    fatCut = Math.max(0, fat - fatFloor);
    up = Math.round(fatCut * 9 / 4);
  }
  const down = Math.round(carbs * 0.30);
  return {
    on: true,
    trainC: carbs + up,   trainF: fat - fatCut,
    restC:  carbs - down, restF:  fat + Math.round(down * 4 / 9),
  };
}

function macroCals(g){ return (g.p||0)*KCAL.p + (g.c||0)*KCAL.c + (g.f||0)*KCAL.f; }

function renderMacroCalc(hostId){
  const host = document.getElementById(hostId);
  if(!host) return;
  const g = state.goals || {};
  const cur = { p:g.protein||0, c:g.carbs||0, f:g.fat||0 };
  const fromMacros = macroCals(cur);
  const calGoal = g.cal || fromMacros || 2000;
  const diff = calGoal - fromMacros;
  const pct = (grams, k) => fromMacros ? Math.round((grams*k/fromMacros)*100) : 0;

  host.innerHTML = `
    <div class="mc-top">
      <div class="mc-cal">
        <label>Calorie goal</label>
        <input id="${hostId}_cal" type="number" min="800" max="6000" step="1" inputmode="numeric" value="${Math.round(calGoal)}">
      </div>
      <div class="mc-from">from macros <b>${Math.round(fromMacros)}</b> kcal</div>
    </div>
    <div class="mc-grid">
      ${[["p","Protein",("" + TC.acc + "")],["c","Carbs",("" + TC.acc3 + "")],["f","Fat",("" + TC.acc + "")]].map(([k,label,col]) => `
        <div class="mc-macro">
          <div class="mc-m-head"><i style="background:${col}"></i><span>${label}</span><em>${pct(cur[k], KCAL[k])}%</em></div>
          <input id="${hostId}_${k}" type="number" min="0" max="600" step="1" value="${Math.round(cur[k])}">
          <div class="mc-m-cal">${Math.round(cur[k]*KCAL[k])} kcal</div>
        </div>`).join("")}
    </div>
    <div class="mc-status ${Math.abs(diff) <= 5 ? "ok" : "off"}" id="${hostId}_status">
      ${Math.abs(diff) <= 5
        ? `Macros match your calorie goal.`
        : `${diff > 0 ? "Add" : "Cut"} <b>${Math.abs(Math.round(diff))}</b> kcal — choose where:`}
    </div>
    <div class="mc-split ${Math.abs(diff) <= 5 ? "hidden" : ""}" id="${hostId}_split">
      <div class="mc-split-row">
        ${[["p","Protein"],["c","Carbs"],["f","Fat"]].map(([k,label]) => `
          <label class="mc-check"><input type="checkbox" data-mcsplit="${k}" ${k === "c" ? "checked" : ""}><span>${label}</span></label>`).join("")}
      </div>
      <button class="btn btn-cyan btn-sm" id="${hostId}_apply">APPLY ${Math.abs(Math.round(diff))} KCAL</button>
      <div class="mc-preview" id="${hostId}_preview"></div>
    </div>
    <button class="btn btn-cyan" id="${hostId}_save" style="width:100%;margin-top:10px">Save goals</button>
  `;

  const $$id = (suffix) => document.getElementById(hostId + suffix);
  const read = () => ({
    cal: parseFloat($$id("_cal").value) || 0,
    p: parseFloat($$id("_p").value) || 0,
    c: parseFloat($$id("_c").value) || 0,
    f: parseFloat($$id("_f").value) || 0,
  });
  const refreshPreview = () => {
    const v = read();
    const d = v.cal - macroCals(v);
    const picks = Array.from(host.querySelectorAll("[data-mcsplit]:checked")).map(x => x.dataset.mcsplit);
    const prev = $$id("_preview");
    if(!picks.length){ if(prev) prev.textContent = "Pick at least one macro to absorb the change."; return; }
    const per = d / picks.length;
    if(prev) prev.innerHTML = picks.map(k => {
      const grams = per / KCAL[k];
      const label = { p:"Protein", c:"Carbs", f:"Fat" }[k];
      return `<span>${label} <b>${grams >= 0 ? "+" : ""}${grams.toFixed(1)}g</b></span>`;
    }).join("");
  };

  // Live: editing any macro recomputes calories shown; editing calories shows the split
  ["_p","_c","_f"].forEach(sfx => {
    const el = $$id(sfx);
    if(el) el.addEventListener("input", () => {
      const v = read();
      $$id("_cal").value = Math.round(macroCals(v));
      renderMacroCalcSoft(hostId, v);
    });
  });
  const calEl = $$id("_cal");
  if(calEl) calEl.addEventListener("input", () => { refreshPreview(); updateStatus(); });
  host.querySelectorAll("[data-mcsplit]").forEach(cb => cb.addEventListener("change", refreshPreview));

  function updateStatus(){
    const v = read();
    const d = v.cal - macroCals(v);
    const st = $$id("_status"), sp = $$id("_split");
    if(!st) return;
    if(Math.abs(d) <= 5){
      st.className = "mc-status ok"; st.innerHTML = "Macros match your calorie goal.";
      if(sp) sp.classList.add("hidden");
    } else {
      st.className = "mc-status off";
      st.innerHTML = `${d > 0 ? "Add" : "Cut"} <b>${Math.abs(Math.round(d))}</b> kcal — choose where:`;
      if(sp) sp.classList.remove("hidden");
      const ap = $$id("_apply");
      if(ap) ap.textContent = `APPLY ${Math.abs(Math.round(d))} KCAL`;
      refreshPreview();
    }
  }

  const applyBtn = $$id("_apply");
  if(applyBtn) applyBtn.addEventListener("click", () => {
    const v = read();
    const d = v.cal - macroCals(v);
    const picks = Array.from(host.querySelectorAll("[data-mcsplit]:checked")).map(x => x.dataset.mcsplit);
    if(!picks.length){ toast("Pick a macro to absorb the change", "pink"); return; }
    const per = d / picks.length;
    picks.forEach(k => {
      const el = $$id("_" + k);
      el.value = Math.max(0, Math.round((parseFloat(el.value) || 0) + per / KCAL[k]));
    });
    updateStatus();
    renderMacroCalcSoft(hostId, read());
  });

  const saveBtn = $$id("_save");
  if(saveBtn) saveBtn.addEventListener("click", () => {
    const v = read();
    state.goals.protein = Math.round(v.p);
    state.goals.carbs = Math.round(v.c);
    state.goals.fat = Math.round(v.f);
    state.goals.cal = Math.round(v.cal || macroCals(v));
    save(); renderAll();
    toast("Goals saved", "cyan");
  });

  updateStatus();
}

// Update just the % + kcal readouts without rebuilding (keeps focus in inputs)
function renderMacroCalcSoft(hostId, v){
  const host = document.getElementById(hostId);
  if(!host) return;
  const total = macroCals(v);
  [["p",0],["c",1],["f",2]].forEach(([k, i]) => {
    const box = host.querySelectorAll(".mc-macro")[i];
    if(!box) return;
    const pctEl = box.querySelector("em");
    const calEl = box.querySelector(".mc-m-cal");
    if(pctEl) pctEl.textContent = total ? Math.round((v[k]*KCAL[k]/total)*100) + "%" : "0%";
    if(calEl) calEl.textContent = Math.round(v[k]*KCAL[k]) + " kcal";
  });
  const from = host.querySelector(".mc-from b");
  if(from) from.textContent = Math.round(total);
}


// =================================================================
// v18 — EXERCISE LIBRARY: search, filter, photos, favorites
// Replaces the old Planner page (its editing lives on day cards).
// Photos are compressed to ~240px thumbnails so localStorage holds.
// =================================================================
const EQUIP_TAGS = { machine:"Machine", barbell:"Barbell", dumbbell:"Dumbbell", bodyweight:"Bodyweight", cable:"Cable", other:"Other" };
function equipFor(name){
  const n = (name || "").toLowerCase();
  if(/machine|press$|pulldown|extension|curl machine|smith|hack|pec deck|leg press/.test(n) && !/barbell|dumbbell/.test(n)) return "machine";
  if(/cable|pushdown|woodchop|fly/.test(n)) return "cable";
  if(/barbell|squat|deadlift|clean|snatch|jerk|bench press|rdl|thruster/.test(n)) return "barbell";
  if(/dumbbell|db |curl|lateral raise/.test(n)) return "dumbbell";
  if(/push.?up|pull.?up|chin.?up|dip|plank|sit.?up|box jump|burpee|air squat|lunge/.test(n)) return "bodyweight";
  return "other";
}
function getExPhotos(){ if(!state.exPhotos) state.exPhotos = {}; return state.exPhotos; }

function allLibraryExercises(){
  const set = new Set();
  LIFT_CATEGORIES.forEach(c => c.lifts.forEach(l => set.add(l)));
  MACHINE_LIST.forEach(m => set.add(m));
  (DATA.movements || []).forEach(m => set.add(m));
  (state.favLifts || []).forEach(m => set.add(m));
  Object.keys(getExPhotos()).forEach(m => set.add(m));
  (state.customExercises || []).forEach(m => set.add(m));
  const seen = new Set(Array.from(set, n => n.toLowerCase()));
  const addU = (n) => { const k = n.toLowerCase(); if(!seen.has(k)){ seen.add(k); set.add(n); } };
  if(window.BRYL)  window.BRYL.forEach(x => { if(!x.st) addU(x.n); });
  if(window.REPDB) window.REPDB.forEach(x => { if(x.c !== "stretching") addU(x.n); });
  if(window.EXDB)  window.EXDB.forEach(x => { if(x.c !== "stretching") addU(x.n); });
  return Array.from(set);
}

// =================================================================
// MY GYM — equipment multi-select.
// Grouped sections, check circles, select-all per group. Once she sets
// it, the Library only shows movements she can actually do.
// =================================================================
const EQUIP_GROUPS = [
  { group:"Free weights", items:[
    ["barbell","Barbell"], ["dumbbell","Dumbbells"], ["kettlebell","Kettlebells"],
    ["ezbar","EZ bar"], ["plates","Weight plates"], ["bench","Adjustable bench"],
  ]},
  { group:"Racks + bars", items:[
    ["squatrack","Squat rack"], ["smith","Smith machine"], ["pullupbar","Pull-up bar"],
    ["dipbar","Dip bar / power tower"], ["landmine","Landmine"],
  ]},
  { group:"Plated machines", items:[
    ["legpress","Leg press"], ["hacksquat","Hack squat"], ["chestpress","Chest press"],
    ["rowmachine","Row machine"], ["legext","Leg extension"], ["legcurl","Leg curl"],
    ["hipthrust","Hip thrust machine"], ["abduction","Abduction / adduction"],
  ]},
  { group:"Cables", items:[
    ["cable","Cable stack"], ["latpulldown","Lat pulldown"], ["cablerow","Seated cable row"],
  ]},
  { group:"Cardio", items:[
    ["treadmill","Treadmill"], ["bike","Stationary bike"], ["rower","Rower"],
    ["elliptical","Elliptical"], ["stairs","Stair climber"], ["assaultbike","Assault bike"],
  ]},
  { group:"Other", items:[
    ["bands","Resistance bands"], ["trx","TRX / suspension"], ["medball","Med ball"],
    ["box","Plyo box"], ["sled","Sled"], ["ropes","Battle ropes"], ["bodyweight","Bodyweight only"],
  ]},
];

// Which equipment ids satisfy an exercise. Deliberately generous — a false
// hide is worse than a false show.
function equipIdsFor(name){
  const n = " " + (name || "").toLowerCase().replace(/[-_\/]+/g," ") + " ";
  const ids = new Set();
  const has = (re) => re.test(n);
  if(has(/barbell|squat|deadlift|bench press|clean|snatch|jerk|\brdl\b|thruster|good morning|shrug|row\b/)) ids.add("barbell");
  if(has(/dumbbell|\bdb\b|lateral raise|arnold|hammer|goblet|farmer/)) ids.add("dumbbell");
  if(has(/kettlebell|\bkb\b|swing|turkish/)) ids.add("kettlebell");
  if(has(/preacher|ez bar|skull/)) ids.add("ezbar");
  if(has(/bench|incline|decline|chest press|fly|flye/)) ids.add("bench");
  if(has(/squat|rack pull|overhead press|strict press/)) ids.add("squatrack");
  if(has(/smith/)) ids.add("smith");
  if(has(/pull ?up|chin ?up|hanging|toes to bar|muscle ?up/)) ids.add("pullupbar");
  if(has(/\bdips?\b|leg raise/)) ids.add("dipbar");
  if(has(/landmine/)) ids.add("landmine");
  if(has(/leg press/)) ids.add("legpress");
  if(has(/hack/)) ids.add("hacksquat");
  if(has(/chest press|pec deck/)) ids.add("chestpress");
  if(has(/row machine|seated row|t bar/)) ids.add("rowmachine");
  if(has(/leg extension/)) ids.add("legext");
  if(has(/leg curl|hamstring curl/)) ids.add("legcurl");
  if(has(/hip thrust/)) ids.add("hipthrust");
  if(has(/abduct|adduct/)) ids.add("abduction");
  if(has(/cable|pushdown|woodchop|face pull|pallof|kick ?back/)) ids.add("cable");
  if(has(/pull ?down/)) ids.add("latpulldown");
  if(has(/cable row|seated row/)) ids.add("cablerow");
  if(has(/treadmill|walk|run|incline walk/)) ids.add("treadmill");
  if(has(/bike|cycling|spin/)) ids.add("bike");
  if(has(/row(ing)? erg|rower/)) ids.add("rower");
  if(has(/elliptical/)) ids.add("elliptical");
  if(has(/stair|step ?mill/)) ids.add("stairs");
  if(has(/assault|air bike/)) ids.add("assaultbike");
  if(has(/band/)) ids.add("bands");
  if(has(/trx|suspension/)) ids.add("trx");
  if(has(/med ?ball|wall ball/)) ids.add("medball");
  if(has(/box jump|step ?up/)) ids.add("box");
  if(has(/sled|prowler/)) ids.add("sled");
  if(has(/battle rope/)) ids.add("ropes");
  if(has(/push ?up|plank|sit ?up|air squat|burpee|lunge|crunch|hollow|bird ?dog|dead ?bug|glute bridge|superman/)) ids.add("bodyweight");
  return Array.from(ids);
}

function getMyGym(){
  if(!Array.isArray(state.equipment)) state.equipment = null;
  return state.equipment;   // null = "everything", array = her list
}
function gymHasExercise(name){
  const eq = getMyGym();
  if(!eq || !eq.length) return true;              // not set up = show everything
  const need = equipIdsFor(name);
  if(!need.length) return true;                   // can't tell = don't hide it
  return need.some(id => eq.includes(id));
}

function openEquipmentModal(){
  const sel = new Set(getMyGym() || EQUIP_GROUPS.flatMap(g => g.items.map(i => i[0])));
  openModal("My gym", `
    <p class="hn-intro">Tick what you can actually get to. The Library and workout builder then only offer movements you can do — everything stays available if you skip this.</p>
    <div class="msel" id="eqList">
      ${EQUIP_GROUPS.map(g => `
        <div class="msel-group" data-group="${escape(g.group)}">
          <div class="msel-head">
            <span>${escape(g.group)}</span>
            <button type="button" class="msel-all" data-all="${escape(g.group)}">All</button>
          </div>
          ${g.items.map(([id, label]) => `
            <button type="button" class="msel-row ${sel.has(id) ? "on" : ""}" data-eq="${id}">
              <span class="msel-label">${escape(label)}</span>
              <span class="msel-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span>
            </button>`).join("")}
        </div>`).join("")}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" id="eqClear">Use everything</button>
      <button class="btn btn-cyan" id="eqSave">SAVE <span id="eqCount"></span></button>
    </div>
  `, (root) => {
    const count = () => { const c = document.getElementById("eqCount"); if(c) c.textContent = `(${sel.size})`; };
    count();
    root.querySelectorAll("[data-eq]").forEach(b => b.addEventListener("click", () => {
      const id = b.getAttribute("data-eq");
      if(sel.has(id)) sel.delete(id); else sel.add(id);
      b.classList.toggle("on", sel.has(id));
      count();
    }));
    root.querySelectorAll("[data-all]").forEach(b => b.addEventListener("click", () => {
      const g = EQUIP_GROUPS.find(x => x.group === b.getAttribute("data-all"));
      if(!g) return;
      const ids = g.items.map(i => i[0]);
      const allOn = ids.every(id => sel.has(id));
      ids.forEach(id => { if(allOn) sel.delete(id); else sel.add(id); });
      root.querySelectorAll("[data-eq]").forEach(x => x.classList.toggle("on", sel.has(x.getAttribute("data-eq"))));
      b.textContent = allOn ? "All" : "None";
      count();
    }));
    document.getElementById("eqClear").addEventListener("click", () => {
      state.equipment = null; save(); closeModal(); renderAll();
      toast("Showing every movement", "cyan");
    });
    document.getElementById("eqSave").addEventListener("click", () => {
      state.equipment = Array.from(sel);
      save(); closeModal(); renderAll();
      toast(`My gym: ${sel.size} item${sel.size===1?"":"s"}`, "cyan");
    });
  });
}

let _libSub = "all", _libQuery = "", _libFilters = { part:"", equip:"", gym:false }, _libSortAZ = true;

function renderLibraryFilters(){
  const host = document.getElementById("libFilters");
  if(!host) return;
  const parts = ["legs","glutes","back","chest","shoulders","arms","core"];
  host.innerHTML = `
    <div class="lf-row">
      <button class="lf-chip ${!_libFilters.part ? "on" : ""}" data-lfpart="">All body parts</button>
      ${parts.map(p => `<button class="lf-chip ${_libFilters.part===p?"on":""}" data-lfpart="${p}">${p}</button>`).join("")}
    </div>
    <div class="lf-row">
      <button class="lf-chip ${!_libFilters.equip ? "on" : ""}" data-lfeq="">All equipment</button>
      ${Object.keys(EQUIP_TAGS).map(k => `<button class="lf-chip ${_libFilters.equip===k?"on":""}" data-lfeq="${k}">${EQUIP_TAGS[k]}</button>`).join("")}
    </div>
    <div class="lf-row">
      <button class="lf-chip ${_libFilters.gym ? "on" : ""}" data-lfgym="1">Only my gym${(getMyGym()||[]).length ? ` · ${getMyGym().length}` : ""}</button>
      <button class="lf-chip" data-lfsetgym="1">Set up my gym</button>
    </div>`;
  host.querySelectorAll("[data-lfpart]").forEach(b => b.addEventListener("click", () => {
    _libFilters.part = b.dataset.lfpart; renderLibrary();
  }));
  host.querySelectorAll("[data-lfeq]").forEach(b => b.addEventListener("click", () => {
    _libFilters.equip = b.dataset.lfeq; renderLibrary();
  }));
  const gymBtn = host.querySelector("[data-lfgym]");
  if(gymBtn) gymBtn.addEventListener("click", () => {
    if(!(getMyGym() || []).length){ openEquipmentModal(); return; }
    _libFilters.gym = !_libFilters.gym; renderLibrary();
  });
  const setGym = host.querySelector("[data-lfsetgym]");
  if(setGym) setGym.addEventListener("click", openEquipmentModal);
}

function renderLibrary(){
  const listEl = document.getElementById("libList");
  if(!listEl) return;
  renderLibraryFilters();
  const wcard = document.getElementById("libWorkoutsCard");
  const lcard = document.getElementById("libListCard");
  const filtersEl = document.getElementById("libFilters");
  const searchEl = document.querySelector(".lib-search");
  const showWorkouts = _libSub === "workouts";
  if(wcard) wcard.classList.toggle("nsec-hide", !showWorkouts);
  if(lcard) lcard.classList.toggle("nsec-hide", showWorkouts);
  if(filtersEl) filtersEl.classList.toggle("nsec-hide", showWorkouts);
  if(searchEl) searchEl.classList.toggle("nsec-hide", showWorkouts);
  if(showWorkouts){ renderWorkoutLib(); return; }

  const favs = state.favLifts || [];
  const photos = getExPhotos();
  let items = allLibraryExercises();
  if(_libSub === "favs") items = items.filter(x => favs.includes(x));
  if(_libQuery){
    const q = _libQuery.toLowerCase();
    items = items.filter(x => x.toLowerCase().includes(q));
  }
  if(_libFilters.part) items = items.filter(x => partsForExercise(x).includes(_libFilters.part));
  if(_libFilters.equip) items = items.filter(x => equipFor(x) === _libFilters.equip);
  if(_libFilters.gym) items = items.filter(gymHasExercise);
  items.sort((a,b) => _libSortAZ ? a.localeCompare(b) : b.localeCompare(a));

  const cnt = document.getElementById("libCount");
  if(cnt) cnt.textContent = `${items.length} movement${items.length===1?"":"s"}`;

  listEl.innerHTML = items.length ? items.map(name => {
    const parts = partsForExercise(name);
    const ph = photos[name];
    const on = favs.includes(name);
    return `<div class="lrow lx-row" data-lx="${escape(name)}">
      <span class="lx-thumb">${ph ? `<img src="${ph}" alt="">` : `<i>+</i>`}</span>
      <span class="lrow-main">
        <span class="lrow-title">${escape(name)}</span>
        <span class="lrow-sub">${escape(EQUIP_TAGS[equipFor(name)])}${parts.length ? " · " + parts.join(", ") : ""}</span>
      </span>
      <button class="lrow-fav ${on ? "on" : ""}" data-lxfav="${escape(name)}" aria-label="Favourite">
        <svg viewBox="0 0 24 24" fill="${on ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8"><path d="M12 20.4 4.6 13a4.6 4.6 0 0 1 6.5-6.5l.9.9.9-.9A4.6 4.6 0 0 1 19.4 13Z"/></svg>
      </button>
    </div>`;
  }).join("") : `<p class="wl-empty">Nothing matches. Clear a filter or search for something else.</p>`;

  listEl.querySelectorAll(".lx-row").forEach(r => {
    r.addEventListener("click", (e) => {
      if(e.target.closest("[data-lxfav]")) return;
      openExerciseSheet(r.dataset.lx);
    });
  });
  listEl.querySelectorAll("[data-lxfav]").forEach(b => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const name = b.dataset.lxfav;
    const f = getFavLifts();
    const i = f.indexOf(name);
    if(i >= 0) f.splice(i,1); else f.unshift(name);
    state.favLifts = f.slice(0,60);
    save(); renderLibrary();
  }));
}

// ---- Exercise detail: photo, body parts, PR, add to a day ----
function openExerciseSheet(name){
  const photos = getExPhotos();
  const ph = photos[name];
  const parts = partsForExercise(name);
  const pr = (state.prs || {})[name];
  const favs = getFavLifts();
  openModal(name, `
    <div class="ex-sheet">
      <div class="ex-photo ${ph ? "has" : ""}" id="exPhotoBox">
        ${ph ? `<img src="${ph}" alt="">` : `<span>No photo yet</span>`}
      </div>
      <div class="ex-photo-actions">
        <button class="btn btn-ghost btn-sm" id="exSnap">${ph ? "REPLACE PHOTO" : "ADD PHOTO"}</button>
        ${ph ? `<button class="btn btn-ghost btn-sm" id="exRmPhoto">Remove</button>` : ""}
        <input type="file" id="exFile" accept="image/*" capture="environment" style="display:none">
      </div>
      <div class="ex-meta">
        <span><i>Equipment</i><b>${escape(EQUIP_TAGS[equipFor(name)])}</b></span>
        <span><i>Works</i><b>${parts.length ? escape(parts.join(", ")) : "—"}</b></span>
        <span><i>Your PR</i><b>${pr ? `${pr.val} ${pr.unit || unit()}` : "—"}</b></span>
      </div>
      <div class="ex-actions">
        <button class="btn btn-cyan" id="exLog">Log this lift</button>
        <button class="btn btn-ghost" id="exFav">${favs.includes(name) ? "♥ FAVORITED" : "♡ FAVORITE"}</button>
      </div>
    </div>
    <div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const file = document.getElementById("exFile");
    document.getElementById("exSnap").addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      if(!file.files[0]) return;
      try{
        // small thumbnail so localStorage survives many photos
        const b64 = await compressImage(file.files[0], 240);
        const dataUrl = "data:image/jpeg;base64," + b64;
        try{
          getExPhotos()[name] = dataUrl;
          save();
        }catch(err){
          delete getExPhotos()[name];
          toast("Storage full — remove some photos first", "pink");
          return;
        }
        closeModal(); renderLibrary();
        toast("Photo saved", "cyan");
      }catch(err){ toast("Couldn't read that photo", "pink"); }
    });
    const rm = document.getElementById("exRmPhoto");
    if(rm) rm.addEventListener("click", () => {
      delete getExPhotos()[name];
      save(); closeModal(); renderLibrary();
      toast("Photo removed", "pink");
    });
    document.getElementById("exLog").addEventListener("click", () => {
      closeModal(); openLiftModal(name);
    });
    document.getElementById("exFav").addEventListener("click", () => {
      const f = getFavLifts();
      const i = f.indexOf(name);
      if(i >= 0) f.splice(i,1); else f.unshift(name);
      state.favLifts = f.slice(0,60);
      save(); closeModal(); renderLibrary();
    });
  });
}

onReady(() => {
  document.querySelectorAll("#libSubnav .sub-chip").forEach(c => c.addEventListener("click", () => {
    document.querySelectorAll("#libSubnav .sub-chip").forEach(x => x.classList.toggle("active", x === c));
    _libSub = c.dataset.lsub;
    renderLibrary();
  }));
  const srch = document.getElementById("libSearch");
  if(srch) srch.addEventListener("input", () => { _libQuery = srch.value.trim(); renderLibrary(); });
  on("#libSort", "click", () => {
    _libSortAZ = !_libSortAZ;
    const b = document.getElementById("libSort");
    if(b) b.textContent = _libSortAZ ? "A–Z" : "Z–A";
    renderLibrary();
  });
  on("#libNewWorkout", "click", () => openWorkoutBuilder());
});


// =================================================================
// v18 — MONTH CALENDAR (replaces the old week Planner page)
// UX call: one readable month grid like the MFP/MacroFactor sheets.
// Each cell = date + two dots (food / workout). Tap = go to that day.
// =================================================================
let _calMonth = null; // Date anchored to the 1st of the shown month
function renderMonthCalendar(){
  const host = document.getElementById("calGrid");
  if(!host) return;
  if(!_calMonth){
    const d = new Date(currentDate + "T12:00:00");
    _calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  }
  const label = document.getElementById("calLabel");
  if(label) label.textContent = _calMonth.toLocaleDateString(undefined,{month:"long", year:"numeric"});

  const first = new Date(_calMonth.getFullYear(), _calMonth.getMonth(), 1);
  const daysInMonth = new Date(_calMonth.getFullYear(), _calMonth.getMonth()+1, 0).getDate();
  const lead = first.getDay(); // Sunday-first
  const head = ["S","M","T","W","T","F","S"]
    .map(d => `<div class="cal-hd">${d}</div>`).join("");
  let cells = "";
  for(let i = 0; i < lead; i++) cells += `<div class="cal-cell cal-blank"></div>`;
  for(let dnum = 1; dnum <= daysInMonth; dnum++){
    const d = new Date(_calMonth.getFullYear(), _calMonth.getMonth(), dnum);
    const k = todayKey(d);
    const st = dayGoalStatus(k);
    const isToday = k === todayKey();
    const isSel = k === currentDate;
    const future = k > todayKey();
    const dot = (v) => v === "hit" ? "hit" : v === "fail" ? "miss" : v === "rest" ? "rest" : "none";
    cells += `<button class="cal-cell ${isToday?"today":""} ${isSel?"sel":""} ${future?"future":""}" data-date="${k}">
      <span class="cal-n">${dnum}</span>
      <span class="cal-dots">
        <i class="cal-dot food ${dot(st.food)}"></i>
        <i class="cal-dot work ${dot(st.workout)}"></i>
      </span>
    </button>`;
  }
  host.innerHTML = `<div class="cal-head">${head}</div><div class="cal-body">${cells}</div>`;
  host.querySelectorAll("[data-date]").forEach(b => b.addEventListener("click", () => {
    currentDate = b.dataset.date;
    renderAll();
    toast(fmtDate(b.dataset.date), "cyan");
  }));
}
onReady(() => {
  on("#calPrev", "click", () => {
    _calMonth = new Date(_calMonth.getFullYear(), _calMonth.getMonth()-1, 1);
    renderMonthCalendar();
  });
  on("#calNext", "click", () => {
    _calMonth = new Date(_calMonth.getFullYear(), _calMonth.getMonth()+1, 1);
    renderMonthCalendar();
  });
  on("#calToday", "click", () => {
    currentDate = todayKey();
    _calMonth = new Date();
    _calMonth = new Date(_calMonth.getFullYear(), _calMonth.getMonth(), 1);
    renderAll();
  });
});


// =================================================================
// v19 — CORRELATIONS ENGINE
// Two questions the user asked for:
//   (a) body part worked -> is it progressing or stalling?
//   (b) food -> does what I eat move my training and how I feel?
// Everything is computed from logged data only. Correlations use
// Pearson r on paired daily values and are always shown with the
// sample size, because n=6 is a hint, not a finding.
// =================================================================
function _pearson(pairs){
  const n = pairs.length;
  if(n < 4) return null;
  const xs = pairs.map(p => p[0]), ys = pairs.map(p => p[1]);
  const mx = xs.reduce((a,b)=>a+b,0)/n, my = ys.reduce((a,b)=>a+b,0)/n;
  let num = 0, dx = 0, dy = 0;
  for(let i=0;i<n;i++){
    const a = xs[i]-mx, b = ys[i]-my;
    num += a*b; dx += a*a; dy += b*b;
  }
  if(dx === 0 || dy === 0) return null;
  return num / Math.sqrt(dx*dy);
}
function _strength(r){
  const a = Math.abs(r);
  if(a >= 0.6) return "strong";
  if(a >= 0.35) return "moderate";
  if(a >= 0.2) return "slight";
  return "none";
}

// ---------- (a) BODY PART PROGRESS ----------
// Volume per body part, this 4 weeks vs the previous 4 weeks.
function bodyPartTrends(){
  const today = new Date(); today.setHours(0,0,0,0);
  const winA = new Date(today.getTime() - 28*86400000);   // last 4 weeks
  const winB = new Date(today.getTime() - 56*86400000);   // the 4 before that
  const cur = {}, prev = {}, sets = {};
  MUSCLE_PARTS.forEach(p => { cur[p] = 0; prev[p] = 0; sets[p] = 0; });
  Object.keys(state.days).forEach(k => {
    const d = new Date(k + "T12:00:00");
    if(d < winB || d > today) return;
    const inCur = d >= winA;
    ((state.days[k] || {}).sessions || []).forEach(s => {
      if(s.type === "cardio") return;
      const vol = (s.weight||0) * (s.reps||0) * (s.sets||1);
      if(!vol) return;
      const pc = partCreditsForExercise(s.name);
      Object.keys(pc).forEach(p => {
        if(cur[p] === undefined) return;
        if(inCur){ cur[p] += vol * pc[p]; sets[p] += (s.sets||1) * pc[p]; }
        else prev[p] += vol * pc[p];
      });
    });
  });
  return MUSCLE_PARTS.map(p => {
    const c = cur[p], pv = prev[p];
    let pct = null;
    if(pv > 0) pct = Math.round(((c - pv) / pv) * 100);
    else if(c > 0) pct = 100;
    return { part: p, cur: c, prev: pv, pct, sets: sets[p] };
  }).sort((a,b) => b.cur - a.cur);
}

function renderBodyPartTrends(){
  const host = document.getElementById("bpTrendList");
  if(!host) return;
  const rows = bodyPartTrends();
  const any = rows.some(r => r.cur > 0 || r.prev > 0);
  if(!any){
    host.innerHTML = `<p class="wl-empty">Log a few weeks of lifts and each muscle group's trend shows here.</p>`;
    return;
  }
  const max = Math.max(1, ...rows.map(r => r.cur));
  host.innerHTML = rows.map(r => {
    const w = Math.round((r.cur / max) * 100);
    let tag = "flat", label = "—";
    if(r.pct === null){ tag = "none"; label = "no data"; }
    else if(r.pct >= 10){ tag = "up"; label = `+${r.pct}%`; }
    else if(r.pct <= -10){ tag = "down"; label = `${r.pct}%`; }
    else { tag = "flat"; label = `${r.pct > 0 ? "+" : ""}${r.pct}%`; }
    return `<div class="bpt-row">
      <span class="bpt-name">${r.part}</span>
      <span class="bpt-bar"><i style="width:${w}%"></i></span>
      <span class="bpt-vol">${r.cur ? Math.round(r.cur).toLocaleString() : "0"}</span>
      <span class="bpt-tag t-${tag}">${label}</span>
    </div>`;
  }).join("") + `<p class="bpt-foot">Volume (${unit()} × reps) this 4 weeks vs the 4 before it.</p>`;
}

// ---------- (b) FOOD -> TRAINING / HEALTH ----------
// Build day rows, then correlate nutrition inputs against outputs.
function _dailyRows(daysBack){
  const rows = [];
  const today = new Date(); today.setHours(0,0,0,0);
  for(let i = daysBack; i >= 1; i--){
    const d = new Date(today.getTime() - i*86400000);
    const k = todayKey(d);
    const day = state.days[k];
    if(!day) continue;
    const t = totalsDetailFor(k);
    const q = dayFoodQuality(k);
    const sessions = day.sessions || [];
    const vol = sessions.reduce((n,s) => n + (s.weight||0)*(s.reps||0)*(s.sets||1), 0);
    const trained = sessions.length > 0;
    const ci = day.checkin || {};
    rows.push({
      key: k,
      cal: t.cal, p: t.p, c: t.c, f: t.f,
      fiber: t.fiber, sugar: t.sugar,
      knownFib: t.knownFib, knownSug: t.knownSug, items: t.count,
      glutenItems: q.glutenItems, dairyItems: q.dairyItems,
      exposures: day.exposures || [],
      ultraPct: q.ultraPct, wholePct: q.wholePct, fatPct: q.fatPct,
      water: day.water || 0,
      vol, trained,
      mins: sessions.reduce((n,s) => n + (s.durationMin||0), 0),
      sleep: ci.sleep != null ? +ci.sleep : null,
      energy: ci.energy != null ? +ci.energy : (ci.qMove != null ? ci.qMove * 5 : null),
      mood: ci.mood != null ? +ci.mood : null,
      symptoms: (day.symptoms || []).length,
    });
  }
  return rows;
}

function foodCorrelations(){
  const rows = _dailyRows(90).filter(r => r.cal > 0);
  const out = [];
  const pairUp = (xKey, yKey, filterFn) => {
    const src = filterFn ? rows.filter(filterFn) : rows;
    return src.filter(r => r[xKey] != null && r[yKey] != null && !(r[yKey] === 0 && yKey === "vol"))
              .map(r => [r[xKey], r[yKey]]);
  };

  // Protein -> training volume (on days trained)
  const pv = pairUp("p", "vol", r => r.trained);
  const rpv = _pearson(pv);
  if(rpv !== null && _strength(rpv) !== "none"){
    out.push({
      tone: rpv > 0 ? "good" : "watch",
      title: `Protein ${rpv > 0 ? "tracks with" : "runs against"} your training volume`,
      body: `On the ${pv.length} training days you logged food, higher-protein days line up with ${rpv > 0 ? "heavier" : "lighter"} sessions (${_strength(rpv)} link).`,
      action: rpv > 0 ? "Eat protein BEFORE the session, not just after — that's the day this shows up in." : "",
      n: pv.length, r: rpv,
    });
  }
  // Calories -> next-day volume (fuel effect)
  const fuel = [];
  for(let i = 0; i < rows.length - 1; i++){
    const a = rows[i], b = rows[i+1];
    const gap = (new Date(b.key) - new Date(a.key)) / 86400000;
    if(gap === 1 && a.cal > 0 && b.trained) fuel.push([a.cal, b.vol]);
  }
  const rf = _pearson(fuel);
  if(rf !== null && _strength(rf) !== "none"){
    out.push({
      tone: rf > 0 ? "good" : "watch",
      title: `Yesterday's calories ${rf > 0 ? "show up in" : "drag on"} today's session`,
      body: `Across ${fuel.length} back-to-back day pairs, eating more the day before lines up with ${rf > 0 ? "more" : "less"} volume the next day (${_strength(rf)} link).`,
      action: rf > 0 ? "Fuel the day BEFORE a heavy lift, not the morning of." : "",
      n: fuel.length, r: rf,
    });
  }
  // Water -> training volume
  const wv = pairUp("water", "vol", r => r.trained);
  const rw = _pearson(wv);
  if(rw !== null && _strength(rw) !== "none"){
    out.push({
      tone: rw > 0 ? "good" : "watch",
      title: `Water ${rw > 0 ? "tracks with" : "runs against"} how much you lift`,
      body: `${wv.length} training days compared — ${_strength(rw)} link between hydration and session volume.`,
      action: rw > 0 ? "Get half your water in before you walk into the gym." : "",
      n: wv.length, r: rw,
    });
  }
  // Sleep -> volume
  const sv = pairUp("sleep", "vol", r => r.trained);
  const rs = _pearson(sv);
  if(rs !== null && _strength(rs) !== "none"){
    out.push({
      tone: rs > 0 ? "good" : "watch",
      title: `Sleep ${rs > 0 ? "lifts" : "isn't lifting"} your training`,
      body: `${sv.length} nights matched to the next session — ${_strength(rs)} ${rs > 0 ? "positive" : "negative"} link.`,
      action: rs > 0 ? "Sleep is training. Protect the night before a heavy day like you'd protect the session." : "",
      n: sv.length, r: rs,
    });
  }
  // Sugar-ish (carbs) -> symptoms
  const cs = rows.filter(r => r.symptoms != null).map(r => [r.c, r.symptoms]);
  const rcs = _pearson(cs);
  if(rcs !== null && Math.abs(rcs) >= 0.35){
    out.push({
      tone: rcs > 0 ? "watch" : "good",
      title: `Carb intake ${rcs > 0 ? "lines up with more" : "lines up with fewer"} symptoms`,
      body: `${cs.length} days compared. ${rcs > 0 ? "Higher-carb days tend to be symptom days for you." : "Higher-carb days tend to be your cleaner days."} Worth watching, not proof.`,
      n: cs.length, r: rcs,
    });
  }
  // Trained vs not: mood / energy split
  const tE = rows.filter(r => r.trained && r.energy != null).map(r => r.energy);
  const nE = rows.filter(r => !r.trained && r.energy != null).map(r => r.energy);
  if(tE.length >= 3 && nE.length >= 3){
    const avg = (a) => a.reduce((x,y)=>x+y,0)/a.length;
    const diff = avg(tE) - avg(nE);
    if(Math.abs(diff) >= 0.5){
      out.push({
        tone: diff > 0 ? "good" : "watch",
        title: `You feel ${diff > 0 ? "better" : "worse"} on days you train`,
        body: `Energy averages ${avg(tE).toFixed(1)} on ${tE.length} training days vs ${avg(nE).toFixed(1)} on ${nE.length} rest days.`,
        action: diff > 0 ? "On a low day, the workout is the fix, not the thing to skip." : "",
        n: tE.length + nE.length, r: null,
      });
    }
  }
  // Hitting protein goal -> consistency
  const g = state.goals || {};
  if(g.protein){
    const hit = rows.filter(r => r.p >= g.protein * 0.9);
    if(rows.length >= 7){
      out.push({
        tone: hit.length / rows.length >= 0.6 ? "good" : "watch",
        title: `Protein goal hit on ${hit.length} of ${rows.length} logged days`,
        body: `${Math.round((hit.length/rows.length)*100)}% of days at or near ${g.protein}g. ${hit.length/rows.length >= 0.6 ? "That consistency is doing the work." : "Raising this is the highest-leverage change available."}`,
        n: rows.length, r: null,
      });
    }
  }
  return out.sort((a,b) => Math.abs(b.r || 0) - Math.abs(a.r || 0));
}

function renderCorrelations(){
  const host = document.getElementById("corrList");
  if(!host) return;
  const rows = _dailyRows(90).filter(r => r.cal > 0);
  const items = foodCorrelations();
  const meta = document.getElementById("corrMeta");
  if(meta) meta.textContent = `${rows.length} logged days`;
  if(rows.length < 6){
    host.innerHTML = `<p class="wl-empty">Log food and training on the same days for about a week — correlations need paired days to say anything honest. ${rows.length}/6 so far.</p>`;
    return;
  }
  if(!items.length){
    host.innerHTML = `<p class="wl-empty">Nothing stands out yet across ${rows.length} days. No strong links between what you eat, how you sleep, and how you train — that's a real result, not an error.</p>`;
    return;
  }
  host.innerHTML = items.map(it => `
    <div class="corr-card corr-${it.tone}">
      <div class="corr-title">${escape(it.title)}</div>
      <div class="corr-body">${escape(it.body)}</div>
      ${it.action ? `<div class="corr-act">${escape(it.action)}</div>` : ""}
      <div class="corr-meta">
        <span>${it.n} days</span>
        ${it.r !== null ? `<span>r = ${it.r.toFixed(2)} · ${_strength(it.r)}</span>` : ""}
      </div>
    </div>`).join("")
    + `<p class="corr-foot">Correlation is not causation — these are patterns in your own log, strongest first.</p>`;
}


// =================================================================
// v20 — DEEP SIGNAL
//   (a) SUB-MUSCLE resolution + week-to-week gap detection
//       "I did back — did I actually hit lats AND lower back?"
//   (b) FOOD QUALITY tagging (gluten / processed / whole / fat / dairy)
//       correlated against symptoms, energy, mood and training
//   (c) BIGGER PICTURE — every factor looked at together, not in pairs
// All of it is computed from logged data only. Nothing is invented.
// =================================================================

// ---------- (a) SUB-MUSCLE MAP ----------
// Each parent body part breaks into the regions a program can miss.
const SUB_MUSCLES = {
  back:      [["lats","lats"],["midback","mid-back / rhomboids"],["traps","upper traps"],["reardelt","rear delts"],["erectors","lower back / erectors"]],
  legs:      [["quads","quads"],["adductors","inner thigh / adductors"],["hams","hamstrings"],["calves","calves"]],
  glutes:    [["glutemax","glute max"],["glutemed","glute med / abductors"]],
  chest:     [["upperchest","upper chest"],["midchest","mid chest"],["lowerchest","lower chest"]],
  shoulders: [["frontdelt","front delts"],["sidedelt","side delts"],["reardelt","rear delts"]],
  arms:      [["biceps","biceps"],["triceps","triceps"],["forearms","forearms / grip"]],
  core:      [["abs","abs"],["obliques","obliques"],["deepcore","deep core / anti-extension"]],
};

// One concrete fix per region — a gap is only useful with the answer attached.
const SUB_FIX = {
  "back.lats":        "Lat Pulldown or Pull-up",
  "back.midback":     "Seated Cable Row or Chest-Supported Row",
  "back.traps":       "Barbell Shrug or Farmer Carry",
  "back.reardelt":    "Face Pull or Reverse Pec Deck",
  "back.erectors":    "Back Extension or Romanian Deadlift",
  "legs.quads":       "Leg Extension or Front Squat",
  "legs.adductors":   "Adductor Machine or Cossack Squat",
  "legs.hams":        "Lying Leg Curl or Romanian Deadlift",
  "legs.calves":      "Standing Calf Raise",
  "glutes.glutemax":  "Hip Thrust or Bulgarian Split Squat",
  "glutes.glutemed":  "Cable Abduction or Banded Lateral Walk",
  "chest.upperchest": "Incline Dumbbell Press",
  "chest.midchest":   "Flat Bench Press or Push-up",
  "chest.lowerchest": "Dip or Decline Press",
  "shoulders.frontdelt": "Overhead Press",
  "shoulders.sidedelt":  "Lateral Raise",
  "shoulders.reardelt":  "Face Pull or Rear Delt Fly",
  "arms.biceps":      "Dumbbell Curl or Chin-up",
  "arms.triceps":     "Cable Pushdown or Close-Grip Bench",
  "arms.forearms":    "Farmer Carry or Wrist Curl",
  "core.abs":         "Hanging Leg Raise or Cable Crunch",
  "core.obliques":    "Side Plank or Russian Twist",
  "core.deepcore":    "Plank or Ab Wheel Rollout",
};

function subLabel(id){
  const [part, sub] = String(id).split(".");
  const row = (SUB_MUSCLES[part] || []).find(r => r[0] === sub);
  return row ? row[1] : sub;
}

// Resolve an exercise name down to the REGIONS it actually trains.
// Returns ids like "back.lats". Empty array = name too vague to tell.
function subMusclesForExercise(name){
  const raw = (name || "").toLowerCase();
  const n = " " + raw.replace(/[-_\/,+]+/g, " ").replace(/\s+/g, " ").trim() + " ";
  const s = new Set();
  const has = (re) => re.test(n);
  const tri = has(/tricep/);
  const incline = has(/incline/);
  const decline = has(/decline/);

  /* BACK */
  if(has(/pull ?down|pull ?up|chin ?up|pullover|straight ?arm| lats? |lat pull|muscle ?up|chest to bar/)) s.add("back.lats");
  if(has(/ rows? |seated row|cable row|t bar|inverted row|meadows|pendlay|bent (over )?row|rhomboid|chest supported/)) s.add("back.midback");
  if(has(/shrug|upright row|rack pull|high pull|farmer|trap bar|carry/)) s.add("back.traps");
  if(has(/face pull|rear delt|reverse fly|reverse flye|reverse pec|bent over fly/)){ s.add("back.reardelt"); s.add("shoulders.reardelt"); }
  if(has(/deadlift|\brdl\b|romanian|good morning|back extension|hyperextension|superman|erector|clean pull|snatch pull/)) s.add("back.erectors");

  /* LEGS */
  if(has(/squat|leg press|leg extension|lunge|split squat|step ?up|sissy|wall sit|hack|pistol|thruster|wall ball|box jump/)) s.add("legs.quads");
  if(has(/adduct|inner thigh|copenhagen|cossack|sumo|wide stance/)) s.add("legs.adductors");
  if(has(/leg curl|hamstring|\brdl\b|romanian|good morning|nordic|glute ham|stiff ?leg|deadlift|pull ?through/)) s.add("legs.hams");
  if(has(/calf|calves|donkey raise|toe raise|jump rope|double under/)) s.add("legs.calves");

  /* GLUTES */
  if(has(/hip thrust|glute bridge|\bbridge\b|glute|squat|lunge|step ?up|deadlift|\brdl\b|romanian|thruster|good morning|pull ?through/)) s.add("glutes.glutemax");
  if(has(/kick ?back/) && !tri) s.add("glutes.glutemax");
  if(has(/abduct|clam ?shell|curtsy|monster walk|fire hydrant|side ?lying|lateral (band|walk|step)|banded walk/)) s.add("glutes.glutemed");

  /* CHEST */
  if(incline && has(/bench|press|fly|flye|chest|dumbbell|barbell/)) s.add("chest.upperchest");
  if((decline || has(/\bdips?\b/)) && !tri) s.add("chest.lowerchest");
  if(has(/bench press|chest press|push ?up|pec deck|chest fly|cable fly|\bflye?\b|floor press|db bench/) && !incline && !decline && !has(/shoulder|overhead/)) s.add("chest.midchest");

  /* SHOULDERS */
  if(has(/overhead press|shoulder press|military|arnold|push press|\bz press\b|z sit press|seesaw press|\bjerk\b|front raise|landmine press|\bohp\b|strict press|\bpress\b.*shoulder|handstand|snatch|overhead squat/)) s.add("shoulders.frontdelt");
  if(has(/lateral raise|side raise|upright row|lateral delt|\bhalo\b|\by raise\b/)) s.add("shoulders.sidedelt");

  /* ARMS */
  if(has(/curl/) && !has(/leg curl|hamstring|nordic|wrist curl|reverse curl/)) s.add("arms.biceps");
  if(has(/chin ?up/)) s.add("arms.biceps");
  if(tri || has(/pushdown|push down|skull|close ?grip bench|overhead extension|jm press|\bdips?\b|kick ?back/)) s.add("arms.triceps");
  if(has(/kick ?back/) && !tri) s.delete("arms.triceps");
  if(has(/wrist curl|reverse curl|hammer curl|farmer|\bgrip\b|dead ?hang|plate pinch|carry/)) s.add("arms.forearms");

  /* CORE */
  if(has(/crunch|sit ?up|leg raise|knee raise|toes to bar|\bv ?ups?\b|hollow|\babs?\b|\bttb\b|gh ?d/)) s.add("core.abs");
  if(has(/russian twist|side plank|wood ?chop|oblique|side bend|windmill|pallof|anti ?rotation|landmine twist/)) s.add("core.obliques");
  if(has(/plank|dead ?bug|roll ?out|ab wheel|hollow hold|\bl ?sit\b|bird ?dog|suitcase|farmer|front squat|zercher/)) s.add("core.deepcore");

  return Array.from(s);
}

// =================================================================
// MUSCLE EMPHASIS (v68) — how much each lift works each region.
// One rating per region per lift, on a 5-step scale:
//   5 main target · 4 primary · 3 strong secondary · 2 secondary · 1 light
// The tracker counts a set the way the research on training volume does
// ("fractional sets"): a full set for a muscle the lift trains directly
// (4-5), half a set for a muscle that assists (2-3), nothing for one that
// only steadies the body (1).
// Ratings are a guide from exercise anatomy and published EMG work, not a
// measurement of any one person. Where studies show no real difference
// (grip width on a lat pulldown), the ratings are the same on purpose.
// Sources, in order: the hand-rated table below (machines and the common
// lifts), then the exercise libraries' primary/secondary muscles, then the
// name resolver (unranked: it can say which regions, not how much).
// =================================================================
const _EM_KEY = { lats:"back.lats", mid:"back.midback", traps:"back.traps", erect:"back.erectors", rear:"shoulders.reardelt",
  quads:"legs.quads", add:"legs.adductors", hams:"legs.hams", calves:"legs.calves", gmax:"glutes.glutemax", gmed:"glutes.glutemed",
  upch:"chest.upperchest", mich:"chest.midchest", loch:"chest.lowerchest", fdelt:"shoulders.frontdelt", sdelt:"shoulders.sidedelt",
  bi:"arms.biceps", tri:"arms.triceps", fore:"arms.forearms", abs:"core.abs", obl:"core.obliques", deep:"core.deepcore" };
// first match wins, so the specific names sit above the general ones
const EMPH_RULES = [
  /* core */
  [/ab wheel|roll ?out/, "abs:5 deep:4 lats:2"],
  [/side plank/, "obl:5 deep:3 gmed:2"],
  [/plank|dead ?bug|hollow hold|bird ?dog/, "deep:5 abs:3 obl:2"],
  [/pallof|anti ?rotation/, "deep:5 obl:4"],
  [/russian twist|wood ?chop|rotary torso|torso rotation|oblique|side bend/, "obl:5 abs:2 deep:2"],
  [/hanging (leg|knee)|leg raise|knee raise|toes to bar|captain/, "abs:5 obl:2 deep:2 fore:2"],
  [/crunch|sit ?up| abs? (machine|curl)|abdominal/, "abs:5 obl:2"],
  [/farmer|suitcase carry|loaded carry/, "fore:5 traps:4 deep:3 obl:2"],
  /* legs and glutes */
  [/leg extension|knee extension/, "quads:5"],
  [/leg curl|hamstring curl|lying curl|seated curl machine/, "hams:5 calves:2"],
  [/glute ham|nordic/, "hams:5 gmax:2 calves:2 erect:2"],
  [/calf|calves|toe raise/, "calves:5"],
  [/abduct|clam ?shell|monster walk|fire hydrant/, "gmed:5 gmax:2"],
  [/adduct|copenhagen/, "add:5"],
  [/hip thrust|glute bridge| bridge /, "gmax:5 hams:3 quads:2 erect:1"],
  [/reverse hyper/, "gmax:5 hams:4 erect:4"],
  [/back extension|hyperextension/, "erect:5 gmax:4 hams:4"],
  [/pull ?through/, "gmax:5 hams:4 erect:2"],
  [/good morning/, "hams:5 erect:4 gmax:4"],
  [/(glute|cable|donkey|machine) kick ?back|donkey kick/, "gmax:5 hams:2"],
  [/leg press/, "quads:5 gmax:4 add:2 hams:2 calves:1"],
  [/sissy/, "quads:5"],
  [/hack squat|pendulum|belt squat/, "quads:5 gmax:3 add:2 hams:1"],
  [/lunge|split squat|bulgarian|step ?up/, "quads:5 gmax:4 add:2 hams:2 gmed:2 calves:1"],
  [/front squat|goblet|zercher/, "quads:5 gmax:3 erect:3 deep:3 add:2"],
  [/sumo squat|wide stance squat/, "quads:5 gmax:4 add:4 erect:2 hams:2"],
  [/smith.*squat/, "quads:5 gmax:4 add:3 hams:2 erect:1"],
  [/squat/, "quads:5 gmax:4 add:3 erect:3 hams:2 deep:2"],
  [/romanian| rdl |stiff ?leg/, "hams:5 gmax:4 erect:4 fore:2 traps:2 lats:1"],
  [/rack pull/, "erect:5 traps:4 gmax:4 hams:3 fore:3"],
  [/sumo deadlift/, "gmax:5 quads:4 add:4 erect:4 hams:3 traps:3 fore:3"],
  [/trap bar|hex bar/, "gmax:5 quads:4 erect:4 hams:3 traps:3 fore:3"],
  [/deadlift/, "gmax:5 erect:5 hams:4 quads:3 traps:3 fore:3 lats:2"],
  /* back */
  [/face pull/, "rear:5 mid:4 traps:2 bi:1"],
  [/reverse (pec|fly|flye)|rear delt|bent over (fly|flye|raise)/, "rear:5 mid:3 traps:2"],
  [/shrug/, "traps:5 fore:2 mid:1"],
  [/upright row/, "sdelt:5 traps:4 fdelt:2 bi:2 fore:1"],
  [/straight ?arm|pullover/, "lats:5 tri:2 rear:2 abs:1"],
  [/chin ?up/, "lats:5 bi:4 mid:3 rear:2 fore:2 deep:1"],
  [/pull ?up|chest to bar/, "lats:5 mid:3 bi:3 rear:2 fore:2 deep:1"],
  [/(reverse|underhand|supinated).*pull ?down|pull ?down.*(reverse|underhand|supinated)/, "lats:5 bi:4 mid:3 rear:2 fore:2"],
  [/pull ?down/, "lats:5 mid:3 bi:3 rear:2 fore:2"],
  [/high row/, "lats:5 mid:4 rear:3 bi:3 fore:2"],
  [/(t bar|landmine|bent ?over|barbell|pendlay|meadows) rows?/, "mid:5 lats:4 erect:3 rear:3 bi:3 traps:2 fore:2"],
  [/(dumbbell|db|single arm|one arm|kettlebell) rows?|rows?.*(single arm|one arm)/, "lats:5 mid:4 rear:3 bi:3 fore:2 obl:1"],
  [/inverted row|ring row|trx row/, "mid:5 lats:4 rear:3 bi:3 deep:2"],
  [/seated (cable )?rows?|cable rows?/, "mid:5 lats:4 rear:3 bi:3 fore:2 erect:2"],
  [/(machine|chest supported|iso|low|hammer strength|plate loaded) rows?| rows? machine/, "mid:5 lats:4 rear:3 bi:3 fore:2"],
  /* chest */
  [/close ?grip bench/, "tri:5 mich:4 fdelt:3"],
  [/incline.*(fly|flye)|low to high/, "upch:5 mich:3 fdelt:2"],
  [/decline.*(fly|flye)|high to low/, "loch:5 mich:3 fdelt:2"],
  [/pec deck|chest fly|cable fly|crossover| flye? | flyes? /, "mich:5 upch:2 loch:2 fdelt:2"],
  [/incline.*(press|bench)|(press|bench).*incline/, "upch:5 fdelt:4 mich:3 tri:3"],
  [/decline.*(press|bench)|(press|bench).*decline/, "loch:5 mich:4 tri:3 fdelt:2"],
  [/bench press|chest press|floor press|db bench|dumbbell bench| bench /, "mich:5 loch:3 tri:3 fdelt:3 upch:2"],
  [/push ?up/, "mich:5 tri:3 fdelt:3 loch:2 upch:2 deep:2"],
  [/(tricep|bench) dips?/, "tri:5 fdelt:2 loch:2"],
  [/ dips? /, "tri:5 loch:4 fdelt:3 mich:2"],
  /* shoulders */
  [/landmine press/, "fdelt:5 upch:3 tri:3 sdelt:2 deep:2"],
  [/shoulder press|overhead press|military|arnold| ohp |strict press|push press|z press/, "fdelt:5 sdelt:3 tri:3 traps:2 upch:1"],
  [/lateral raise|side raise|lateral delt/, "sdelt:5 fdelt:2 traps:2"],
  [/front raise/, "fdelt:5 sdelt:2 upch:2"],
  /* arms */
  [/wrist curl|wrist roller/, "fore:5"],
  [/reverse curl/, "fore:5 bi:3"],
  [/hammer curl/, "bi:4 fore:4"],
  [/tricep|pushdown|push down|skull|overhead extension|jm press/, "tri:5"],
  [/curl/, "bi:5 fore:2"],
];
const _EM_RULES = EMPH_RULES.map(([re, spec]) => { const lv = {}; spec.split(" ").forEach(t => { const [k, v] = t.split(":"); lv[_EM_KEY[k]] = +v; }); return [re, lv]; });
// library muscle names -> our regions. null = no region of ours (hip flexors, rotator cuff, neck).
const _EM_REPDB = { latissimus_dorsi:"back.lats", teres_major:"back.lats", rhomboids:"back.midback", erector_spinae:"back.erectors",
  posterior_deltoid:"shoulders.reardelt", anterior_deltoid:"shoulders.frontdelt", lateral_deltoid:"shoulders.sidedelt",
  biceps_brachii:"arms.biceps", brachialis:"arms.biceps", brachioradialis:"arms.forearms", forearm_flexors:"arms.forearms", forearm_extensors:"arms.forearms", triceps_brachii:"arms.triceps",
  rectus_abdominis:"core.abs", obliques:"core.obliques", transverse_abdominis:"core.deepcore",
  gluteus_maximus:"glutes.glutemax", gluteus_medius:"glutes.glutemed", gluteus_minimus:"glutes.glutemed", abductors:"glutes.glutemed",
  quadriceps:"legs.quads", hamstrings:"legs.hams", gastrocnemius:"legs.calves", soleus:"legs.calves", adductors:"legs.adductors" };
const _EM_EXDB = { lats:"back.lats", "middle back":"back.midback", "lower back":"back.erectors", biceps:"arms.biceps", triceps:"arms.triceps", forearms:"arms.forearms",
  abdominals:"core.abs", glutes:"glutes.glutemax", abductors:"glutes.glutemed", adductors:"legs.adductors", quadriceps:"legs.quads", hamstrings:"legs.hams", calves:"legs.calves" };
function _emRegion(muscle, n, table){
  if(table[muscle]) return table[muscle];
  if(muscle === "pectoralis_major" || muscle === "chest") return /incline|low to high/.test(n) ? "chest.upperchest" : /decline| dips? |high to low/.test(n) ? "chest.lowerchest" : "chest.midchest";
  if(muscle === "trapezius" || muscle === "traps") return /shrug|upright|carry|rack pull|high pull|clean|snatch|deadlift|farmer/.test(n) ? "back.traps" : "back.midback";
  if(muscle === "shoulders") return /row|pull|chin|rear|reverse|face/.test(n) ? "shoulders.reardelt" : /lateral|side|upright/.test(n) ? "shoulders.sidedelt" : "shoulders.frontdelt";
  return null;
}
const _emCache = {};
// -> { levels:{regionId:1..5}, src:"rated"|"library"|"name"|"none", ranked:boolean }
function emphasisForExercise(name){
  const raw = (name || "").toLowerCase().trim();
  if(_emCache[raw]) return _emCache[raw];
  const n = " " + raw.replace(/[-_\/,+()]+/g, " ").replace(/\s+/g, " ").trim() + " ";
  let out = null;
  if(raw && !/ rower | rowing | row erg | erg /.test(n)){
    for(const [re, lv] of _EM_RULES){ if(re.test(n)){ out = { levels: Object.assign({}, lv), src: "rated", ranked: true }; break; } }
  }
  if(!out && raw){
    const lib = [[typeof repdbGet === "function" ? repdbGet(raw) : null, _EM_REPDB], [typeof exdbGet === "function" ? exdbGet(raw) : null, _EM_EXDB]];
    for(const [x, table] of lib){
      if(!x || x.c === "stretching") continue;
      const lv = {}; let first = true;
      (x.p || []).forEach(m => { const r = _emRegion(m, n, table); if(r && !lv[r]){ lv[r] = first ? 5 : 4; first = false; } });
      (x.s || []).forEach(m => { const r = _emRegion(m, n, table); if(r && !lv[r]) lv[r] = 2; });
      if(Object.keys(lv).length){ out = { levels: lv, src: "library", ranked: true }; break; }
    }
  }
  if(!out){
    const lv = {}; let ids = []; try{ ids = subMusclesForExercise(name) || []; }catch(e){ ids = []; }
    ids.forEach(id => { if(id !== "back.reardelt") lv[id] = 4; });
    out = { levels: lv, src: ids.length ? "name" : "none", ranked: false };
  }
  // rear delts are listed under both back and shoulders in the coverage card
  if(out.levels["shoulders.reardelt"]) out.levels["back.reardelt"] = out.levels["shoulders.reardelt"];
  return (_emCache[raw] = out);
}
// how much of a set a region gets from one set of the lift
function emphCredit(level){ return level >= 4 ? 1 : level >= 2 ? 0.5 : 0; }
// { part: credit } — a part gets the largest credit among its regions, so one set never counts twice for "back"
function partCreditsForExercise(name){
  const lv = emphasisForExercise(name).levels, out = {};
  Object.keys(lv).forEach(id => { if(id === "back.reardelt") return; const p = id.split(".")[0], c = emphCredit(lv[id]); if(c > (out[p] || 0)) out[p] = c; });
  if(!Object.keys(out).length) (partsForExercise(name) || []).forEach(p => { out[p] = 1; });
  return out;
}
const _fmtSets = (x) => { const r = Math.round(x * 2) / 2; return r % 1 ? (Math.floor(r) ? Math.floor(r) + "½" : "½") : String(r); };
// "assisting" is drawn as stripes of the accent over the figure colour: reads in every theme, never grey
const _emHatch = (id, vb) => { const u = Math.max(6, Math.round((+String(vb).split(" ")[2] || 700) / 60)); return `<defs><pattern id="${id}" width="${u}" height="${u}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="${u}" height="${u}" fill="${TC.fig}"/><rect width="${u / 2}" height="${u}" fill="${TC.acc}"/></pattern></defs>`; };
const _emSwatch = () => `background:repeating-linear-gradient(45deg, ${TC.acc} 0 2.5px, ${TC.fig} 2.5px 5px)`;
const EMPH_WORD = { 5:"Main target", 4:"Primary", 3:"Secondary", 2:"Secondary", 1:"Light" };
// two small figures (front, back) with one lift's muscles filled by emphasis
function _emphFigure(levels){
  const sex = ((state.ui || {}).mmSex) || (profileSex() === "male" ? "male" : "female");
  const slugLv = {}; Object.keys(SLUG_REGIONS).forEach(slug => { const m = Math.max(0, ...SLUG_REGIONS[slug].map(r => levels[r] || 0)); if(m) slugLv[slug] = m; });
  if(slugLv.quadriceps) slugLv.knees = slugLv.quadriceps;
  return ["front", "back"].map(side => { const fig = window.BODYFIG && window.BODYFIG[sex] && window.BODYFIG[sex][side]; if(!fig) return "";
    const shapes = fig.p.map(([part, slug, ds]) => ds.map(d => { if(!part) return `<path class="mm-b ${slug === "hair" ? "mm-hair" : ""}" d="${d}"/>`;
      const l = slugLv[slug] || 0; return `<path class="mm-m" d="${d}" fill="${l >= 4 ? TC.acc : l >= 2 ? `url(#emH${side})` : TC.fig}"/>`; }).join("")).join("");
    return `<svg class="mm-svg em-fig" viewBox="${fig.vb}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${side} of body">${_emHatch("emH" + side, fig.vb)}<path class="mm-o" d="${fig.o}"/>${shapes}</svg>`; }).join("");
}
// the panel on a lift's page: every region the lift works, how much, and what a set counts for
function emphasisPanelHtml(name){
  const em = emphasisForExercise(name);
  const rows = Object.keys(em.levels).filter(id => id !== "back.reardelt").map(id => ({ id, level: em.levels[id], label: subLabel(id) })).sort((a, b) => b.level - a.level);
  if(!rows.length) return "";
  const cap = (t) => t.replace(/^./, c => c.toUpperCase());
  const bars = (l) => `<i class="em-bars" aria-hidden="true">${[1,2,3,4,5].map(k => `<u class="${k <= l ? "on" : ""}"></u>`).join("")}</i>`;
  const list = em.ranked
    ? rows.map(r => { const c = emphCredit(r.level); return `<div class="em-row"><b>${escape(cap(r.label))}</b>${bars(r.level)}<span>${EMPH_WORD[r.level]}</span><em>${c === 1 ? "1 set" : c ? "½ set" : "0"}</em></div>`; }).join("")
    : rows.map(r => `<div class="em-row"><b>${escape(cap(r.label))}</b><span>Worked</span><em>1 set</em></div>`).join("");
  const note = em.src === "rated" ? "Each set you log counts as 1 set for main and primary muscles, half a set for secondary, and nothing for light. A guide from exercise anatomy and muscle-activity studies, not a measurement of you."
    : em.src === "library" ? "Primary and secondary muscles come from the exercise library. Each set counts as 1 set for primary muscles and half a set for secondary."
    : "Worked out from the lift's name, so there is no ranking yet. Each set counts as 1 set for every muscle listed.";
  return `<div class="em-panel"><div class="lf-h">Muscles worked</div>
    <div class="em-body"><div class="em-figs">${_emphFigure(em.levels)}</div><div class="em-list">${list}</div></div>
    <div class="mm-legend em-legend"><span><i style="background:${TC.acc}"></i>Main and primary</span><span><i style="${_emSwatch()}"></i>Secondary</span></div>
    <p class="em-note">${note}</p></div>`;
}


// Every logged lift in a date range, resolved to regions.
// Returns { subs:{id:{sets,vol,names:Set}}, parts:{part:{sets,vol,subs:Set}}, vague:[names] }
function subCoverageForRange(startKey, endKey){
  const subs = {}, parts = {}, vague = [];
  Object.keys(state.days).forEach(k => {
    if(k < startKey || k > endKey) return;
    ((state.days[k] || {}).sessions || []).forEach(s => {
      if(s.type === "cardio") return;
      const nm = s.name || "";
      if(!nm) return;
      const sets = s.sets || 1;
      const vol  = (s.weight||0) * (s.reps||0) * sets;
      const lv   = emphasisForExercise(nm).levels;
      const ids  = Object.keys(lv).filter(id => emphCredit(lv[id]) > 0);
      const pc   = partCreditsForExercise(nm);
      if(!ids.length){
        // Not resolvable to a region — still credit the parent part if we can.
        if(!Object.keys(pc).length){ vague.push(nm); return; }
        Object.keys(pc).forEach(p => {
          if(!parts[p]) parts[p] = { sets:0, vol:0, subs:new Set(), unresolved:0 };
          parts[p].sets += sets; parts[p].vol += vol; parts[p].unresolved++;
        });
        return;
      }
      // v68: a set counts in full for a muscle trained directly, half for one that assists
      ids.forEach(id => {
        const p = id.split(".")[0], c = emphCredit(lv[id]);
        if(!subs[id]) subs[id] = { sets:0, direct:0, vol:0, names:new Set() };
        subs[id].sets += sets * c; subs[id].vol += vol * c; subs[id].names.add(nm);
        if(c === 1) subs[id].direct += sets;
        if(!parts[p]) parts[p] = { sets:0, vol:0, subs:new Set(), unresolved:0 };
        parts[p].subs.add(id);
      });
      Object.keys(pc).forEach(p => { if(parts[p]){ parts[p].sets += sets * pc[p]; parts[p].vol += vol * pc[p]; } });
    });
  });
  return { subs, parts, vague };
}

// Sunday-start week windows, newest first. n = how many weeks back.
function _weekWindows(n){
  const out = [];
  const thisStart = weekStart(new Date());
  for(let i = 0; i < n; i++){
    const s = new Date(thisStart); s.setDate(s.getDate() - i*7);
    const e = new Date(s); e.setDate(e.getDate() + 6);
    out.push({
      startKey: todayKey(s), endKey: todayKey(e),
      label: i === 0 ? "This week" : (i === 1 ? "Last week" : `${i} weeks ago`),
    });
  }
  return out;
}

// The headline feature: per body part, what got hit and what got skipped.
// Scope: "week" = current Sunday-start week, "month" = last 28 days.
function subMuscleGaps(scope){
  const weeks = _weekWindows(4);
  const win = scope === "month"
    ? { startKey: todayKey(new Date(Date.now() - 27*86400000)), endKey: todayKey(new Date()), label:"Last 4 weeks" }
    : weeks[0];
  const cov = subCoverageForRange(win.startKey, win.endKey);

  // "Last hit" per region over 90 days, so a gap can be dated.
  const lastHit = {};
  const start90 = todayKey(new Date(Date.now() - 89*86400000));
  Object.keys(state.days).sort().forEach(k => {
    if(k < start90) return;
    ((state.days[k] || {}).sessions || []).forEach(s => {
      if(s.type === "cardio") return;
      { const lv = emphasisForExercise(s.name || "").levels; Object.keys(lv).forEach(id => { if(emphCredit(lv[id]) === 1) lastHit[id] = k; }); }
    });
  });
  const daysAgo = (k) => k ? Math.round((new Date(todayKey()) - new Date(k)) / 86400000) : null;

  const report = [];
  Object.keys(SUB_MUSCLES).forEach(part => {
    const pInfo = cov.parts[part];
    if(!pInfo || pInfo.sets === 0) return;             // part not trained in window — not a "gap", just a rest
    const all = SUB_MUSCLES[part].map(r => part + "." + r[0]);
    const hit = all.filter(id => cov.subs[id] && cov.subs[id].direct > 0);   // v68: only direct work clears a gap
    const missing = all.filter(id => !hit.includes(id));
    report.push({
      part,
      sets: pInfo.sets,
      vol: pInfo.vol,
      unresolved: pInfo.unresolved || 0,
      hit: hit.map(id => ({ id, label: subLabel(id), sets: cov.subs[id].sets, names: Array.from(cov.subs[id].names) })),
      missing: missing.map(id => ({ id, label: subLabel(id), fix: SUB_FIX[id] || "", stale: daysAgo(lastHit[id]), assist: cov.subs[id] ? cov.subs[id].sets : 0 })),
    });
  });
  report.sort((a,b) => b.sets - a.sets);

  // Week-to-week: regions trained in an earlier week but dropped this week.
  const dropped = [];
  if(scope !== "month" && weeks.length > 1){
    const now  = subCoverageForRange(weeks[0].startKey, weeks[0].endKey);
    const back = subCoverageForRange(weeks[3].startKey, weeks[1].endKey);
    Object.keys(back.subs).forEach(id => {
      if(!back.subs[id].direct || (now.subs[id] && now.subs[id].direct)) return;
      const part = id.split(".")[0];
      if(!now.parts[part]) return;                     // whole part is resting — fine
      dropped.push({ id, label: subLabel(id), part, weeksSets: back.subs[id].sets, fix: SUB_FIX[id] || "", stale: daysAgo(lastHit[id]) });
    });
    dropped.sort((a,b) => b.weeksSets - a.weeksSets);
  }

  return { window: win, report, dropped, vague: Array.from(new Set(cov.vague)).slice(0, 6) };
}

function renderSubMuscles(){
  const host = document.getElementById("smList");
  if(!host) return;
  const scope = (state.ui && state.ui.smScope) || "week";
  const data = subMuscleGaps(scope);
  const meta = document.getElementById("smMeta");
  if(meta) meta.textContent = data.window.label;
  document.querySelectorAll("[data-smscope]").forEach(b => {
    b.classList.toggle("on", b.getAttribute("data-smscope") === scope);
  });

  if(!data.report.length){
    host.innerHTML = `<p class="wl-empty">No lifts logged ${scope === "month" ? "in the last 4 weeks" : "this week"} yet. Log a session with exercise names (Back Squat, Lat Pulldown…) and this breaks it down muscle by muscle.</p>`;
    return;
  }

  let html = `<div class="bp-lead">Every lift you logged, resolved down to the region it actually trains. A set counts in full for a muscle the lift trains directly and as half a set for one that assists, so a back day that skipped your lower back shows up as a gap.</div>`
    + data.report.map(r => {
    const chips = r.hit.map(h => `<span class="sm-chip on" title="${escape(h.names.join(", "))}">${escape(h.label)} <i>${_fmtSets(h.sets)}</i></span>`).join("")
      + r.missing.map(m => `<span class="sm-chip off">${escape(m.label)}</span>`).join("");
    const gaps = r.missing.length
      ? `<div class="sm-gap"><b>Missing:</b> ${r.missing.map(m =>
          `${escape(m.label)}${m.assist ? ` <i>(no direct work, ${_fmtSets(m.assist)} sets as a helper)</i>` : m.stale != null ? ` <i>(${m.stale}d ago)</i>` : ` <i>(never logged)</i>`}`).join(", ")}
          <div class="sm-fix">Fix it: ${r.missing.slice(0,2).map(m => escape(m.fix)).filter(Boolean).join(" · ")}</div>
        </div>`
      : `<div class="sm-full">Full coverage — every region of ${r.part} got work.</div>`;
    return `<div class="sm-part">
      <div class="sm-head"><span class="sm-name">${escape(r.part)}</span><span class="sm-sets">${_fmtSets(r.sets)} sets</span></div>
      <div class="sm-chips">${chips}</div>
      ${gaps}
    </div>`;
  }).join("");

  if(data.dropped.length){
    html += `<div class="sm-part sm-drop">
      <div class="sm-head"><span class="sm-name">Dropped this week</span><span class="sm-sets">vs last 3 weeks</span></div>
      <div class="sm-gap">${data.dropped.slice(0,5).map(d =>
        `<div>${escape(d.label)} — trained ${_fmtSets(d.weeksSets)} sets in the last 3 weeks, nothing this week. <i>${escape(d.fix)}</i></div>`).join("")}</div>
    </div>`;
  }
  if(data.vague.length){
    html += `<p class="sm-foot">Couldn't tell which muscles these hit: ${data.vague.map(escape).join(", ")}. Log the movement name (e.g. "Lat Pulldown") instead of just the day name and they'll count.</p>`;
  }
  host.innerHTML = html;
}

// ---------- (b) FOOD QUALITY ----------
// Macros answer "how much". These answer "what kind" — the question the
// user actually asked: gluten, processed vs real food, fat quality, dairy.
// Name-based, deliberately conservative: unknown stays unknown.
const FQ_GLUTEN = /bread|bagel|baguette|biscuit|bun\b|roll\b|toast|sandwich|sub\b|wrap|tortilla|pita|naan|flatbread|cracker|pretzel|crouton|breaded|panko|batter|flour|pasta|noodle|spaghetti|penne|macaroni|lasagna|ramen|udon|couscous|orzo|farro|barley|\brye\b|wheat|seitan|cereal|granola|muesli|pancake|waffle|french toast|crepe|muffin|croissant|donut|doughnut|pastry|danish|cake|cupcake|brownie|cookie|pie\b|pizza|calzone|dumpling|gyoza|wonton|burrito|quesadilla|taco shell|beer\b|stout|ale\b|malt|soy sauce|teriyaki|hoisin|gravy|breadstick|stuffing|pop ?tart|graham/i;
const FQ_DAIRY  = /milk|cheese|yogurt|yoghurt|butter|cream|whey|casein|latte|cappuccino|ice cream|gelato|kefir|queso|ricotta|mozzarella|cheddar|parmesan|feta|custard|half and half|frappu/i;
const FQ_ULTRA  = /candy|chocolate bar|chips|crisps|soda|cola|pepsi|coke\b|energy drink|monster|red bull|cookie|cake|cupcake|brownie|donut|doughnut|pastry|ice cream|cereal|granola bar|protein bar|snack bar|hot dog|sausage|bacon|salami|pepperoni|bologna|deli meat|lunch ?meat|nugget|fries|french fry|tater tot|onion ring|frozen (pizza|meal|dinner)|instant|packaged|fast food|mcdonald|burger king|wendy|taco bell|chick.?fil|dunkin|starbucks|pop ?tart|pretzel|cracker|ramen|mac and cheese|processed|american cheese|creamer|syrup|dressing|ketchup|bbq sauce|mayo|jam\b|jelly|pudding|jello|marshmallow|gummy|gummies|licorice|toaster|frosting|whipped topping|slushie|milkshake|frappu|nutella|cheez|dorito|cheeto|pringle|oreo|pop ?corn, microwave/i;
const FQ_WHOLE  = /\begg|chicken|turkey|beef|steak|pork|lamb|bison|salmon|tuna|cod\b|tilapia|halibut|shrimp|scallop|sardine|fish\b|tofu|tempeh|lentil|chickpea|black bean|kidney bean|pinto|edamame|\brice\b|quinoa|oat|potato|sweet potato|squash|broccoli|spinach|kale|lettuce|arugula|cabbage|cauliflower|carrot|celery|cucumber|tomato|pepper|onion|garlic|mushroom|zucchini|asparagus|brussels|green bean|pea\b|beet|avocado|apple|banana|berry|berries|orange|grape|melon|peach|pear|plum|mango|pineapple|kiwi|cherry|almond|walnut|pecan|cashew|pistachio|peanut|chia|flax|hemp seed|olive oil|coconut oil|water|greek yogurt, plain|cottage cheese/i;

// Fats worth separating — the user asked about "fat intake" as a quality
// question, not just grams.
const FQ_GOODFAT = /avocado|olive oil|salmon|sardine|tuna|mackerel|almond|walnut|pecan|cashew|pistachio|chia|flax|hemp seed|nut butter|almond butter|peanut butter|tahini|egg\b/i;
const FQ_SATFAT  = /butter|cream|bacon|sausage|cheese|ice cream|lard|coconut oil|ribeye|ground beef 8|whole milk|fried|deep fried/i;

function foodTags(item){
  const n = (item && item.name) || "";
  const gluten = FQ_GLUTEN.test(n);
  const dairy  = FQ_DAIRY.test(n);
  const ultra  = FQ_ULTRA.test(n);
  const whole  = !ultra && FQ_WHOLE.test(n);
  return {
    gluten, dairy,
    kind: ultra ? "ultra" : (whole ? "whole" : "mixed"),
    goodFat: FQ_GOODFAT.test(n),
    satFat: FQ_SATFAT.test(n),
  };
}

// Roll a day's diary up into quality numbers.
function dayFoodQuality(key){
  const day = dayObj(key);
  const o = { cal:0, glutenCal:0, glutenItems:0, dairyItems:0, ultraCal:0, wholeCal:0,
              mixedCal:0, items:0, fatG:0, goodFatCal:0, satFatCal:0 };
  ["breakfast","lunch","dinner","snacks"].forEach(m => {
    (day.meals[m] || []).forEach(it => {
      const cal = +it.cal || 0;
      const t = foodTags(it);
      o.cal += cal; o.items++;
      o.fatG += (+it.f || 0);
      if(t.gluten){ o.glutenCal += cal; o.glutenItems++; }
      if(t.dairy) o.dairyItems++;
      if(t.kind === "ultra") o.ultraCal += cal;
      else if(t.kind === "whole") o.wholeCal += cal;
      else o.mixedCal += cal;
      if(t.goodFat) o.goodFatCal += (+it.f || 0) * 9;
      if(t.satFat)  o.satFatCal  += (+it.f || 0) * 9;
    });
  });
  o.ultraPct = o.cal ? Math.round(o.ultraCal / o.cal * 100) : 0;
  o.wholePct = o.cal ? Math.round(o.wholeCal / o.cal * 100) : 0;
  o.fatPct   = o.cal ? Math.round((o.fatG * 9) / o.cal * 100) : 0;
  return o;
}

// Compare an outcome between two groups of days (the honest way to read
// "gluten days vs gluten-free days" — a mean split, not a correlation).
function _splitCompare(rows, predicate, valueKey){
  const a = rows.filter(r => predicate(r) && r[valueKey] != null).map(r => +r[valueKey]);
  const b = rows.filter(r => !predicate(r) && r[valueKey] != null).map(r => +r[valueKey]);
  if(a.length < 3 || b.length < 3) return null;
  const mean = (x) => x.reduce((m,v)=>m+v,0)/x.length;
  return { aN:a.length, bN:b.length, aAvg:mean(a), bAvg:mean(b), diff:mean(a)-mean(b) };
}

function foodQualityCorrelations(){
  const rows = _dailyRows(90).filter(r => r.cal > 0);
  const out = [];
  if(rows.length < 6) return out;
  const corr = (xKey, yKey, filterFn) => {
    const src = filterFn ? rows.filter(filterFn) : rows;
    const pairs = src.filter(r => r[xKey] != null && r[yKey] != null).map(r => [+r[xKey], +r[yKey]]);
    return { r: _pearson(pairs), n: pairs.length };
  };
  const push = (o) => { if(o) out.push(o); };

  // 1. GLUTEN — day-split against symptoms (the question she actually asked)
  const gDays = rows.filter(r => r.glutenItems > 0);
  if(gDays.length >= 3 && rows.length - gDays.length >= 3){
    const sym = _splitCompare(rows, r => r.glutenItems > 0, "symptoms");
    if(sym){
      const worse = sym.diff > 0.3, better = sym.diff < -0.3;
      push({
        tone: worse ? "watch" : "good",
        title: worse ? "Gluten days run with more symptoms"
             : (better ? "Gluten days aren't your symptom days" : "Gluten looks neutral for you"),
        body: `${sym.aAvg.toFixed(1)} symptoms on the ${sym.aN} days with gluten vs ${sym.bAvg.toFixed(1)} on ${sym.bN} without.`,
        action: worse ? "Try two clean weeks with gluten swapped out (rice, potato, corn tortilla) and check this card again."
                      : "No reason to cut gluten on this data. Keep logging.",
        n: rows.length, r: null, weight: Math.abs(sym.diff),
      });
    }
    const en = _splitCompare(rows, r => r.glutenItems > 0, "energy");
    if(en && Math.abs(en.diff) >= 0.4){
      push({
        tone: en.diff < 0 ? "watch" : "good",
        title: `Energy runs ${en.diff < 0 ? "lower" : "higher"} on gluten days`,
        body: `Average energy ${en.aAvg.toFixed(1)} with gluten vs ${en.bAvg.toFixed(1)} without (${en.aN} vs ${en.bN} days).`,
        action: en.diff < 0 ? "Move the gluten to a rest day and see if training-day energy lifts." : "",
        n: en.aN + en.bN, r: null, weight: Math.abs(en.diff),
      });
    }
  }

  // 2. PROCESSED vs REAL FOOD
  const upSym = corr("ultraPct", "symptoms");
  if(upSym.r !== null && Math.abs(upSym.r) >= 0.25){
    push({
      tone: upSym.r > 0 ? "watch" : "good",
      title: `Processed food ${upSym.r > 0 ? "lines up with more" : "lines up with fewer"} symptoms`,
      body: `${upSym.n} days compared — ${_strength(upSym.r)} link between the share of calories from packaged/processed food and symptom count.`,
      action: upSym.r > 0 ? "Swap one packaged item a day for a whole-food version. That's the whole change." : "",
      n: upSym.n, r: upSym.r, weight: Math.abs(upSym.r),
    });
  }
  const upEn = corr("ultraPct", "energy");
  if(upEn.r !== null && Math.abs(upEn.r) >= 0.25){
    push({
      tone: upEn.r < 0 ? "watch" : "good",
      title: `Processed food ${upEn.r < 0 ? "drags on" : "tracks with"} your energy`,
      body: `${upEn.n} days with both a diary and a check-in — ${_strength(upEn.r)} link.`,
      action: upEn.r < 0 ? "Your lowest-energy days are your most processed days. Front-load real food before 2pm." : "",
      n: upEn.n, r: upEn.r, weight: Math.abs(upEn.r),
    });
  }
  const wpVol = corr("wholePct", "vol", r => r.trained);
  if(wpVol.r !== null && Math.abs(wpVol.r) >= 0.25){
    push({
      tone: wpVol.r > 0 ? "good" : "watch",
      title: `Real food ${wpVol.r > 0 ? "shows up in" : "isn't showing in"} your training volume`,
      body: `${wpVol.n} training days — ${_strength(wpVol.r)} link between the whole-food share of your calories and how much you lifted.`,
      action: wpVol.r > 0 ? "Highest-volume days are your cleanest-eating days. Eat like that the day before a heavy session." : "",
      n: wpVol.n, r: wpVol.r, weight: Math.abs(wpVol.r),
    });
  }

  // 3. FAT INTAKE (as a share of calories, not raw grams)
  const fpEn = corr("fatPct", "energy");
  if(fpEn.r !== null && Math.abs(fpEn.r) >= 0.25){
    push({
      tone: fpEn.r > 0 ? "good" : "watch",
      title: `Higher-fat days feel ${fpEn.r > 0 ? "better" : "worse"}`,
      body: `${fpEn.n} days — ${_strength(fpEn.r)} link between the share of calories from fat and your energy rating.`,
      action: fpEn.r > 0 ? "You run well on fat. Don't cut it to hit a calorie number — cut refined carbs instead."
                         : "Try shifting ~20g of fat into protein or carbs on training days.",
      n: fpEn.n, r: fpEn.r, weight: Math.abs(fpEn.r),
    });
  }
  const fpSym = corr("fatPct", "symptoms");
  if(fpSym.r !== null && Math.abs(fpSym.r) >= 0.3){
    push({
      tone: fpSym.r > 0 ? "watch" : "good",
      title: `Fat share ${fpSym.r > 0 ? "lines up with more" : "lines up with fewer"} symptoms`,
      body: `${fpSym.n} days compared — ${_strength(fpSym.r)} link.`,
      action: fpSym.r > 0 ? "Check what kind of fat: fried and creamy days behave differently from avocado and salmon days." : "",
      n: fpSym.n, r: fpSym.r, weight: Math.abs(fpSym.r),
    });
  }

  // 4. DAIRY — same day-split treatment as gluten
  const dDays = rows.filter(r => r.dairyItems > 0);
  if(dDays.length >= 3 && rows.length - dDays.length >= 3){
    const sym = _splitCompare(rows, r => r.dairyItems > 0, "symptoms");
    if(sym && Math.abs(sym.diff) >= 0.3){
      push({
        tone: sym.diff > 0 ? "watch" : "good",
        title: `Dairy days run with ${sym.diff > 0 ? "more" : "fewer"} symptoms`,
        body: `${sym.aAvg.toFixed(1)} symptoms on the ${sym.aN} dairy days vs ${sym.bAvg.toFixed(1)} on ${sym.bN} without.`,
        action: sym.diff > 0 ? "Dairy is the easier elimination to test than gluten — swap to lactose-free for two weeks." : "",
        n: rows.length, r: null, weight: Math.abs(sym.diff),
      });
    }
  }

  // 5. SUGAR + FIBER (already tracked per item, estimated when missing)
  // Only trust fiber/sugar where the FOODS actually carried those numbers —
  // otherwise they are estimated from carbs and would just re-discover carbs.
  const realSug = rows.filter(r => r.items > 0 && r.knownSug / r.items >= 0.5);
  const realFib = rows.filter(r => r.items > 0 && r.knownFib / r.items >= 0.5);
  const corrOn = (src, xKey, yKey) => {
    const pairs = src.filter(r => r[xKey] != null && r[yKey] != null).map(r => [+r[xKey], +r[yKey]]);
    return { r: _pearson(pairs), n: pairs.length };
  };
  const sugSym = realSug.length >= 8 ? corrOn(realSug, "sugar", "symptoms") : { r:null, n:0 };
  if(sugSym.r !== null && Math.abs(sugSym.r) >= 0.3){
    push({
      tone: sugSym.r > 0 ? "watch" : "good",
      title: `Sugar ${sugSym.r > 0 ? "lines up with more" : "lines up with fewer"} symptoms`,
      body: `${sugSym.n} days where your foods carried real sugar numbers — ${_strength(sugSym.r)} link.`,
      action: sugSym.r > 0 ? "The cheapest cut is liquid sugar — drinks and creamers first." : "",
      n: sugSym.n, r: sugSym.r, weight: Math.abs(sugSym.r),
    });
  }
  const fibSym = realFib.length >= 8 ? corrOn(realFib, "fiber", "symptoms") : { r:null, n:0 };
  if(fibSym.r !== null && Math.abs(fibSym.r) >= 0.3){
    push({
      tone: fibSym.r < 0 ? "good" : "watch",
      title: `Fiber ${fibSym.r < 0 ? "lines up with fewer" : "lines up with more"} symptoms`,
      body: `${fibSym.n} days — ${_strength(fibSym.r)} link.`,
      action: fibSym.r < 0 ? "More fiber is doing real work for you. 30g/day is the target." : "Raise fiber slowly — a jump can cause the same symptoms it fixes.",
      n: fibSym.n, r: fibSym.r, weight: Math.abs(fibSym.r),
    });
  }

  return out.sort((a,b) => (b.weight || 0) - (a.weight || 0)).slice(0, 5);
}

function renderFoodQuality(){
  const host = document.getElementById("fqList");
  if(!host) return;
  const rows = _dailyRows(90).filter(r => r.cal > 0);
  const meta = document.getElementById("fqMeta");
  if(meta) meta.textContent = rows.length ? `${rows.length} logged days` : "—";
  if(!rows.length){
    host.innerHTML = `<p class="wl-empty">Log meals for a week and this breaks your food down by <b>kind</b>, not just calories — gluten, processed vs real food, fat share and dairy.</p>`;
    return;
  }

  // The composition picture always shows, even before correlations are possible.
  const last14 = rows.slice(-14);
  const avg = (f) => last14.reduce((a,r)=>a+f(r),0)/last14.length;
  const wholeP = Math.round(avg(r => r.wholePct));
  const ultraP = Math.round(avg(r => r.ultraPct));
  const mixedP = Math.max(0, 100 - wholeP - ultraP);
  const glutenDays = last14.filter(r => r.glutenItems > 0).length;
  const dairyDays  = last14.filter(r => r.dairyItems > 0).length;
  const fatP = Math.round(avg(r => r.fatPct));

  let html = `<div class="bp-lead">What you eat, not just how much — gluten, processed vs real food, fat share and dairy, checked against how you feel and train. Last ${Math.min(14, rows.length)} days.</div>
  <div class="fq-comp">
    <div class="fq-bar">
      <i class="fq-w" style="width:${wholeP}%"></i>
      <i class="fq-m" style="width:${mixedP}%"></i>
      <i class="fq-u" style="width:${ultraP}%"></i>
    </div>
    <div class="fq-key">
      <span><b class="fq-w"></b>Real food ${wholeP}%</span>
      <span><b class="fq-m"></b>Mixed ${mixedP}%</span>
      <span><b class="fq-u"></b>Processed ${ultraP}%</span>
    </div>
    <div class="fq-stats">
      <div><b>${glutenDays}<i>/${last14.length}</i></b><span>days with gluten</span></div>
      <div><b>${dairyDays}<i>/${last14.length}</i></b><span>days with dairy</span></div>
      <div><b>${fatP}<i>%</i></b><span>calories from fat</span></div>
    </div>
  </div>`;

  const items = foodQualityCorrelations();
  if(rows.length < 6){
    html += `<p class="wl-empty">${rows.length}/6 days — a few more and this starts telling you which of those actually affects how you feel and train.</p>`;
  } else if(!items.length){
    html += `<p class="wl-empty">Nothing in your food <i>kind</i> is moving your symptoms, energy or training yet. That's a real answer: on this data, gluten and processed food aren't your problem.</p>`;
  } else {
    html += items.map(it => `
      <div class="corr-card corr-${it.tone}">
        <div class="corr-title">${escape(it.title)}</div>
        <div class="corr-body">${escape(it.body)}</div>
        ${it.action ? `<div class="corr-act">${escape(it.action)}</div>` : ""}
        <div class="corr-meta">
          <span>${it.n} days</span>
          ${it.r != null ? `<span>r = ${it.r.toFixed(2)} · ${_strength(it.r)}</span>` : `<span>mean split</span>`}
        </div>
      </div>`).join("");
  }
  html += `<p class="corr-foot">Food kind is read from the item name. Foods it can't classify count as "mixed" rather than guessing.</p>`;
  host.innerHTML = html;
}

// ---------- (c) THE BIGGER PICTURE ----------
// Pairwise correlations answer "does X move Y". They can't answer
// "what does a good day actually look like for me". This does:
//   1. score every day on how it FELT (energy + mood - symptoms)
//   2. rank every input by how hard it pulls that score
//   3. profile the best third of days against the worst third
//   4. measure what happens when the habits STACK
const BP_FACTORS = [
  { key:"p",        label:"Protein",        unit:"g",  fmt:v => Math.round(v) + "g" },
  { key:"cal",      label:"Calories",       unit:"",   fmt:v => Math.round(v) },
  { key:"c",        label:"Carbs",          unit:"g",  fmt:v => Math.round(v) + "g" },
  { key:"fatPct",   label:"Fat share",      unit:"%",  fmt:v => Math.round(v) + "%" },
  { key:"water",    label:"Water",          unit:"oz", fmt:v => Math.round(v) + " " + unitVol() },
  { key:"sleep",    label:"Sleep",          unit:"h",  fmt:v => v.toFixed(1) + "h" },
  { key:"ultraPct", label:"Processed food", unit:"%",  fmt:v => Math.round(v) + "%" },
  { key:"wholePct", label:"Real food",      unit:"%",  fmt:v => Math.round(v) + "%" },
  { key:"fiber",    label:"Fiber",          unit:"g",  fmt:v => Math.round(v) + "g", measuredOnly:"knownFib" },
  { key:"sugar",    label:"Sugar",          unit:"g",  fmt:v => Math.round(v) + "g", measuredOnly:"knownSug" },
  { key:"vol",      label:"Training volume",unit:"",   fmt:v => Math.round(v).toLocaleString() },
  { key:"mins",     label:"Minutes trained",unit:"min",fmt:v => Math.round(v) + " min" },
];

// 0-100 "how the day felt". Needs a check-in — no check-in, no score.
function _dayFeelScore(r, useSymptoms){
  const parts = [];
  if(r.energy != null) parts.push(Math.max(0, Math.min(1, r.energy / 5)));
  if(r.mood   != null) parts.push(Math.max(0, Math.min(1, r.mood   / 5)));
  if(!parts.length) return null;
  if(useSymptoms) parts.push(Math.max(0, 1 - (r.symptoms || 0) / 4));
  return Math.round((parts.reduce((a,b)=>a+b,0) / parts.length) * 100);
}

function bigPicture(){
  const all = _dailyRows(90).filter(r => r.cal > 0 || r.trained);
  const useSymptoms = all.some(r => r.symptoms > 0);
  const rows = all.map(r => Object.assign({}, r, { score: _dayFeelScore(r, useSymptoms) }))
                  .filter(r => r.score != null);
  if(rows.length < 8) return { ready:false, n:rows.length, need:8 };

  // 1. Rank the drivers.
  const drivers = [];
  BP_FACTORS.forEach(f => {
    const pairs = rows.filter(r => r[f.key] != null && !(f.key === "sleep" && !r.sleep)
                        && !(f.measuredOnly && !(r.items > 0 && r[f.measuredOnly] / r.items >= 0.5)))
                      .map(r => [+r[f.key], r.score]);
    if(pairs.length < 6) return;
    const r = _pearson(pairs);
    if(r === null || Math.abs(r) < 0.2) return;
    drivers.push({ key:f.key, label:f.label, r, n:pairs.length, fmt:f.fmt });
  });
  drivers.sort((a,b) => Math.abs(b.r) - Math.abs(a.r));

  // 2. Best third vs worst third — what those days actually looked like.
  const sorted = rows.slice().sort((a,b) => b.score - a.score);
  const cut = Math.max(3, Math.floor(rows.length / 3));
  const top = sorted.slice(0, cut), bot = sorted.slice(-cut);
  const meanOf = (set, key) => {
    const v = set.filter(r => r[key] != null).map(r => +r[key]);
    return v.length ? v.reduce((a,b)=>a+b,0)/v.length : null;
  };
  const deltas = [];
  BP_FACTORS.forEach(f => {
    if(f.measuredOnly) return;                           // estimated values don't belong in a profile
    const a = meanOf(top, f.key), b = meanOf(bot, f.key);
    if(a === null || b === null) return;
    if(a === 0 && b === 0) return;
    const base = Math.max(Math.abs(a), Math.abs(b));
    const relDiff = base ? (a - b) / base : 0;
    if(Math.abs(relDiff) < 0.12) return;                 // too small to be worth a sentence
    deltas.push({ key:f.key, label:f.label, best:a, worst:b, relDiff, fmt:f.fmt });
  });
  deltas.sort((a,b) => Math.abs(b.relDiff) - Math.abs(a.relDiff));

  // 3. The stack: how many of the core habits were true that day.
  const g = state.goals || {};
  const habits = [
    { id:"protein", label:`Protein ≥ ${Math.round((g.protein||0)*0.9)}g`, test:r => g.protein ? r.p >= g.protein*0.9 : null },
    { id:"sleep",   label:"Sleep ≥ 7h",                                   test:r => r.sleep != null ? r.sleep >= 7 : null },
    { id:"water",   label:`Water ≥ ${g.water||64} ${unitVol()}`,          test:r => r.water != null ? r.water >= (g.water||64) : null },
    { id:"clean",   label:"Processed ≤ 25% of calories",                  test:r => r.cal > 0 ? r.ultraPct <= 25 : null },
    { id:"train",   label:"Trained",                                      test:r => !!r.trained },
  ];
  const scored = rows.map(r => {
    let met = 0, known = 0;
    habits.forEach(h => { const v = h.test(r); if(v === null) return; known++; if(v) met++; });
    return { score:r.score, met, known };
  }).filter(r => r.known >= 3);
  const buckets = [
    { label:"0–1 habits", min:0, max:1, scores:[] },
    { label:"2 habits",   min:2, max:2, scores:[] },
    { label:"3 habits",   min:3, max:3, scores:[] },
    { label:"4–5 habits", min:4, max:9, scores:[] },
  ];
  scored.forEach(r => {
    const b = buckets.find(b => r.met >= b.min && r.met <= b.max);
    if(b) b.scores.push(r.score);
  });
  const stack = buckets.filter(b => b.scores.length >= 2).map(b => ({
    label: b.label, n: b.scores.length,
    avg: Math.round(b.scores.reduce((a,c)=>a+c,0) / b.scores.length),
  }));

  // Per-habit lift: score with vs without, so she can see which one earns its place.
  const perHabit = habits.map(h => {
    const withH = rows.filter(r => h.test(r) === true).map(r => r.score);
    const without = rows.filter(r => h.test(r) === false).map(r => r.score);
    if(withH.length < 3 || without.length < 3) return null;
    const m = (x) => x.reduce((a,b)=>a+b,0)/x.length;
    return { label:h.label, lift: Math.round(m(withH) - m(without)), withN:withH.length, withoutN:without.length };
  }).filter(Boolean).sort((a,b) => b.lift - a.lift);

  return {
    ready:true, n:rows.length, useSymptoms,
    avgScore: Math.round(rows.reduce((a,r)=>a+r.score,0)/rows.length),
    drivers, deltas, stack, perHabit,
    bestAvg: Math.round(top.reduce((a,r)=>a+r.score,0)/top.length),
    worstAvg: Math.round(bot.reduce((a,r)=>a+r.score,0)/bot.length),
    cut,
  };
}

function renderBigPicture(){
  const host = document.getElementById("bigPicList");
  if(!host) return;
  const d = bigPicture();
  const meta = document.getElementById("bigPicMeta");
  if(meta) meta.textContent = d.ready ? `${d.n} scored days` : `${d.n}/${d.need || 8} days`;

  if(!d.ready){
    host.innerHTML = `<p class="wl-empty">This needs a daily <b>check-in</b> (energy + mood) alongside your food and training — that's the only way to score how a day actually went. ${d.n} of ${d.need || 8} so far. Tap <b>+ CHECK-IN</b> above; it takes three taps.</p>`;
    return;
  }

  let html = `<div class="bp-lead">Every day you checked in scores <b>0–100</b> on how it felt${d.useSymptoms ? " (energy, mood, symptoms)" : " (energy, mood)"}. Your average is <b>${d.avgScore}</b>. Here is what separates the good ones.</div>`;

  // The stack — the actual "bigger picture": habits compound.
  if(d.stack.length >= 2){
    const max = Math.max(...d.stack.map(s => s.avg), 1);
    const first = d.stack[0], last = d.stack[d.stack.length-1];
    html += `<div class="bp-block">
      <div class="bp-h">Habits stack</div>
      ${d.stack.map(s => `<div class="bp-row">
        <span class="bp-lbl">${escape(s.label)}</span>
        <span class="bp-bar"><i style="width:${Math.round(s.avg/max*100)}%"></i></span>
        <span class="bp-val">${s.avg}</span>
        <span class="bp-n">${s.n}d</span>
      </div>`).join("")}
      <div class="bp-note">${last.avg - first.avg > 5
        ? `Stacking them is worth <b>+${last.avg - first.avg} points</b> a day over doing one or none. No single habit does that on its own — that's the point.`
        : `On your data the habits aren't compounding much yet. Keep logging — this is the number to watch.`}</div>
    </div>`;
  }

  // Best vs worst day profile.
  if(d.deltas.length){
    html += `<div class="bp-block">
      <div class="bp-h">Your best ${d.cut} days vs your worst ${d.cut}</div>
      <div class="bp-cmp-head"><span></span><span>Best (${d.bestAvg})</span><span>Worst (${d.worstAvg})</span></div>
      ${d.deltas.slice(0,7).map(x => `<div class="bp-cmp">
        <span class="bp-lbl">${escape(x.label)}</span>
        <span class="bp-b">${escape(String(x.fmt(x.best)))}</span>
        <span class="bp-w">${escape(String(x.fmt(x.worst)))}</span>
      </div>`).join("")}
    </div>`;
  }

  // What pulls the score hardest.
  if(d.drivers.length){
    const max = Math.max(...d.drivers.map(x => Math.abs(x.r)));
    html += `<div class="bp-block">
      <div class="bp-h">What moves the score, strongest first</div>
      ${d.drivers.slice(0,6).map(x => `<div class="bp-row">
        <span class="bp-lbl">${escape(x.label)}</span>
        <span class="bp-bar ${x.r > 0 ? "pos" : "neg"}"><i style="width:${Math.round(Math.abs(x.r)/max*100)}%"></i></span>
        <span class="bp-val ${x.r > 0 ? "pos" : "neg"}">${x.r > 0 ? "+" : ""}${x.r.toFixed(2)}</span>
        <span class="bp-n">${x.n}d</span>
      </div>`).join("")}
    </div>`;
  } else {
    html += `<div class="bp-block"><div class="bp-note">No single input is pulling your score yet across ${d.n} days. That's a real result — keep logging and the ranking fills in.</div></div>`;
  }

  // Per-habit lift, with the one instruction that follows from it.
  if(d.perHabit.length){
    const best = d.perHabit[0];
    html += `<div class="bp-block">
      <div class="bp-h">What each habit is worth to you</div>
      ${d.perHabit.map(h => `<div class="bp-cmp">
        <span class="bp-lbl">${escape(h.label)}</span>
        <span class="bp-b ${h.lift >= 0 ? "" : "neg"}">${h.lift >= 0 ? "+" : ""}${h.lift} pts</span>
        <span class="bp-w">${h.withN}d vs ${h.withoutN}d</span>
      </div>`).join("")}
      ${best.lift > 3 ? `<div class="bp-note">If you only defend one thing this week, defend <b>${escape(best.label)}</b> — it's worth ${best.lift} points a day to you.</div>` : ""}
    </div>`;
  }

  html += `<p class="corr-foot">Every number here is from your own log. Patterns, not proof — but they are your patterns.</p>`;
  host.innerHTML = html;
}

// Week / 4-week toggle on the muscle-coverage card.
onReady(() => {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-smscope]");
    if(!b) return;
    if(!state.ui) state.ui = {};
    state.ui.smScope = b.getAttribute("data-smscope");
    save();
    renderSubMuscles();
  });
});


// =================================================================
// v21 — THE "WHY" LAYER
// She writes a one-line reason on a planned workout ("hungover, so
// cardio"). That line is the missing variable: it explains the days
// the numbers alone can't. This reads every why she has written,
// classifies it, and — the point — profiles what the DAY BEFORE
// looked like for her most common reason.
// =================================================================
const WHY_PRESETS = ["hungover","tired","sore","sick","period","no time","traveling","stressed","injured","feeling great"];

const WHY_MAP = [
  ["hungover", "Hungover",       /hung ?over|hangover|drank|drinking|too many|wine|tequila|vodka|beers?\b|booze|bar\b|party|cocktail/i],
  ["tired",    "Tired",          /tired|exhaust|no sleep|slept (bad|badly|like)|wiped|drained|fatigue|late night|up all night|zonked/i],
  ["sore",     "Sore",           /sore|doms|beat ?up|achy|wrecked from/i],
  ["sick",     "Sick",           /sick|cold\b|flu\b|fever|sinus|strep|covid|throat|congest|cough/i],
  ["injured",  "Injured",        /injur|tweak|hurt|strain|pulled|sprain|knee|shoulder pain|back pain|flare/i],
  ["period",   "Period / cycle", /period|cramp|pms\b|menstr|cycle day|time of the month/i],
  ["notime",   "No time",        /no time|busy|rushed|short on time|slammed|meetings?|packed|work ran|late for/i],
  ["travel",   "Traveling",      /travel|flight|airport|hotel|away|road trip|vacation|out of town/i],
  ["stress",   "Stressed",       /stress|anxious|anxiety|overwhelm|burn(ed|t)? out|mental|rough day|emotional/i],
  ["weather",  "Weather",        /weather|snow|storm|rain|ice\b|heat wave|too cold|too hot/i],
  ["good",     "Feeling good",   /feel(ing)? (great|good|amazing|strong)|energiz|fresh|pumped|fired up|ready/i],
  ["deload",   "Deload / easy",  /deload|easy day|recovery|light day|back off/i],
];

function whyTags(text){
  const t = String(text || "");
  if(!t.trim()) return [];
  const out = [];
  WHY_MAP.forEach(([id, label, re]) => { if(re.test(t)) out.push({ id, label }); });
  return out;
}

// Walk real dates back through the plan so a why can be tied to a day.
// Returns [{ date, why, tags, planned, trained, vol, mins, cardioOnly }]
function whyEntries(daysBack){
  const out = [];
  const plan = state.plan || {};
  const names = ["sun","mon","tue","wed","thu","fri","sat"];
  const today = new Date(); today.setHours(0,0,0,0);
  for(let i = daysBack; i >= 0; i--){
    const d = new Date(today.getTime() - i*86400000);
    const k = todayKey(d);
    const wk = weekKey(weekStart(d));
    const p = (plan[wk] || {})[names[d.getDay()]];
    if(!p) continue;
    const whys = [];
    if(p.why) whys.push({ why: p.why, planned: p.type });
    (p.extra || []).forEach(x => { if(x.why) whys.push({ why: x.why, planned: x.name }); });
    if(!whys.length) continue;
    const day = state.days[k] || {};
    const sessions = day.sessions || [];
    const vol = sessions.reduce((n,s) => n + (s.weight||0)*(s.reps||0)*(s.sets||1), 0);
    whys.forEach(w => out.push({
      date: k,
      why: w.why,
      planned: w.planned,
      tags: whyTags(w.why),
      trained: sessions.length > 0,
      vol,
      mins: sessions.reduce((n,s) => n + (s.durationMin||0), 0),
      cardioOnly: sessions.length > 0 && sessions.every(s => s.type === "cardio"),
      dow: d.getDay(),
    }));
  }
  return out;
}

// What did the day BEFORE a given set of dates look like? This is where
// a reason turns into a pattern she can act on.
function _nightBefore(dates){
  const rows = [];
  dates.forEach(k => {
    const d = new Date(k + "T12:00:00");
    d.setDate(d.getDate() - 1);
    const pk = todayKey(d);
    if(!state.days[pk]) return;
    const t = totalsDetailFor(pk);
    const q = dayFoodQuality(pk);
    const ci = (state.days[pk].checkin) || {};
    rows.push({
      cal: t.cal, ultraPct: q.ultraPct, water: state.days[pk].water || 0,
      sleep: ci.sleep != null ? +ci.sleep : null,
      // Alcohol rarely gets logged as a food, so read it from the diary text too.
      booze: ["breakfast","lunch","dinner","snacks"].some(m =>
        (state.days[pk].meals[m] || []).some(it => /wine|beer|vodka|tequila|whiskey|seltzer|cocktail|margarita|liquor|alcohol|prosecco|champagne/i.test(it.name || ""))),
    });
  });
  if(!rows.length) return null;
  const mean = (f) => {
    const v = rows.map(f).filter(x => x != null);
    return v.length ? v.reduce((a,b)=>a+b,0)/v.length : null;
  };
  return {
    n: rows.length,
    cal: mean(r => r.cal), ultraPct: mean(r => r.ultraPct),
    water: mean(r => r.water), sleep: mean(r => r.sleep),
    boozeNights: rows.filter(r => r.booze).length,
  };
}

// Baseline for comparison: every logged day that ISN'T in the given set.
function _baselineDays(excludeKeys){
  const ex = new Set(excludeKeys);
  const rows = _dailyRows(90).filter(r => !ex.has(r.key) && r.cal > 0);
  if(rows.length < 3) return null;
  const mean = (f) => {
    const v = rows.map(f).filter(x => x != null);
    return v.length ? v.reduce((a,b)=>a+b,0)/v.length : null;
  };
  return { n: rows.length, cal: mean(r => r.cal), ultraPct: mean(r => r.ultraPct),
           water: mean(r => r.water), sleep: mean(r => r.sleep),
           vol: mean(r => r.trained ? r.vol : null) };
}

function whyAnalysis(){
  const entries = whyEntries(90);
  if(!entries.length) return { ready:false, n:0 };

  // Tally by reason
  const counts = {};
  entries.forEach(e => e.tags.forEach(t => {
    if(!counts[t.id]) counts[t.id] = { id:t.id, label:t.label, n:0, dates:[], trained:0, cardioOnly:0, vols:[] };
    const c = counts[t.id];
    c.n++; c.dates.push(e.date);
    if(e.trained) c.trained++;
    if(e.cardioOnly) c.cardioOnly++;
    if(e.trained && e.vol > 0) c.vols.push(e.vol);
  }));
  const untagged = entries.filter(e => !e.tags.length).length;
  const ranked = Object.values(counts).sort((a,b) => b.n - a.n);

  // Deep-dive the most frequent reason (needs at least 3 to say anything)
  let top = null;
  if(ranked.length && ranked[0].n >= 3){
    const r = ranked[0];
    const before = _nightBefore(r.dates);
    const base = _baselineDays(r.dates);
    const dows = {};
    entries.filter(e => e.tags.some(t => t.id === r.id)).forEach(e => { dows[e.dow] = (dows[e.dow]||0)+1; });
    const topDow = Object.entries(dows).sort((a,b)=>b[1]-a[1])[0];
    const avgVol = r.vols.length ? r.vols.reduce((a,b)=>a+b,0)/r.vols.length : null;
    top = {
      id:r.id, label:r.label, n:r.n, trained:r.trained, cardioOnly:r.cardioOnly,
      before, base, avgVol,
      dowName: topDow ? ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][topDow[0]] : null,
      dowCount: topDow ? topDow[1] : 0,
      volDelta: (avgVol != null && base && base.vol) ? Math.round((avgVol - base.vol) / base.vol * 100) : null,
    };
  }

  return { ready:true, n:entries.length, ranked, untagged, top, entries: entries.slice(-6).reverse() };
}

function renderWhy(){
  const host = document.getElementById("whyList");
  if(!host) return;
  const d = whyAnalysis();
  const meta = document.getElementById("whyMeta");
  if(meta) meta.textContent = d.ready ? `${d.n} logged` : "—";

  if(!d.ready){
    host.innerHTML = `<p class="wl-empty">When you change a planned workout, write one line of <b>why</b> in the day editor — "hungover, so cardio", "no time", "sore". Fitness &gt; tap a day &gt; EDIT DAY. Those lines are the variable the numbers can't see, and this card turns them into a pattern.</p>`;
    return;
  }

  const max = Math.max(1, ...d.ranked.map(r => r.n));
  let html = `<div class="bp-lead">The line you write when you swap a workout is the variable the numbers can't see. Read back over 90 days${d.untagged ? `, ${d.untagged} of them uncategorised (still counted below)` : ""}.</div>`;

  if(d.ranked.length){
    html += `<div class="bp-block">
      <div class="bp-h">Reasons, ranked</div>
      ${d.ranked.map(r => `<div class="bp-row">
        <span class="bp-lbl">${escape(r.label)}</span>
        <span class="bp-bar"><i style="width:${Math.round(r.n/max*100)}%"></i></span>
        <span class="bp-val">${r.n}×</span>
        <span class="bp-n">${r.trained}/${r.n} trained</span>
      </div>`).join("")}
    </div>`;
  }

  if(d.top){
    const t = d.top;
    const b = t.before, base = t.base;
    const lines = [];
    if(t.dowCount >= 2 && t.dowName) lines.push(`${t.dowCount} of ${t.n} landed on a ${t.dowName}.`);
    if(b && b.n >= 2){
      const bits = [];
      if(b.sleep != null && base && base.sleep != null)
        bits.push(`${b.sleep.toFixed(1)}h sleep the night before vs ${base.sleep.toFixed(1)}h normally`);
      if(b.ultraPct != null && base && base.ultraPct != null)
        bits.push(`${Math.round(b.ultraPct)}% processed calories vs ${Math.round(base.ultraPct)}%`);
      if(b.boozeNights > 0) bits.push(`alcohol logged on ${b.boozeNights} of those ${b.n} nights`);
      if(bits.length) lines.push(`Those days followed: ${bits.join(", ")}.`);
    }
    if(t.trained === t.n) lines.push(`You still trained every one of them — that's the part worth knowing.`);
    else if(t.trained > 0) lines.push(`You still trained on ${t.trained} of ${t.n}.`);
    else lines.push(`None of those days ended in a session.`);
    if(t.cardioOnly > 0) lines.push(`${t.cardioOnly} became cardio instead of a lift.`);
    if(t.volDelta != null) lines.push(`Volume on those days ran ${t.volDelta > 0 ? "+" : ""}${t.volDelta}% vs your normal training day.`);

    html += `<div class="bp-block why-top">
      <div class="bp-h">${escape(t.label)} — ${t.n}× in 90 days</div>
      <div class="bp-note">${lines.map(escape).join(" ")}</div>
      ${t.id === "hungover" && b && b.boozeNights > 0
        ? `<div class="corr-act">Your own log says this one is upstream of the gym, not at the gym. The lever is the night before.</div>`
        : ""}
      ${t.id === "tired" && b && b.sleep != null && base && base.sleep != null && b.sleep < base.sleep - 0.5
        ? `<div class="corr-act">Short nights are showing up as skipped lifts a day later. Guard the night before a heavy day.</div>`
        : ""}
      ${t.id === "notime"
        ? `<div class="corr-act">Time is the reason you swap most. A saved 30-minute version of your main lift days would take this off the table.</div>`
        : ""}
    </div>`;
  }

  if(d.entries.length){
    html += `<div class="bp-block">
      <div class="bp-h">Most recent</div>
      ${d.entries.map(e => `<div class="why-row">
        <span class="why-date">${new Date(e.date + "T12:00:00").toLocaleDateString(undefined,{month:"short",day:"numeric"})}</span>
        <span class="why-txt">${escape(e.why)}</span>
        <span class="why-plan">${escape(e.planned || "")}</span>
      </div>`).join("")}
    </div>`;
  }

  html += `<p class="corr-foot">Reasons are read from what you typed. Anything it can't categorise still counts and still shows here.</p>`;
  host.innerHTML = html;
}


// =================================================================
// GOAL DESIGNER
// The old calculator asked "lose / maintain / gain" and handed back a
// number. This asks what she actually wants — lean out to a body-fat
// target while holding muscle — and designs around three constraints
// she sets herself: a calorie FLOOR she won't go under, a rate she can
// live with, and protein high enough to defend lean mass in a deficit.
// Every output is editable before it's applied.
// =================================================================

// Katch-McArdle when body fat is known (it beats Mifflin once you have
// a real body-comp number), Mifflin-St Jeor when it isn't.
// Height in the units people actually think in. Nobody knows they are 66
// inches tall; they know they are 5'6". Renders ft + in for imperial, cm for
// metric, and reads back a single number of inches (or cm).
// ONE source for the body facts every calculator needs. The onboarding
// wizard wrote profile.heightIn / profile.ageYears; the Goal Designer and the
// macro calculator read profile.height / profile.birthYear — names that were
// never written. So after completing onboarding, both calculators still
// opened with height and age blank and she had to type them again.
function profileHeightIn(){
  const p = state.profile || {};
  if(p.heightIn) return +p.heightIn;
  if(p.height) return +p.height;                       // legacy key
  return null;
}
function profileAgeYears(){
  const p = state.profile || {};
  if(p.ageYears) return +p.ageYears;
  if(p.birthYear) return new Date().getFullYear() - +p.birthYear;   // legacy key
  return null;
}
function profileSex(){
  const sx = (state.profile || {}).sex || "";
  return (sx === "male" || sx === "m") ? "m" : "f";
}
// Anything the user types into a calculator flows BACK to the profile, so it
// is never asked for twice.
function rememberBodyFacts(o){
  if(!state.profile) state.profile = {};
  if(o.heightIn) state.profile.heightIn = Math.round(+o.heightIn * 10) / 10;
  if(o.ageYears) state.profile.ageYears = Math.round(+o.ageYears);
  if(o.sex) state.profile.sex = o.sex === "m" ? "male" : "female";
  save();
}

function heightFieldHtml(idBase, valueIn){
  const metric = state.profile.units === "metric";
  if(metric){
    const cm = valueIn ? Math.round(valueIn * 2.54) : "";
    return `<label class="span-2"><span>Height</span>
      <input id="${idBase}Cm" type="number" min="100" max="230" step="any" inputmode="decimal"
        value="${cm}" placeholder="cm"></label>`;
  }
  const ft = valueIn ? Math.floor(valueIn / 12) : "";
  const inch = valueIn ? Math.round(valueIn % 12) : "";
  return `<label class="span-2"><span>Height</span>
    <span class="ht-row">
      <span class="ht-unit"><input id="${idBase}Ft" type="number" min="3" max="8" step="1" inputmode="numeric" value="${ft}" placeholder="5"><i>ft</i></span>
      <span class="ht-unit"><input id="${idBase}In" type="number" min="0" max="11" step="1" inputmode="numeric" value="${inch}" placeholder="6"><i>in</i></span>
    </span></label>`;
}
// Returns height in INCHES (imperial) or CM (metric) — same unit the rest of
// the maths already expects from the old single field.
function readHeightField(idBase){
  const metric = state.profile.units === "metric";
  const num = (id) => { const el = document.getElementById(id); if(!el) return null;
    const v = parseFloat(el.value); return isNaN(v) ? null : v; };
  if(metric){ const cm = num(idBase + "Cm"); return cm; }
  const ft = num(idBase + "Ft"), inch = num(idBase + "In");
  if(ft == null && inch == null) return null;
  return (ft || 0) * 12 + (inch || 0);
}

function _bmrFor(weightLb, bfPct, sex, ageYears, heightIn){
  const kg = weightLb * 0.4536;
  if(bfPct != null && bfPct > 3 && bfPct < 60){
    const leanKg = kg * (1 - bfPct/100);
    return { bmr: Math.round(370 + 21.6 * leanKg), formula: "Katch-McArdle (uses your body fat %)" };
  }
  const cm = (heightIn || 66) * 2.54;
  const age = ageYears || 35;
  return {
    bmr: Math.round(10*kg + 6.25*cm - 5*age + (sex === "m" ? 5 : -161)),
    formula: "Mifflin-St Jeor (no body fat % logged yet)",
  };
}

// Activity multiplier from training days rather than a vague dropdown.
function _activityFor(days, lifts){
  const d = Math.max(0, Math.min(7, days || 0));
  const base = 1.2 + d * 0.055;
  return Math.round((base + (lifts ? 0.03 : 0)) * 1000) / 1000;
}

// The plan itself. Returns every intermediate number so the UI can show
// its work instead of asking her to trust it.
function designGoalPlan(input){
  const {
    weightLb, bfPct, targetBfPct, targetWeightLb, mode,
    floorCal, days, lifts, ratePctPerWk, sex, ageYears, heightIn,
  } = input;

  const { bmr, formula } = _bmrFor(weightLb, bfPct, sex, ageYears, heightIn);
  const act  = _activityFor(days, lifts);
  const tdee = Math.round(bmr * act);

  const lean = bfPct != null ? Math.round(weightLb * (1 - bfPct/100) * 10) / 10 : null;
  const fatMass = lean != null ? Math.round((weightLb - lean) * 10) / 10 : null;

  // Where she's going. A body-fat target is the honest one — it holds
  // lean mass constant and solves for the weight that implies.
  let goalWeight = targetWeightLb || null;
  let goalFat = null;
  if(targetBfPct != null && lean != null){
    goalWeight = Math.round((lean / (1 - targetBfPct/100)) * 10) / 10;
    goalFat = Math.round((goalWeight - lean) * 10) / 10;
  }
  const toLose = goalWeight != null ? Math.round((weightLb - goalWeight) * 10) / 10 : null;

  // Rate: a share of bodyweight per week, capped at 1% (above that you
  // start paying in muscle, which is the whole thing she's avoiding).
  let ratePct = Math.min(1.0, Math.max(0.15, ratePctPerWk || 0.6));

  // A DEADLINE sets the rate, not the dropdown. The evidence-backed ceiling
  // for holding muscle is ~1% of bodyweight a week (Helms 2014; Garthe 2011
  // found 0.7%/wk gained lean mass while 1.4%/wk did not), so if her date
  // demands more than that we say so instead of quietly designing it.
  let deadline = null;
  if(input.byDate){
    const target = new Date(input.byDate + "T12:00:00");
    const today0 = new Date(); today0.setHours(0,0,0,0);
    const weeksLeft = Math.max(0.5, (target - today0) / (7 * 86400000));
    deadline = { date: input.byDate, weeksLeft: Math.round(weeksLeft * 10) / 10 };
  }

  const wantedLbWk = Math.round(weightLb * ratePct / 100 * 100) / 100;

  if(deadline && toLose != null && toLose > 0){
    const needLbWk = toLose / deadline.weeksLeft;
    const needPct = (needLbWk / weightLb) * 100;
    deadline.needLbWk = Math.round(needLbWk * 100) / 100;
    deadline.needPct = Math.round(needPct * 100) / 100;
    deadline.realistic = needPct <= 1.0;
    deadline.safeWeeks = Math.ceil(toLose / (weightLb * 0.0085));   // at 0.85%/wk
    // Use the deadline's rate when it's inside the safe band, otherwise
    // design the safe one and tell her the honest date.
    ratePct = Math.min(1.0, Math.max(0.15, needPct));
  }

  let dailyDelta = 0;
  // The pace selector used to do NOTHING outside "lose" mode — recomp was
  // hard-coded to -8% and build to +10%, so picking "faster" changed no
  // number on screen. Every mode now scales with it.
  const paceScale = ratePct / 0.6;                       // 0.6%/wk is the middle option
  const lbWk = Math.round(weightLb * ratePct / 100 * 100) / 100;
  if(mode === "lose")        dailyDelta = -Math.round(lbWk * 3500 / 7);
  else if(mode === "recomp") dailyDelta = -Math.round(tdee * 0.08 * paceScale);
  else if(mode === "build")  dailyDelta =  Math.round(tdee * 0.10 * paceScale);
  else                       dailyDelta = 0;

  // The floor is hers, not the formula's.
  const floor = floorCal || 1400;
  let cal = tdee + dailyDelta;
  let floored = false, manual = false;
  if(input.targetCal && input.targetCal > 0){
    // She told it what she wants to eat. That wins over the estimate — the
    // multiplier is a guess, her experience of her own body is not.
    cal = Math.round(input.targetCal);
    manual = true;
  }
  if(!manual && dailyDelta < 0 && cal < floor){ cal = floor; floored = true; }
  // Never DESIGN a deficit steeper than 25% of maintenance. If she sets the
  // number herself we don't override it — we flag it instead.
  const maxDeficit = Math.round(tdee * 0.75);
  let capped = false;
  if(!manual && dailyDelta < 0 && cal < maxDeficit){ cal = maxDeficit; capped = true; }
  if(!manual) cal = Math.round(cal / 10) * 10;

  const actualDelta = cal - tdee;
  const actualLbWk = Math.round(Math.abs(actualDelta) * 7 / 3500 * 100) / 100;
  const weeks = (toLose != null && actualLbWk > 0.05 && actualDelta < 0)
    ? Math.ceil(toLose / actualLbWk) : null;

  // PROTEIN. Lean mass alone produced numbers that were far too low for a
  // lighter person — 95lb of lean mass gave 109g, which at 1870 kcal is 23%
  // of calories with carbs mopping up 56%. Backwards for a lean-out goal.
  // Take the HIGHEST of three floors and cap the top.
  const leanBase = lean != null ? lean : weightLb * 0.75;
  let gPerLbLean = 1.0;
  if(actualDelta < 0 && lifts) gPerLbLean = 1.15;      // deficit + lifting = the highest need
  else if(actualDelta < 0)     gPerLbLean = 1.05;
  // Deficit + lifting is the highest protein need there is: the accepted
  // range is 1.0-1.2g per lb of BODYWEIGHT, not 0.8.
  // ...but per-bodyweight overshoots when body fat is high — you don't need
  // to feed fat mass. Use goal weight as the base when it's lower.
  const bwBase = (goalWeight && goalWeight < weightLb) ? goalWeight : weightLb;
  const gPerLbBw = (actualDelta < 0 && lifts) ? 1.0 : (actualDelta < 0 ? 0.85 : 0.8);
  // Macro style — she can ask for higher protein / lower carb outright
  // instead of hand-editing the result every time.
  const STYLES = {
    balanced:    { pMin:0.30, cMax:0.50, fMin:0.22 },
    highprotein: { pMin:0.35, cMax:0.35, fMin:0.25 },
    lowercarb:   { pMin:0.35, cMax:0.25, fMin:0.35 },
    morecarb:    { pMin:0.28, cMax:0.55, fMin:0.20 },
  };
  const style = STYLES[input.macroStyle] || STYLES.balanced;
  const pctFloor = (mode === "build") ? Math.min(style.pMin, 0.28) : style.pMin;
  let protein = Math.round(Math.max(
    leanBase * gPerLbLean,                             // per lb of lean mass
    bwBase * gPerLbBw,                                 // per lb of (goal) bodyweight
    (cal * pctFloor) / 4                               // never a low-protein diet
  ));
  protein = Math.min(protein, Math.round(cal * 0.45 / 4), Math.round(leanBase * 1.6));

  // FAT: a gram floor for hormones AND a share floor, whichever is higher.
  let fat = Math.round(Math.max(weightLb * 0.35, (cal * style.fMin) / 9));

  // CARBS get what's left, but they are NOT an unlimited dump bucket.
  let carbs = Math.round((cal - protein*4 - fat*9) / 4);
  const carbCap = Math.round((cal * style.cMax) / 4);
  if(carbs > carbCap){
    const spare = (carbs - carbCap) * 4;
    const pRoom = Math.round(cal * 0.45 / 4) - protein;
    const addP = Math.min(Math.round(spare / 4), Math.max(0, pRoom));
    protein += addP;
    fat = Math.round((cal - protein*4 - carbCap*4) / 9);
    carbs = carbCap;
  }
  if(carbs < 60){                                       // squeeze fat first, then protein
    fat = Math.max(Math.round(weightLb * 0.28), Math.round((cal - protein*4 - 60*4) / 9));
    carbs = Math.round((cal - protein*4 - fat*9) / 4);
  }
  if(carbs < 40){
    protein = Math.round((cal - fat*9 - 40*4) / 4);
    carbs = Math.round((cal - protein*4 - fat*9) / 4);
  }
  carbs = Math.max(0, carbs);
  fat = Math.max(0, fat);

  const notes = [];
  if(deadline && deadline.needPct != null){
    if(deadline.realistic){
      notes.push(`To be there by ${new Date(deadline.date + "T12:00:00").toLocaleDateString(undefined,{month:"long",day:"numeric",year:"numeric"})} you need ${deadline.needLbWk} ${unit()}/week — that's ${deadline.needPct}% of bodyweight, inside the 0.5–1% band that holds muscle. The plan below is set to that pace.`);
    } else {
      notes.push(`Your date needs ${deadline.needLbWk} ${unit()}/week (${deadline.needPct}% of bodyweight). Above 1%/week you start losing muscle with the fat — in one trial, 0.7%/week gained lean mass while 1.4%/week didn't. Designed at the fastest safe pace instead: realistically about ${deadline.safeWeeks} weeks.`);
    }
  }
  if(manual){
    const impliedLb = Math.round(Math.abs(cal - tdee) * 7 / 3500 * 100) / 100;
    notes.push(cal < tdee
      ? `You set ${cal} yourself. Against an estimated maintenance of ${tdee} that's a ${tdee - cal} deficit — about ${impliedLb} ${unit()} a week.`
      : `You set ${cal} yourself. That's ${cal - tdee > 0 ? "above" : "at"} the estimated maintenance of ${tdee}.`);
    if(cal < tdee * 0.7) notes.push(`That's a steep deficit. Watch your energy and lifts — if either falls off, add 100 kcal back.`);
    notes.push(`Maintenance is an estimate from a formula. Weigh in consistently and the app will correct it from what your weight actually does.`);
  }
  if(floored) notes.push(`Your ${floor} kcal floor is holding — the math wanted lower, so the timeline stretched instead of the food shrinking. That's the right trade.`);
  if(capped)  notes.push(`Capped at a 25% deficit. Steeper than that and you start paying in muscle.`);
  if(lean == null) notes.push(`No body fat % logged, so protein is set from total weight. Log an InBody or a body fat estimate and this gets sharper.`);
  if(mode === "recomp") notes.push(`Recomp runs a small deficit with protein high and lifting hard. The scale barely moves — body fat % and the mirror are the read, not weight.`);
  if(lifts && actualDelta < 0) notes.push(`${protein}g protein is ${gPerLbLean.toFixed(2)}g per lb of lean mass — that's the number that decides whether the weight you lose is fat or muscle.`);

  return {
    macroStyle: input.macroStyle || "balanced",
    bmr, formula, act, tdee, lean, fatMass,
    goalWeight, goalFat, toLose, weeks,
    cal, protein, carbs, fat,
    actualDelta, actualLbWk, ratePct, floored, capped, manual, notes, deadline,
    gPerLbLean,
    pctP: Math.round(protein*4 / cal * 100),
    pctC: Math.round(carbs*4 / cal * 100),
    pctF: Math.round(fat*9 / cal * 100),
  };
}

function _latestBodyFat(){
  const m = (state.measurements || []).slice().reverse().find(x => x.type === "bodyfat");
  return m ? +m.val : null;
}
function _latestWeight(){
  const w = (state.weights || [])[state.weights.length - 1];
  return w ? +w.val : (state.profile.weightLb || null);
}

function openGoalDesigner(){
  const w0  = _latestWeight() || 150;
  const bf0 = _latestBodyFat();
  const g   = state.goals || {};
  const saved = g.plan || {};
  const age = profileAgeYears() || "";

  openModal("Design my plan", `
    <p class="gd-intro">Four questions. It designs around your answers, shows its working, and lets you change any number before it saves.</p>

    <div class="gd-sec">
      <div class="gd-h"><i>1</i> Your goal</div>
      <div class="gd-modes">
        <button type="button" class="gd-mode ${(saved.mode||"lose")==="lose"?"on":""}" data-mode="lose">
          <b>Lose fat</b><span>Drop fat, keep the muscle you have</span></button>
        <button type="button" class="gd-mode ${saved.mode==="recomp"?"on":""}" data-mode="recomp">
          <b>Lean out</b><span>Build while slowly losing fat. The scale barely moves</span></button>
        <button type="button" class="gd-mode ${saved.mode==="build"?"on":""}" data-mode="build">
          <b>Build muscle</b><span>Eat a little over, accept some fat gain</span></button>
        <button type="button" class="gd-mode ${saved.mode==="maintain"?"on":""}" data-mode="maintain">
          <b>Maintain</b><span>Stay exactly where you are</span></button>
      </div>
    </div>

    <div class="gd-sec">
      <div class="gd-h"><i>2</i> Your numbers today</div>
      <div class="form-grid">
        <label><span>Sex</span>
          <select id="gdSex">
            <option value="f" ${profileSex() === "m" ? "" : "selected"}>Female</option>
            <option value="m" ${profileSex() === "m" ? "selected" : ""}>Male</option>
          </select></label>
        <label><span>Weight (${unit()})</span><input id="gdW" type="number" step="any" inputmode="decimal" value="${w0}"></label>
        <label><span>Body fat %<i class="gd-hint" data-explain="bf">?</i></span><input id="gdBF" type="number" step="0.1" inputmode="decimal" value="${bf0 != null ? bf0 : ""}" placeholder="from your InBody"></label>
        <label><span>Age</span><input id="gdAge" type="number" min="14" max="90" value="${age}"></label>
        ${heightFieldHtml("gdHt", profileHeightIn())}
      </div>
    </div>

    <div class="gd-sec">
      <div class="gd-h"><i>3</i> Your target</div>
      <div class="form-grid">
        <label><span>Goal body fat %<i class="gd-hint" data-explain="bf">?</i></span>
          <input id="gdTargetBF" type="number" step="any" inputmode="decimal" value="${saved.targetBf != null ? saved.targetBf : (bf0 != null ? Math.max(15, Math.round(bf0 - 5)) : "")}" placeholder="e.g. 24"></label>
        <label><span>Goal weight (${unit()})</span>
          <input id="gdTargetW" type="number" step="0.1" value="${saved.targetWeight || g.weight || ""}" placeholder="optional"></label>
      </div>
      <p class="gd-note">Fill in <b>either one</b>. Body fat % is the better target — it keeps your muscle in the maths and works out what weight that actually lands you at, which is usually higher than people expect.</p>
    </div>

    <div class="gd-sec">
      <div class="gd-h"><i>4</i> Your limits</div>
      <div class="form-grid">
        <label><span>Lowest calories you'll accept</span><input id="gdFloor" type="number" step="1" inputmode="numeric" value="${saved.floor || 1400}"></label>
        <label><span>Training days a week</span><input id="gdDays" type="number" min="0" max="7" inputmode="numeric" value="${saved.days != null ? saved.days : 4}"></label>
      </div>
      <label class="gd-check"><input type="checkbox" id="gdLifts" ${saved.lifts === false ? "" : "checked"}> I lift weights (raises your protein target)</label>
      <label><span>Split style</span>
        <select id="gdSplit">
          <option value="bodypart" ${(saved.splitStyle||"bodypart")==="bodypart"?"selected":""}>Body part — back+biceps, chest+triceps</option>
          <option value="classic" ${saved.splitStyle==="classic"?"selected":""}>Upper / lower / push / pull</option>
        </select></label>
      <label><span>Meals + snacks a day</span>
        <select id="gdMeals">
          ${[3,4,5,6].map(n => `<option value="${n}" ${String(saved.meals||4)===String(n)?"selected":""}>${n} — ${Math.min(3,n)} meal${Math.min(3,n)===1?"":"s"}${n>3?` + ${n-3} snack${n-3===1?"":"s"}`:""}</option>`).join("")}
        </select></label>
      <label class="span-2"><span>By when? <i class="gd-hint" data-explain="rate">?</i></span>
        <input id="gdByDate" type="date" value="${saved.byDate || ""}"></label>
      <label class="span-2"><span>Macro style</span>
        <select id="gdStyle">
          <option value="balanced" ${(saved.macroStyle||"balanced")==="balanced"?"selected":""}>Balanced — 30% protein</option>
          <option value="highprotein" ${saved.macroStyle==="highprotein"?"selected":""}>Higher protein, lower carb</option>
          <option value="lowercarb" ${saved.macroStyle==="lowercarb"?"selected":""}>Low carb</option>
          <option value="morecarb" ${saved.macroStyle==="morecarb"?"selected":""}>More carbs — high training volume</option>
        </select></label>
      <label class="span-2"><span>Calories — leave blank to let it work them out</span>
        <input id="gdTargetCal" type="number" step="1" inputmode="numeric"
          value="${saved.targetCal || ""}" placeholder="e.g. 1460 if you already know"></label>
      <label><span>How fast</span>
        <select id="gdRate">
          <option value="0.35" ${saved.ratePct==0.35?"selected":""}>Gentle — easiest to stick to</option>
          <option value="0.6" ${(saved.ratePct||0.6)==0.6?"selected":""}>Steady — best for holding muscle</option>
          <option value="0.85" ${saved.ratePct==0.85?"selected":""}>Faster — expect to feel it</option>
        </select>
      </label>
    </div>

    <div id="gdResult" class="gd-result hidden"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="gdBuild">Build my plan</button>
      <button class="btn btn-lime hidden" id="gdApply">Save as my goals</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    let mode = saved.mode || "lose";
    let plan = null;

    root.querySelectorAll(".gd-mode").forEach(b => b.addEventListener("click", () => {
      root.querySelectorAll(".gd-mode").forEach(x => x.classList.remove("on"));
      b.classList.add("on");
      mode = b.getAttribute("data-mode");
    }));
    root.querySelectorAll("[data-explain]").forEach(b =>
      b.addEventListener("click", () => openExplainer(b.getAttribute("data-explain"))));
    let _gdProgram = null, _gdInput = null;

    const num = (id) => { const v = parseFloat((document.getElementById(id)||{}).value); return isNaN(v) ? null : v; };

    document.getElementById("gdBuild").addEventListener("click", () => {
      const weightLb = num("gdW");
      if(!weightLb){ toast("Enter your weight", "pink"); return; }
      _gdInput = {
        weightLb,
        bfPct: num("gdBF"),
        targetBfPct: num("gdTargetBF"),
        targetWeightLb: num("gdTargetW"),
        mode,
        floorCal: num("gdFloor"),
        days: num("gdDays"),
        lifts: document.getElementById("gdLifts").checked,
        ratePctPerWk: parseFloat(document.getElementById("gdRate").value),
        targetCal: num("gdTargetCal"),
        byDate: (document.getElementById("gdByDate")||{}).value || null,
        macroStyle: (document.getElementById("gdStyle")||{}).value || "balanced",
        splitStyle: (document.getElementById("gdSplit")||{}).value || "bodypart",
        meals: num("gdMeals") || 4,
        sex: (document.getElementById("gdSex") || {}).value || "f",
        ageYears: num("gdAge"),
        heightIn: readHeightField("gdHt"),
      };
      rememberBodyFacts({ heightIn: _gdInput.heightIn, ageYears: _gdInput.ageYears, sex: _gdInput.sex });
      plan = designGoalPlan(_gdInput);
      _gdProgram = buildProgram({
        mode, days: num("gdDays"), lifts: document.getElementById("gdLifts").checked,
        dailyDelta: plan.actualDelta, protein: plan.protein, carbs: plan.carbs, fat: plan.fat,
        weightLb,
        splitStyle: (document.getElementById("gdSplit")||{}).value || "bodypart",
        meals: num("gdMeals") || 4,
      });
      const eta = plan.weeks
        ? new Date(Date.now() + plan.weeks*7*86400000).toLocaleDateString(undefined,{month:"long",year:"numeric"})
        : null;
      const res = document.getElementById("gdResult");
      res.classList.remove("hidden");
      res.innerHTML = `
        <div class="gd-h"><i>✓</i> Your plan</div>
        <div class="gd-grid">
          <div><span>BMR<i class="gd-hint" data-explain="bmr">?</i></span><b>${plan.bmr}</b><em>${escape(plan.formula)}</em></div>
          <div><span>Maintenance</span><b>${plan.tdee}</b><em>×${plan.act} for ${num("gdDays")||0} training days</em></div>
          <div class="gd-hi"><span>Eat</span><b>${plan.cal}</b><em>${plan.actualDelta === 0 ? "at maintenance" : `${plan.actualDelta > 0 ? "+" : ""}${plan.actualDelta} · ~${plan.actualLbWk} ${unit()}/wk`}</em></div>
        </div>
        <div class="gd-macros">
          <div><span>Protein</span><b>${plan.protein}g</b><em>${plan.lean ? plan.gPerLbLean.toFixed(2) + "g per lb lean" : "from bodyweight"}</em></div>
          <div><span>Carbs</span><b>${plan.carbs}g</b><em>the rest of the fuel</em></div>
          <div><span>Fat</span><b>${plan.fat}g</b><em>floor for hormones</em></div>
        </div>
        ${plan.lean != null ? `<div class="gd-body">
          <div><span>Lean mass now</span><b>${plan.lean} ${unit()}</b></div>
          <div><span>Fat mass now</span><b>${plan.fatMass} ${unit()}</b></div>
          ${plan.goalWeight ? `<div><span>Goal weight at that body fat</span><b>${plan.goalWeight} ${unit()}</b></div>` : ""}
          ${plan.toLose != null ? `<div><span>Fat to lose</span><b>${plan.toLose} ${unit()}</b></div>` : ""}
          ${eta ? `<div><span>Gets you there around</span><b>${eta}</b></div>` : ""}
        </div>` : ""}
        ${plan.notes.length ? `<ul class="gd-notes">${plan.notes.map(n => `<li>${escape(n)}</li>`).join("")}</ul>` : ""}
        ${programHtml(_gdProgram)}
        <div class="gd-h" style="margin-top:16px"><i>✎</i> Change anything before you save</div>
        <div class="form-grid">
          <label><span>Calories</span><input id="gdFinalCal" type="number" step="1" inputmode="numeric" value="${plan.cal}"></label>
          <label><span>Protein (g)</span><input id="gdFinalP" type="number" step="1" inputmode="numeric" value="${plan.protein}"></label>
          <label><span>Carbs (g)</span><input id="gdFinalC" type="number" step="1" inputmode="numeric" value="${plan.carbs}"></label>
          <label><span>Fat (g)</span><input id="gdFinalF" type="number" step="1" inputmode="numeric" value="${plan.fat}"></label>
        </div>
        <div id="gdTally" class="gd-tally"></div>
      `;
      res.querySelectorAll("[data-explain]").forEach(b =>
        b.addEventListener("click", () => openExplainer(b.getAttribute("data-explain"))));

      // Live macro maths. Change the calories and the macros rebalance;
      // change a macro and the calorie line updates. Nothing silently drifts.
      const gi = (id) => { const v = parseInt((document.getElementById(id)||{}).value, 10); return isNaN(v) ? 0 : v; };
      const tally = document.getElementById("gdTally");
      let _lastCal = plan.cal;
      const retally = () => {
        const c = gi("gdFinalCal"), pp = gi("gdFinalP"), cc = gi("gdFinalC"), ff = gi("gdFinalF");
        const fromMacros = pp*4 + cc*4 + ff*9;
        const off = c - fromMacros;
        const pctOf = (v) => c ? Math.round(v / c * 100) : 0;
        tally.innerHTML = `
          <div class="gd-tally-row">
            <span>Macros add up to <b>${fromMacros}</b> kcal</span>
            <span class="${Math.abs(off) <= 25 ? "ok" : "off"}">${Math.abs(off) <= 25 ? "matches your target" : (off > 0 ? `${off} under target` : `${-off} over target`)}</span>
          </div>
          <div class="gd-tally-split">
            <span>P ${pctOf(pp*4)}%</span><span>C ${pctOf(cc*4)}%</span><span>F ${pctOf(ff*9)}%</span>
          </div>
          ${Math.abs(off) > 25 ? `<button type="button" class="btn btn-ghost btn-sm" id="gdRebal">REBALANCE TO ${c} KCAL</button>` : ""}`;
        const rb = document.getElementById("gdRebal");
        if(rb) rb.addEventListener("click", () => {
          const re = designGoalPlan(Object.assign({}, _gdInput, { targetCal: c }));
          document.getElementById("gdFinalP").value = re.protein;
          document.getElementById("gdFinalC").value = re.carbs;
          document.getElementById("gdFinalF").value = re.fat;
          retally();
        });
      };
      ["gdFinalCal","gdFinalP","gdFinalC","gdFinalF"].forEach(id => {
        const el = document.getElementById(id);
        if(el) el.addEventListener("input", () => {
          if(id === "gdFinalCal"){
            const c = gi("gdFinalCal");
            if(c >= 800 && c !== _lastCal){
              _lastCal = c;
              const re = designGoalPlan(Object.assign({}, _gdInput, { targetCal: c }));
              document.getElementById("gdFinalP").value = re.protein;
              document.getElementById("gdFinalC").value = re.carbs;
              document.getElementById("gdFinalF").value = re.fat;
            }
          }
          retally();
        });
      });
      retally();
      document.getElementById("gdApply").classList.remove("hidden");
    });

    document.getElementById("gdApply").addEventListener("click", () => {
      if(!plan) return;
      const gi = (id, fb) => { const v = parseInt((document.getElementById(id)||{}).value, 10); return isNaN(v) ? fb : v; };
      state.goals.cal     = gi("gdFinalCal", plan.cal);
      state.goals.protein = gi("gdFinalP", plan.protein);
      state.goals.carbs   = gi("gdFinalC", plan.carbs);
      state.goals.fat     = gi("gdFinalF", plan.fat);
      if(plan.goalWeight) state.goals.weight = plan.goalWeight;
      // Keep the top-level energy numbers in step — adaptive macros reads them.
      state.goals.bmr = plan.bmr;
      state.goals.tdee = plan.tdee;
      state.goals.program = _gdProgram;
      state.goals.plan = {
        mode,
        targetBf: num("gdTargetBF"),
        targetWeight: plan.goalWeight,
        floor: num("gdFloor"),
        targetCal: num("gdTargetCal"),
        byDate: (document.getElementById("gdByDate")||{}).value || null,
        macroStyle: (document.getElementById("gdStyle")||{}).value || "balanced",
        splitStyle: (document.getElementById("gdSplit")||{}).value || "bodypart",
        meals: num("gdMeals") || 4,
        days: num("gdDays"),
        lifts: document.getElementById("gdLifts").checked,
        ratePct: parseFloat(document.getElementById("gdRate").value),
        tdee: plan.tdee,
        startWeight: num("gdW"),
        startBf: num("gdBF"),
        createdAt: todayKey(),
      };
      save(); closeModal(); renderAll();
      if(_gdProgram && _gdProgram.liftDays.length) openApplyProgramModal(_gdProgram);
      else toast("Plan saved as your goals", "cyan");
    });
  });
}

// The plan card on Goals — what she's eating, why, and how far along.
function renderPlanCard(){
  const host = document.getElementById("planBody");
  if(!host) return;
  const g = state.goals || {};
  const p = g.plan;
  const meta = document.getElementById("planMeta");

  if(!p){
    if(meta) meta.textContent = "not set";
    host.innerHTML = `<p class="wl-empty">Your targets are set to defaults. Tap <b>DESIGN MY PLAN</b> and it'll build one around a body fat target, a calorie floor you won't go under, and protein set from your lean mass — then show its work so you can change any number.</p>`;
    return;
  }

  const MODE = { lose:"Lose fat", recomp:"Lean out / recomp", build:"Build muscle", maintain:"Maintain" };
  if(meta) meta.textContent = MODE[p.mode] || p.mode;

  const nowW  = _latestWeight();
  const nowBf = _latestBodyFat();
  const rows = [];
  rows.push(["Eating", `${g.cal} kcal`, p.tdee ? `maintenance ~${p.tdee}` : ""]);
  rows.push(["Protein", `${g.protein}g`, "set from lean mass"]);
  rows.push(["Carbs / Fat", `${g.carbs}g / ${g.fat}g`, ""]);
  if(p.floor) rows.push(["Your floor", `${p.floor} kcal`, "never designed below this"]);

  let progress = "";
  if(p.targetBf != null && nowBf != null && p.startBf != null){
    const done = p.startBf - nowBf, need = p.startBf - p.targetBf;
    const pct = need > 0 ? Math.max(0, Math.min(100, Math.round(done / need * 100))) : 0;
    progress = `<div class="plan-prog">
      <div class="plan-prog-h"><span>Body fat ${p.startBf}% → ${p.targetBf}%</span><b>${nowBf}% now</b></div>
      <div class="plan-prog-bar"><i style="width:${pct}%"></i></div>
      <div class="plan-prog-sub">${done > 0 ? `${done.toFixed(1)} points down, ${(need-done).toFixed(1)} to go` : `Starting point. Log an InBody or a scale body fat % to move this.`}</div>
    </div>`;
  } else if(p.targetWeight && nowW){
    const done = (p.startWeight || nowW) - nowW, need = (p.startWeight || nowW) - p.targetWeight;
    const pct = need > 0 ? Math.max(0, Math.min(100, Math.round(done / need * 100))) : 0;
    progress = `<div class="plan-prog">
      <div class="plan-prog-h"><span>${p.startWeight || nowW} → ${p.targetWeight} ${unit()}</span><b>${nowW} now</b></div>
      <div class="plan-prog-bar"><i style="width:${pct}%"></i></div>
      <div class="plan-prog-sub">${p.targetBf != null ? `Log a body fat % and this switches to tracking fat, not just weight.` : ""}</div>
    </div>`;
  }

  const prog = g.program;
  const progRow = prog ? `<div class="plan-prog-link">
      <div><b>${escape(prog.split)}</b><span>${prog.days} training days · ${prog.cardio.total} min cardio · ${prog.food.meals} meals a day</span></div>
      <button type="button" class="btn btn-ghost btn-sm" id="planShowProg">View</button>
    </div>` : "";
  host.innerHTML = progress + progRow + `<div class="plan-rows">
    ${rows.map(([k,v,sub]) => `<div class="plan-row"><span>${escape(k)}</span><b>${escape(v)}</b><em>${escape(sub||"")}</em></div>`).join("")}
  </div>
  <div class="plan-acts">
    <button type="button" class="btn btn-ghost btn-sm" id="planRedo">Redesign</button>
    <button type="button" class="btn btn-ghost btn-sm" id="planWhatIs">What is BMR vs BMI?</button>
  </div>`;
  const redo = document.getElementById("planRedo");
  if(redo) redo.addEventListener("click", openGoalDesigner);
  const wi = document.getElementById("planWhatIs");
  if(wi) wi.addEventListener("click", () => openExplainer("bmr"));
  const sp = document.getElementById("planShowProg");
  if(sp) sp.addEventListener("click", () => openModal("Your program", programHtml(prog) + `
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Close</button>
      <button class="btn btn-cyan" id="pgApply">Add to this week</button>
    </div>`, (root) => {
      root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
      const a = document.getElementById("pgApply");
      if(a) a.addEventListener("click", () => {
        const n = applyProgramToPlan(prog);
        closeModal(); renderAll();
        toast(`${n} training days added to this week`, "cyan");
      });
    }));
}

onReady(() => {
  const fw = document.getElementById("fitWriteOut");
  if(fw) fw.addEventListener("click", () => openDaySheet(currentDate));
  const n = document.getElementById("trNoteBtn");
  if(n) n.addEventListener("click", () => openHealthNoteModal());
  const a = document.getElementById("goalPlanBtn");
  if(a) a.addEventListener("click", openGoalDesigner);
  const b = document.getElementById("goalPlanBtn2");
  if(b) b.addEventListener("click", openGoalDesigner);
});

// ---------- Plain-language explainers ----------
// She asked what BMR is vs BMI. The answer belongs in the app, next to
// the numbers, not in a chat she has to go find again.
const EXPLAINERS = {
  bmr: {
    title: "BMR vs BMI — they measure completely different things",
    body: `<p><b>BMR — Basal Metabolic Rate.</b> The calories your body burns doing nothing at all: breathing, pumping blood, keeping you warm, running your brain. If you slept for 24 hours straight, this is roughly what you'd burn. It's measured in calories.</p>
      <p>It's the floor your whole food plan is built on. Your <b>maintenance</b> (TDEE) is BMR multiplied by how much you move — so a heavier, more muscular person has a higher BMR, which is one reason muscle is worth defending in a deficit.</p>
      <p><b>BMI — Body Mass Index.</b> Just your weight compared to your height. One formula, no idea what you're made of. A lean athlete and someone with much more body fat at the same height and weight get the identical BMI. It's a population statistic, not a description of you.</p>
      <p class="ex-key">The short version: <b>BMR is about energy</b> — how much you burn, so how much to eat. <b>BMI is about size</b> — and it can't tell muscle from fat, which is exactly the difference you're training for. Body fat % is the number worth tracking instead.</p>`,
  },
  rate: {
    title: "Why the date can't always be the date",
    body: `<p>Losing weight faster does not mean losing more <b>fat</b> faster. Past a point, the extra comes off your muscle.</p>
      <p>The evidence-based ceiling for holding lean mass is about <b>0.5–1% of your bodyweight a week</b>. In one trial on trained athletes, the group losing <b>0.7%/week gained</b> lean mass over the cut, while the group losing 1.4%/week finished with the same lean mass they started with — and lost less fat overall (31% vs 21% of their fat mass).</p>
      <p>So if the date you set needs more than 1% a week, the app doesn't quietly design it. It builds the fastest pace that still protects your muscle and tells you the honest date that lands on.</p>
      <p class="ex-key">You can still set an aggressive date. You just get told what it costs, rather than finding out in the mirror three months later.</p>`,
  },
  bf: {
    title: "Body fat % — and why the plan is built on it",
    body: `<p>Body fat % splits your weight into <b>fat mass</b> and <b>lean mass</b> (muscle, bone, organs, water). It's the number that tells you whether the scale moving is good news.</p>
      <p>Setting a body fat <i>target</i> lets the app hold your lean mass constant and work out what weight that implies. Drop from 30% to 24% while keeping every pound of muscle and it can tell you the exact weight that lands you at — usually higher than people guess, which is the point.</p>
      <p>It also sets your protein. Protein is prescribed per pound of <b>lean</b> mass, not total weight, because muscle is what you're feeding.</p>
      <p><b>Getting the number:</b> an InBody or DEXA scan is the accurate route — log it under Body. A smart scale is roughly right and consistent enough to track a trend. Without one the app falls back to a formula that only knows height and weight.</p>`,
  },
};
// Tapping "?" used to call openModal(), which REPLACED whatever modal was
// open — so opening the BMR explainer from inside the Goal Designer wiped
// every value she had typed and dumped her back on the main screen. The
// explainer is now its own sheet layered ON TOP; nothing underneath is
// touched, and closing it returns her to exactly what she was filling in.
function openExplainer(key){
  const e = EXPLAINERS[key];
  if(!e) return;
  document.getElementById("explainSheet")?.remove();
  const wrap = document.createElement("div");
  wrap.id = "explainSheet";
  wrap.className = "xsheet";
  wrap.innerHTML = `
    <div class="xsheet-scrim" data-xclose></div>
    <div class="xsheet-card" role="dialog" aria-modal="true">
      <div class="xsheet-head">
        <h3>${escape(e.title)}</h3>
        <button type="button" class="xsheet-x" data-xclose aria-label="Close">×</button>
      </div>
      <div class="xsheet-body"><div class="explainer">${e.body}</div></div>
      <div class="xsheet-foot"><button type="button" class="btn btn-cyan" data-xclose>Got it</button></div>
    </div>`;
  document.body.appendChild(wrap);
  const esc = (ev) => { if(ev.key === "Escape") close(); };
  const close = () => { wrap.remove(); document.removeEventListener("keydown", esc); };
  wrap.querySelectorAll("[data-xclose]").forEach(b => b.addEventListener("click", close));
  document.addEventListener("keydown", esc);
}


// =================================================================
// HEALTH NOTES — parsed LOCALLY, no AI, no key, no credits.
// "no sleep, bloated, ate gluten, drank last night, twisted my knee,
//  air is bad from the fires" — all of that becomes structured data:
// sleep hours on the check-in, symptoms with a suspected trigger, and
// exposure tags the Health page can correlate against.
// =================================================================

// Exposures — things that happen TO her, not symptoms she feels.
const NOTE_EXPOSURES = [
  ["alcohol",   "Alcohol",        /\b(drank|drinking|hungover|hung ?over|wine|beers?|vodka|tequila|whiskey|cocktails?|margarita|seltzers?|prosecco|champagne|booze|bar\b|happy hour)\b/i],
  ["gluten",    "Gluten",         /\b(gluten|bread|pasta|bagel|pizza|beer|cracker|tortilla|pastry|donut|cake|cookie)\b/i],
  ["dairy",     "Dairy",          /\b(dairy|milk|cheese|yogurt|ice cream|latte|cream)\b/i],
  ["sugar",     "Sugar",          /\b(sugar|sweets|candy|dessert|soda|chocolate)\b/i],
  ["caffeine",  "Caffeine",       /\b(caffeine|coffee|espresso|energy drink|pre.?workout)\b/i],
  ["airquality","Air quality",    /\b(smoke|smoky|wildfire|fire pollution|air quality|aqi|pollution|smog|pollen|allergens?)\b/i],
  ["travel",    "Travel",         /\b(flight|flew|airport|travel|hotel|jet ?lag|road trip)\b/i],
  ["stress",    "Stress",         /\b(stress|stressed|anxious|overwhelmed|rough day|burn(ed|t)? out)\b/i],
  ["poorsleep", "Poor sleep",     /\b(no sleep|barely slept|couldn'?t sleep|bad sleep|slept (badly|like crap|terrible)|insomnia|up all night|tossed and turned)\b/i],
  ["latemeal",  "Late meal",      /\b(ate late|late dinner|midnight snack|ate at \d)/i],
];

// Symptoms — mapped onto the app's existing vocabulary so they land in
// the same place as a manually logged symptom and feed the same engine.
const NOTE_SYMPTOMS = [
  [/\bbloat(ed|ing)?\b/i,                          "Bloating"],
  [/\b(stomach ache|stomachache|tummy|gut hurts?)\b/i, "Stomach ache"],
  [/\bnause(a|ous|ated)\b/i,                       "Nausea"],
  [/\bheart ?burn|acid reflux|reflux\b/i,          "Heartburn"],
  [/\bconstipat/i,                                 "Constipation"],
  [/\bdiarrh?ea|the runs\b/i,                      "Diarrhea"],
  [/\bmigraine\b/i,                                "Migraine"],
  [/\bhead ?ache\b/i,                              "Headache"],
  [/\bbrain fog|foggy\b/i,                         "Brain fog"],
  [/\bdizzy|dizziness|light ?headed\b/i,           "Dizziness"],
  [/\banxi(ous|ety)\b/i,                           "Anxiety"],
  [/\b(weepy|crying|emotional)\b/i,                "Emotional / weepy"],
  [/\birritab(le|ility)|snappy\b/i,                "Irritability"],
  [/\b(low energy|no energy|drained|wiped|zapped)\b/i, "Low energy"],
  [/\b(exhausted|fatigue[d]?|knackered)\b/i,       "Fatigue"],
  [/\b(insomnia|couldn'?t fall asleep)\b/i,        "Insomnia"],
  [/\b(restless sleep|tossed and turned|kept waking)\b/i, "Restless sleep"],
  [/\bcraving(s)?\b/i,                             "Cravings"],
  [/\bsore throat|throat hurts?\b/i,               "Sore throat"],
  [/\blaryngitis|lost my voice\b/i,                "Laryngitis"],
  [/\bcough(ing)?\b/i,                             "Cough"],
  [/\brunny nose\b/i,                              "Runny nose"],
  [/\b(stuffy|congested|congestion)\b/i,           "Stuffy nose"],
  [/\bsinus\b/i,                                   "Sinus pressure"],
  [/\b(feel sick|feeling sick|getting sick|came down with|cold\b|the flu|flu\b)\b/i, "Sick (cold/flu)"],
  [/\bfever\b/i,                                   "Fever"],
  [/\bchills\b/i,                                  "Chills"],
  [/\b(acne|breakout|broke out)\b/i,               "Acne"],
  [/\b(canker|mouth ulcer)\b/i,                    "Mouth ulcer / canker sore"],
  [/\brash|hives\b/i,                              "Rash"],
  [/\braynaud/i,                                   "Raynaud's flare"],
  [/\bcold hands|cold feet\b/i,                    "Cold hands/feet"],
  [/\b(twisted|tweaked|hurt|strained|jacked up) (my )?knee|knee (pain|hurts?)\b/i, "Knee pain"],
  [/\b(twisted|tweaked|hurt|strained) (my )?(lower )?back|back (pain|hurts?)\b/i,  "Back pain"],
  [/\bshoulder (pain|hurts?)|tweaked (my )?shoulder\b/i, "Shoulder pain"],
  [/\bneck (pain|hurts?)|stiff neck\b/i,           "Neck pain"],
  [/\b(sore|doms|beat ?up)\b/i,                    "Sore muscles"],
  [/\bjoint(s)? (pain|ache|hurt)\b/i,              "Joint pain"],
  [/\b(period cramps|cramping|cramps)\b/i,         "Period cramps"],
  [/\bpms\b/i,                                     "PMS"],
  [/\bnight sweats\b/i,                            "Night sweats"],
  [/\ballerg(y|ies|ic)\b/i,                        "Allergies"],
  [/\bpuffy|water retention|swollen\b/i,           "Water retention"],
  [/\beye strain|eyes hurt\b/i,                    "Eye strain"],
];

// Which exposure best explains a symptom, for the trigger field.
const NOTE_TRIGGER_FOR = { alcohol:"alcohol", gluten:"gluten", dairy:"dairy", sugar:"sugar",
  caffeine:"caffeine", poorsleep:"poor sleep", stress:"stress", airquality:"weather" };

function parseHealthNote(text){
  const t = String(text || "");
  const out = { sleep:null, energy:null, mood:null, water:null,
                symptoms:[], exposures:[], raw:t.trim() };
  if(!out.raw) return out;

  // Sleep: "5 hours sleep", "slept 6.5", "6h sleep", "4 hrs"
  let m = t.match(/\bslept\s*(?:for\s*)?(\d{1,2}(?:\.\d)?)\s*(?:hours?|hrs?|h)?\b/i)
       || t.match(/\b(\d{1,2}(?:\.\d)?)\s*(?:hours?|hrs?|h)\b[^.,;]{0,14}\bsleep\b/i)
       || t.match(/\bsleep[^.,;]{0,10}?(\d{1,2}(?:\.\d)?)\s*(?:hours?|hrs?|h)\b/i);
  if(m){
    const v = parseFloat(m[1]);
    if(v >= 0 && v <= 16) out.sleep = v;
  }
  // Energy / mood if stated as "energy 3/5" or "felt like a 2"
  m = t.match(/\benergy\s*(?:was\s*)?(\d)(?:\s*\/\s*5)?\b/i);
  if(m) out.energy = Math.max(1, Math.min(5, parseInt(m[1], 10)));
  m = t.match(/\bmood\s*(?:was\s*)?(\d)(?:\s*\/\s*5)?\b/i);
  if(m) out.mood = Math.max(1, Math.min(5, parseInt(m[1], 10)));
  // Water: "80 oz water"
  m = t.match(/(\d{2,3})\s*(?:oz|ounces)\b[^.,;]{0,10}\bwater\b/i)
   || t.match(/\bwater[^.,;]{0,10}?(\d{2,3})\s*(?:oz|ounces)\b/i);
  if(m) out.water = parseInt(m[1], 10);

  NOTE_EXPOSURES.forEach(([id, label, re]) => { if(re.test(t)) out.exposures.push({ id, label }); });
  const seen = new Set();
  NOTE_SYMPTOMS.forEach(([re, name]) => {
    if(re.test(t) && !seen.has(name)){ seen.add(name); out.symptoms.push(name); }
  });
  // "no sleep" is a symptom AND a sleep signal, but never a number.
  if(out.exposures.some(e => e.id === "poorsleep") && !out.symptoms.includes("Restless sleep") && !out.symptoms.includes("Insomnia")){
    out.symptoms.push("Restless sleep");
  }
  return out;
}

function _noteHasAnything(n){
  return !!(n.sleep != null || n.energy != null || n.mood != null || n.water != null
            || n.symptoms.length || n.exposures.length);
}

// Write a parsed note onto a day. Non-destructive: it won't overwrite a
// sleep number she already entered, and it won't duplicate a symptom.
function applyHealthNote(dateKey, n){
  const day = dayObj(dateKey);
  if(!day.checkin) day.checkin = {};
  const applied = [];
  if(n.sleep != null && day.checkin.sleep == null){ day.checkin.sleep = n.sleep; applied.push(`sleep ${n.sleep}h`); }
  else if(n.sleep != null){ applied.push(`sleep already logged (${day.checkin.sleep}h) — kept`); }
  if(n.energy != null && day.checkin.energy == null){ day.checkin.energy = n.energy; applied.push(`energy ${n.energy}/5`); }
  if(n.mood != null && day.checkin.mood == null){ day.checkin.mood = n.mood; applied.push(`mood ${n.mood}/5`); }
  if(n.water != null){ day.water = Math.max(day.water || 0, n.water); applied.push(`water ${n.water} ${unitVol()}`); }

  if(!day.symptoms) day.symptoms = [];
  const trigger = (n.exposures.map(e => NOTE_TRIGGER_FOR[e.id]).filter(Boolean))[0] || null;
  n.symptoms.forEach(name => {
    if(day.symptoms.some(s => (s.name || "").toLowerCase() === name.toLowerCase())) return;
    day.symptoms.push({ id: uid(), name, severity: 3, time: "all-day",
                        trigger, note: n.raw.slice(0, 120), loggedAt: Date.now(), fromNote: true });
    applied.push(name);
  });

  if(n.exposures.length){
    if(!day.exposures) day.exposures = [];
    n.exposures.forEach(e => { if(!day.exposures.includes(e.id)) day.exposures.push(e.id); });
    applied.push(n.exposures.map(e => e.label).join(", "));
  }
  if(!day.notes) day.notes = [];
  day.notes.push({ id: uid(), text: n.raw, at: Date.now() });
  save();
  return applied;
}

function openHealthNoteModal(prefill){
  openModal("Health note · " + fmtDate(currentDate), `
    <p class="hn-intro">Type it how you'd say it. This runs on your phone — no AI, no key, nothing to pay for. It pulls out sleep hours, symptoms and exposures and files them where the Health page can use them.</p>
    <textarea id="hnText" rows="4" class="search-input" style="resize:vertical;min-height:96px;font-size:14px;width:100%"
      placeholder="5 hours sleep, bloated all day, ate gluten at lunch, drank last night, air is bad from the fires">${escape(prefill || "")}</textarea>
    <div class="hn-ex">Try: <i>no sleep · bloated · ate gluten · drank wine · twisted my knee · feel sick · smoke from the fires · stressed · 80 oz water</i></div>
    <div id="hnPreview" class="hn-preview"></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-cyan" id="hnSave" disabled>Save to today</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    const ta = document.getElementById("hnText");
    const prev = document.getElementById("hnPreview");
    const btn = document.getElementById("hnSave");
    const refresh = () => {
      const n = parseHealthNote(ta.value);
      if(!_noteHasAnything(n)){
        prev.innerHTML = ta.value.trim()
          ? `<div class="hn-none">Nothing recognised yet — it still saves as a plain note, but sleep hours, symptoms and exposures are what make it show up in patterns.</div>`
          : "";
        btn.disabled = !ta.value.trim();
        return;
      }
      const bits = [];
      if(n.sleep != null) bits.push(`<span class="hn-chip">sleep ${n.sleep}h</span>`);
      if(n.energy != null) bits.push(`<span class="hn-chip">energy ${n.energy}/5</span>`);
      if(n.mood != null) bits.push(`<span class="hn-chip">mood ${n.mood}/5</span>`);
      if(n.water != null) bits.push(`<span class="hn-chip">water ${n.water}</span>`);
      n.symptoms.forEach(s => bits.push(`<span class="hn-chip sym">${escape(s)}</span>`));
      n.exposures.forEach(e => bits.push(`<span class="hn-chip exp">${escape(e.label)}</span>`));
      prev.innerHTML = `<div class="hn-h">It read this</div><div class="hn-chips">${bits.join("")}</div>`;
      btn.disabled = false;
    };
    ta.addEventListener("input", refresh);
    refresh();
    setTimeout(() => ta.focus(), 100);

    btn.addEventListener("click", () => {
      const n = parseHealthNote(ta.value);
      const applied = applyHealthNote(currentDate, n);
      closeModal(); renderAll();
      toast(applied.length ? `Logged: ${applied.slice(0,3).join(", ")}` : "Note saved", "cyan");
    });
  });
}

// Exposures logged in health notes ("drank", "smoke from the fires",
// "no sleep") tested against how the day went. Mean split, not a
// correlation — an exposure is a yes/no, so that's the honest test.
function exposureFindings(){
  const rows = _dailyRows(90);
  const withNotes = rows.filter(r => (r.exposures || []).length);
  if(withNotes.length < 3) return [];
  const ids = {};
  rows.forEach(r => (r.exposures || []).forEach(id => { ids[id] = (ids[id] || 0) + 1; }));
  const out = [];
  Object.keys(ids).forEach(id => {
    const label = (NOTE_EXPOSURES.find(e => e[0] === id) || [id, id])[1];
    const has = (r) => (r.exposures || []).includes(id);
    const sym = _splitCompare(rows, has, "symptoms");
    const en  = _splitCompare(rows, has, "energy");
    const bits = [];
    if(sym && Math.abs(sym.diff) >= 0.3)
      bits.push(`${sym.aAvg.toFixed(1)} symptoms vs ${sym.bAvg.toFixed(1)} without`);
    if(en && Math.abs(en.diff) >= 0.4)
      bits.push(`energy ${en.aAvg.toFixed(1)} vs ${en.bAvg.toFixed(1)}`);
    if(!bits.length) return;
    const bad = (sym && sym.diff > 0) || (en && en.diff < 0);
    out.push({
      id, label, n: ids[id], tone: bad ? "watch" : "good",
      body: `On the ${ids[id]} days you logged ${label.toLowerCase()}: ${bits.join(", ")}.`,
    });
  });
  return out.sort((a,b) => b.n - a.n).slice(0, 4);
}

// Recent notes, shown on Health so they aren't write-only.
function renderNotesCard(){
  const host = document.getElementById("notesList");
  if(!host) return;
  const rows = [];
  Object.keys(state.days).sort().reverse().forEach(k => {
    (state.days[k].notes || []).forEach(n => rows.push({ key:k, ...n }));
  });
  const meta = document.getElementById("notesMeta");
  if(meta) meta.textContent = rows.length ? `${rows.length} note${rows.length===1?"":"s"}` : "—";
  if(!rows.length){
    host.innerHTML = `<p class="wl-empty">Tap <b>+ NOTE</b> at the top of this page and type how the day actually went — "5 hours sleep, bloated, ate gluten, air is bad." It runs on your phone, files the sleep and symptoms for you, and everything above starts using it.</p>`;
    return;
  }
  let head = "";
  try{
    const fx = exposureFindings();
    if(fx.length){
      head = `<div class="bp-block" style="margin-bottom:10px">
        <div class="bp-h">What your notes line up with</div>
        ${fx.map(f => `<div class="note-find note-${f.tone}"><b>${escape(f.label)}</b> · ${escape(f.body)}</div>`).join("")}
      </div>`;
    }
  }catch(e){ console.warn("exposures", e); }
  host.innerHTML = head + rows.slice(0, 12).map(n => `<div class="note-row">
    <span class="note-date">${new Date(n.key + "T12:00:00").toLocaleDateString(undefined,{month:"short",day:"numeric"})}</span>
    <span class="note-txt">${escape(n.text)}</span>
  </div>`).join("");
}


// =================================================================
// THE PROGRAM
// The Goal Designer said what to EAT. It said nothing about what to DO.
// This turns the same answers — goal, training days, equipment, deficit
// size — into a week of lifting, a cardio prescription, and a food plan
// with real portions. And it can write the split straight into her plan.
// =================================================================

// Splits by training frequency. Each day names the regions it must cover;
// exercises are then filled from what her gym actually has.
// Body-part splits — the way she actually trains. Biceps go with back
// (both pull), triceps with chest (both push).
const BODYPART_TEMPLATES = {
  3: { name:"Body part ×3", days:[
    { name:"Back + biceps", focus:["back.lats","back.midback","back.traps","arms.biceps","arms.forearms"] },
    { name:"Chest + triceps", focus:["chest.midchest","chest.upperchest","chest.lowerchest","arms.triceps","core.abs"] },
    { name:"Legs + glutes", focus:["legs.quads","glutes.glutemax","legs.hams","glutes.glutemed","legs.calves"] },
  ]},
  4: { name:"Body part ×4", days:[
    { name:"Back + biceps", focus:["back.lats","back.midback","back.traps","arms.biceps","arms.forearms"] },
    { name:"Chest + triceps", focus:["chest.midchest","chest.upperchest","chest.lowerchest","arms.triceps"] },
    { name:"Legs — quads", focus:["legs.quads","legs.adductors","legs.calves","core.abs"] },
    { name:"Glutes + hamstrings", focus:["glutes.glutemax","glutes.glutemed","legs.hams","back.erectors"] },
  ]},
  5: { name:"Body part ×5", days:[
    { name:"Back + biceps", focus:["back.lats","back.midback","back.traps","arms.biceps"] },
    { name:"Chest + triceps", focus:["chest.midchest","chest.upperchest","chest.lowerchest","arms.triceps"] },
    { name:"Legs — quads", focus:["legs.quads","legs.adductors","legs.calves","core.abs"] },
    { name:"Shoulders + arms", focus:["shoulders.frontdelt","shoulders.sidedelt","shoulders.reardelt","arms.biceps","arms.triceps"] },
    { name:"Glutes + hamstrings", focus:["glutes.glutemax","glutes.glutemed","legs.hams","back.erectors","core.obliques"] },
  ]},
  6: { name:"Body part ×6", days:[
    { name:"Back + biceps", focus:["back.lats","back.midback","arms.biceps"] },
    { name:"Chest + triceps", focus:["chest.midchest","chest.upperchest","arms.triceps"] },
    { name:"Legs — quads", focus:["legs.quads","legs.adductors","legs.calves"] },
    { name:"Shoulders", focus:["shoulders.frontdelt","shoulders.sidedelt","shoulders.reardelt","back.traps"] },
    { name:"Glutes + hamstrings", focus:["glutes.glutemax","glutes.glutemed","legs.hams"] },
    { name:"Arms + core", focus:["arms.biceps","arms.triceps","arms.forearms","core.abs","core.obliques"] },
  ]},
};
BODYPART_TEMPLATES[2] = BODYPART_TEMPLATES[3];

const SPLIT_TEMPLATES = {
  2: { name:"Full body ×2", days:[
    { name:"Full body A", focus:["legs.quads","glutes.glutemax","chest.midchest","back.lats","shoulders.sidedelt","core.abs"] },
    { name:"Full body B", focus:["legs.hams","glutes.glutemed","back.midback","shoulders.frontdelt","arms.biceps","core.obliques"] },
  ]},
  3: { name:"Full body ×3", days:[
    { name:"Full body A", focus:["legs.quads","glutes.glutemax","chest.midchest","back.lats","core.abs"] },
    { name:"Full body B", focus:["legs.hams","back.erectors","shoulders.frontdelt","arms.triceps","core.deepcore"] },
    { name:"Full body C", focus:["glutes.glutemed","legs.calves","back.midback","chest.upperchest","arms.biceps","core.obliques"] },
  ]},
  4: { name:"Upper / Lower ×2", days:[
    { name:"Lower — quad focus", focus:["legs.quads","legs.adductors","glutes.glutemax","legs.calves","core.abs"] },
    { name:"Upper — push focus", focus:["chest.midchest","chest.upperchest","shoulders.frontdelt","shoulders.sidedelt","arms.triceps"] },
    { name:"Lower — glute / ham focus", focus:["legs.hams","glutes.glutemax","glutes.glutemed","back.erectors","core.deepcore"] },
    { name:"Upper — pull focus", focus:["back.lats","back.midback","back.traps","shoulders.reardelt","arms.biceps"] },
  ]},
  5: { name:"Upper / Lower / Push / Pull / Legs", days:[
    { name:"Lower — quad focus", focus:["legs.quads","legs.adductors","legs.calves","core.abs"] },
    { name:"Push", focus:["chest.midchest","chest.upperchest","shoulders.frontdelt","shoulders.sidedelt","arms.triceps"] },
    { name:"Pull", focus:["back.lats","back.midback","back.traps","shoulders.reardelt","arms.biceps"] },
    { name:"Glutes + hamstrings", focus:["glutes.glutemax","glutes.glutemed","legs.hams","back.erectors"] },
    { name:"Full body + core", focus:["legs.quads","chest.midchest","back.lats","core.obliques","core.deepcore"] },
  ]},
  6: { name:"Push / Pull / Legs ×2", days:[
    { name:"Push", focus:["chest.midchest","shoulders.frontdelt","shoulders.sidedelt","arms.triceps"] },
    { name:"Pull", focus:["back.lats","back.midback","shoulders.reardelt","arms.biceps"] },
    { name:"Legs — quad focus", focus:["legs.quads","legs.adductors","legs.calves","core.abs"] },
    { name:"Push — upper chest", focus:["chest.upperchest","shoulders.frontdelt","arms.triceps","core.deepcore"] },
    { name:"Pull — thickness", focus:["back.midback","back.traps","back.erectors","arms.biceps"] },
    { name:"Legs — glute / ham focus", focus:["glutes.glutemax","glutes.glutemed","legs.hams","legs.calves"] },
  ]},
};

// Candidate exercises per region, best first. Filtered by her gym.
const REGION_EXERCISES = {
  "legs.quads":      ["Back Squat","Leg Press","Front Squat","Bulgarian Split Squat","Leg Extension","Goblet Squat","Walking Lunge"],
  "legs.adductors":  ["Adductor Machine","Cossack Squat","Sumo Deadlift","Wide Stance Leg Press"],
  "legs.hams":       ["Romanian Deadlift","Lying Leg Curl","Seated Leg Curl","Good Morning","Nordic Curl"],
  "legs.calves":     ["Standing Calf Raise","Seated Calf Raise","Leg Press Calf Raise"],
  "glutes.glutemax": ["Hip Thrust","Bulgarian Split Squat","Romanian Deadlift","Glute Bridge","Step-up","Cable Kickback"],
  "glutes.glutemed": ["Cable Abduction","Banded Lateral Walk","Abduction Machine","Curtsy Lunge","Clamshell"],
  "back.lats":       ["Lat Pulldown","Pull-up","Straight-Arm Pulldown","Dumbbell Pullover"],
  "back.midback":    ["Seated Cable Row","Chest-Supported Row","Barbell Row","Dumbbell Row","T-Bar Row"],
  "back.traps":      ["Barbell Shrug","Dumbbell Shrug","Farmer Carry","Rack Pull"],
  "back.erectors":   ["Back Extension","Romanian Deadlift","Deadlift","Good Morning"],
  "back.reardelt":   ["Face Pull","Reverse Pec Deck","Rear Delt Fly"],
  "chest.midchest":  ["Bench Press","Dumbbell Bench Press","Chest Press Machine","Push-up","Cable Fly"],
  "chest.upperchest":["Incline Dumbbell Press","Incline Bench Press","Low-to-High Cable Fly"],
  "chest.lowerchest":["Dip","Decline Press","High-to-Low Cable Fly"],
  "shoulders.frontdelt":["Overhead Press","Dumbbell Shoulder Press","Arnold Press","Front Raise"],
  "shoulders.sidedelt": ["Lateral Raise","Cable Lateral Raise","Upright Row"],
  "shoulders.reardelt": ["Face Pull","Reverse Pec Deck","Rear Delt Fly"],
  "arms.biceps":     ["Dumbbell Curl","Hammer Curl","Cable Curl","Preacher Curl","Chin-up"],
  "arms.triceps":    ["Cable Pushdown","Overhead Tricep Extension","Close-Grip Bench Press","Dip","Skull Crusher"],
  "arms.forearms":   ["Farmer Carry","Wrist Curl","Reverse Curl"],
  "core.abs":        ["Hanging Leg Raise","Cable Crunch","Decline Sit-up","Toes to Bar"],
  "core.obliques":   ["Pallof Press","Russian Twist","Side Plank","Cable Woodchop"],
  "core.deepcore":   ["Plank","Ab Wheel Rollout","Dead Bug","Bird Dog"],
};

// Rep prescription depends on what she's trying to do.
function _schemeFor(mode, isCompound){
  if(mode === "build")  return isCompound ? "4 × 6-8" : "3 × 10-12";
  if(mode === "lose")   return isCompound ? "3 × 6-8" : "3 × 12-15";
  if(mode === "recomp") return isCompound ? "4 × 6-10" : "3 × 10-15";
  return isCompound ? "3 × 8" : "3 × 12";
}
const _COMPOUND = /squat|deadlift|press|\brow\b|pull ?up|pull ?down|chin ?up|hip thrust|lunge|step-?up|\bdip\b|good morning/i;

function buildProgram(opts){
  const days  = Math.max(2, Math.min(6, opts.days || 4));
  const mode  = opts.mode || "lose";
  const lifts = opts.lifts !== false;
  const family = (opts.splitStyle === "bodypart") ? BODYPART_TEMPLATES : SPLIT_TEMPLATES;
  const tpl   = family[days] || family[4] || SPLIT_TEMPLATES[4];

  // ---- LIFTING ----
  const pickFor = (region, used) => {
    const list = REGION_EXERCISES[region] || [];
    const available = list.filter(n => gymHasExercise(n));
    const pool = available.length ? available : list;      // gym too narrow? show it anyway
    return pool.find(n => !used.has(n)) || pool[0] || null;
  };
  const liftDays = lifts ? tpl.days.map(d => {
    const used = new Set();
    const exercises = d.focus.map(region => {
      const name = pickFor(region, used);
      if(!name) return null;
      used.add(name);
      return { name, scheme: _schemeFor(mode, _COMPOUND.test(name)), region, label: subLabel(region) };
    }).filter(Boolean);
    return { name: d.name, exercises };
  }) : [];

  // ---- CARDIO ----
  // Grounded in the concurrent-training literature rather than invented:
  //  * Wilson 2012 (JSCR meta-analysis, 21 studies / 422 effect sizes) found
  //    interference scales with the FREQUENCY and DURATION of endurance work,
  //    and that RUNNING blunted strength and hypertrophy while CYCLING did not.
  //    3 days/wk interfered less than 5.
  //  * Intra-session sequence review (2017): the interference is largely a
  //    SAME-SESSION problem. Separate days, or 6+ hours apart, and it shrinks.
  //  * Steps/NEAT are not endurance training and don't interfere at all —
  //    which is why they carry most of the load here.
  const deficit = Math.max(0, -(opts.dailyDelta || 0));
  const liftPriority = lifts && days >= 4;
  let sessions, total;
  if(mode === "build"){
    sessions = [
      { kind:"Easy, 2 × 25 min", detail:"Bike, incline walk or elliptical — conversational pace",
        why:"Heart health without denting recovery. Keep it off leg days." },
    ];
    total = 50;
  } else if(liftPriority){
    // Lifting is the priority: hold cardio to 3 sessions, cap the duration,
    // and keep it off the bike-vs-run side of the interference finding.
    sessions = [
      { kind:"Zone 2, 3 × 30 min", detail:"Bike, incline treadmill walk, elliptical or rower — NOT running",
        why:"Cycling-type work showed no strength or hypertrophy cost in the meta-analysis; running did." },
      { kind:"Intervals, 1 × 10 min", detail:"30s hard / 90s easy, on a bike — optional",
        why:"Short and low-volume on purpose. Interference tracks with duration." },
    ];
    total = 100;
  } else {
    sessions = [
      { kind:"Zone 2, 4 × 35 min", detail:"Brisk walk, incline treadmill, bike or elliptical",
        why:"With fewer lifting days there's room for more of it." },
      { kind:"Intervals, 1 × 15 min", detail:"30s hard / 90s easy", why:"Conditioning in the least time." },
    ];
    total = 155;
  }
  const cardio = {
    total, sessions,
    steps: mode === "build" ? 8000 : (deficit >= 400 ? 10000 : 9000),
    rules: [
      "Never in the same session as legs. Different day is best; same day, leave 6+ hours.",
      "If you have to choose, lift first — cardio before lifting is what costs you strength.",
      liftPriority
        ? "Three cardio sessions a week is the ceiling while lifting is the goal. More sessions and more minutes is where the interference shows up."
        : "Four sessions is fine at this lifting frequency.",
      "Steps are the lever that never interferes. They're doing more work here than the sessions are.",
    ],
    source: "Wilson et al. 2012, J Strength Cond Res — meta-analysis of 21 concurrent-training studies.",
  };

  // ---- FOOD ----
  const protein = opts.protein || 0, carbs = opts.carbs || 0, fat = opts.fat || 0;
  // She splits protein across 5-6 feeds including snacks — so this is hers
  // to set, not something the app decides for her.
  const meals = Math.max(3, Math.min(6, opts.meals || (protein >= 150 ? 4 : 3)));
  const mainMeals = Math.min(3, meals);
  const snacks = meals - mainMeals;
  const food = {
    meals, mainMeals, snacks,
    perMeal: { p: Math.round(protein / meals), c: Math.round(carbs / meals), f: Math.round(fat / meals) },
    build: [
      { slot: snacks > 0 ? `Each of your ${mainMeals} meals` : "Every meal",
        rule:`${Math.round(protein / meals)}g protein`,
        examples:"chicken, turkey, lean beef, fish, eggs, Greek yogurt, cottage cheese, tofu, whey" },
      ...(snacks > 0 ? [{ slot:`Each of your ${snacks} snack${snacks===1?"":"s"}`,
        rule:`${Math.round(protein / meals)}g protein`,
        examples:"Greek yogurt, cottage cheese, a shake, jerky, edamame, string cheese + fruit, protein cookie" }] : []),
      { slot:"Around training", rule:`Most of your ${carbs}g carbs`, examples:"rice, potato, oats, fruit, sourdough — before and after the session" },
      { slot:"Fat", rule:`${fat}g, spread across the day`, examples:"olive oil, avocado, nuts, salmon, whole eggs" },
      { slot:"Volume", rule:"2 fists of vegetables at lunch and dinner", examples:"broccoli, peppers, greens, courgette — fills you up for almost no calories" },
    ],
    limit: deficit > 0
      ? ["Liquid calories — juice, lattes, alcohol. They don't fill you up.",
         "Fried food and creamy sauces — the fastest way to blow the fat target.",
         "Snacking straight from a packet. Portion it out first."]
      : ["Nothing is off the table. Hit the protein number first, then eat what you like with the rest."],
    hydration: Math.round((opts.weightLb || 150) * 0.6),
  };

  return { split: tpl.name, days, liftDays, cardio, food, mode };
}

// Write the split into her actual week, starting from the coming Sunday.
function applyProgramToPlan(program){
  const names = ["sun","mon","tue","wed","thu","fri","sat"];
  const plan = getPlan();
  const start = weekStart(new Date());
  const wk = weekKey(start);
  if(!plan[wk]) plan[wk] = {};

  // Sensible weekday placement so training days aren't stacked back to back.
  const LAYOUT = {
    2: [1,4], 3: [1,3,5], 4: [1,2,4,5], 5: [1,2,3,5,6], 6: [1,2,3,4,5,6],
  };
  const slots = LAYOUT[program.days] || LAYOUT[4];
  program.liftDays.forEach((d, i) => {
    const dayName = names[slots[i]];
    if(!dayName) return;
    plan[wk][dayName] = {
      type: d.name,
      exercises: d.exercises.map(e => ({ name: e.name, scheme: e.scheme })),
    };
  });
  save();
  return slots.length;
}

// After saving a plan, offer to write the split straight into her week so
// the program isn't just something she read once.
function openApplyProgramModal(program){
  openModal("Put this in your week?", `
    <p class="hn-intro">Your targets are saved. Want the <b>${escape(program.split)}</b> split written into this week's plan as well? Each day arrives with its exercises already listed, ready to start.</p>
    <p class="gd-note">It replaces anything already planned for those days. You can edit any day afterwards from Fitness.</p>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-close>Not now</button>
      <button class="btn btn-cyan" id="apYes">Add it to my week</button>
    </div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => {
      closeModal(); toast("Plan saved as your goals", "cyan");
    }));
    document.getElementById("apYes").addEventListener("click", () => {
      const n = applyProgramToPlan(program);
      closeModal(); renderAll();
      toast(`${n} training days added to this week`, "cyan");
    });
  });
}

// Hold her to the program she signed up for. The plan says N lifting days
// a week; this says whether she's on for it and what it costs if not.
function programAccountability(){
  const g = state.goals || {};
  const prog = g.program, plan = g.plan;
  if(!prog || !prog.liftDays || !prog.liftDays.length) return null;
  const target = prog.liftDays.length;

  const A = _weekMetrics(weekStart(new Date()));
  const done = A.liftDays;
  const today = new Date();
  const daysLeft = 6 - today.getDay();            // Sunday-start week
  const short = target - done;
  if(short <= 0){
    return { tone:"good", title:`${done} of ${target} lifting days done`,
             body:`Week's target hit${daysLeft > 0 ? ` with ${daysLeft} day${daysLeft===1?"":"s"} to spare` : ""}. Anything else this week is a bonus.` };
  }
  const canStillMakeIt = short <= daysLeft + 1;

  // What the missed sessions cost in volume, using her own recent average.
  const last = _weekMetrics(new Date(weekStart(new Date()).getTime() - 7*86400000));
  const perDay = last.liftDays ? Math.round(last.volume / last.liftDays)
                               : (A.liftDays ? Math.round(A.volume / A.liftDays) : 0);
  const missing = prog.liftDays.slice(done).map(d => d.name);

  return {
    tone: canStillMakeIt ? "watch" : "bad",
    title: `${done} of ${target} lifting days — ${short} to go`,
    body: canStillMakeIt
      ? `${daysLeft} day${daysLeft===1?"":"s"} left in the week. Still on for it${missing.length ? `: ${missing.slice(0,2).join(", ")}` : ""}.`
      : `Only ${daysLeft} day${daysLeft===1?"":"s"} left — you can't fit ${short} more. Take the two that matter most${missing.length ? `: ${missing.slice(0,2).join(", ")}` : ""}.`,
    cost: perDay ? `Each missed day is about ${perDay.toLocaleString()} ${unit()} of volume you don't get back.` : "",
    missing,
    target, done, daysLeft,
  };
}

function renderProgramCallout(){
  const host = document.getElementById("progCallout");
  if(!host) return;
  let a = null;
  try{ a = programAccountability(); }catch(e){ console.warn("prog callout", e); }
  if(!a){ host.innerHTML = ""; host.classList.add("nsec-hide"); return; }
  host.classList.remove("nsec-hide");
  host.innerHTML = `<div class="pc-card pc-${a.tone}">
    <div class="pc-bar"><i style="width:${Math.round(a.done / a.target * 100)}%"></i></div>
    <div class="pc-title">${escape(a.title)}</div>
    <div class="pc-body">${escape(a.body)}</div>
    ${a.cost ? `<div class="pc-cost">${escape(a.cost)}</div>` : ""}
    ${a.tone !== "good" ? `<button type="button" class="btn btn-cyan btn-sm" id="pcGo">Start one now</button>` : ""}
  </div>`;
  const b = document.getElementById("pcGo");
  if(b) b.addEventListener("click", () => { go("fitness"); });
}

function programHtml(program){
  const dayNames = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const LAYOUT = { 2:[1,4], 3:[1,3,5], 4:[1,2,4,5], 5:[1,2,3,5,6], 6:[1,2,3,4,5,6] };
  const slots = LAYOUT[program.days] || LAYOUT[4];
  return `
    ${program.liftDays.length ? `
    <div class="gd-h" style="margin-top:16px"><i>1</i> Your training week — ${escape(program.split)}</div>
    <div class="pg-days">
      ${program.liftDays.map((d, i) => `
        <div class="pg-day">
          <div class="pg-day-head">
            <b>${escape(dayNames[slots[i]] || "")}</b>
            <span>${escape(d.name)}</span>
          </div>
          <ul class="pg-ex">
            ${d.exercises.map(e => `<li><span>${escape(e.name)}</span><em>${escape(e.scheme)}</em></li>`).join("")}
          </ul>
        </div>`).join("")}
    </div>
    <p class="gd-note">Built from the equipment in <b>My Gym</b>, and chosen so every region gets covered across the week — that's what the Muscle coverage card on Health checks against.</p>` : ""}

    <div class="gd-h" style="margin-top:16px"><i>2</i> Cardio — ${program.cardio.total} min a week</div>
    <div class="pg-cardio">
      ${program.cardio.sessions.map(c => `
        <div class="pg-c-row">
          <b>${escape(c.kind)}</b>
          <span>${escape(c.detail)}</span>
          <em>${escape(c.why)}</em>
        </div>`).join("")}
      <div class="pg-c-row"><b>Daily steps</b><span>${program.cardio.steps.toLocaleString()} a day</span><em>The one that never interferes with lifting — it's doing more work here than the sessions are.</em></div>
    </div>
    ${(program.cardio.rules || []).length ? `<div class="pg-rules">
      <div class="pg-rules-h">How to place it so it doesn't cost you muscle</div>
      <ul>${program.cardio.rules.map(r => `<li>${escape(r)}</li>`).join("")}</ul>
      ${program.cardio.source ? `<div class="pg-src">${escape(program.cardio.source)}</div>` : ""}
    </div>` : ""}

    <div class="gd-h" style="margin-top:16px"><i>3</i> How to eat it — ${program.food.meals} meals a day</div>
    <div class="pg-food">
      ${program.food.build.map(b => `
        <div class="pg-f-row">
          <b>${escape(b.slot)}</b>
          <span>${escape(b.rule)}</span>
          <em>${escape(b.examples)}</em>
        </div>`).join("")}
      <div class="pg-f-row"><b>Water</b><span>${program.food.hydration} ${unitVol()} a day</span><em>Hydration shows up in your training volume — the Health page tracks it.</em></div>
    </div>
    <div class="pg-limit">
      <div class="pg-limit-h">Where the calories leak</div>
      <ul>${program.food.limit.map(l => `<li>${escape(l)}</li>`).join("")}</ul>
    </div>`;
}


// =================================================================
// COACH HUB (v56) — a demo-able hub for a coach who tracks every gym
// member. Replaces a paper/Excel sheet. One scoped module: `state.coach`,
// `renderCoach()`, `.co-*` CSS. It is OFF unless Settings → Coach hub is
// turned on; then a Coach pill appears on Home and a row on More.
//
// Data (separate from her own log — nothing here touches state.days):
//   state.coach = {
//     enabled, members:[{id,name,since,note}],
//     logs:{ [memberId]: { [date]: [{name, weight, reps, sets, planned}] } },
//     workouts:[{id,name,exercises:[{name,sets,reps,weight}]}],
//     ui:{screen, memberId, period, from, to, lift, q}
//   }
// A row with planned:true came from "Apply workout" for a future day; it
// does not count as a visit, a set or a PR until the coach marks it done.
// =================================================================
function coachSt(){
  if(!state.coach) state.coach = { enabled:false, members:[], logs:{}, workouts:[], ui:{} };
  const c = state.coach;
  c.members = c.members || []; c.logs = c.logs || {}; c.workouts = c.workouts || []; c.ui = c.ui || {};
  return c;
}
function coachOn(){ return !!(state.coach && state.coach.enabled); }
function coachMember(id){ return coachSt().members.find(m => m.id === id) || null; }
function coachLog(memberId){ const c = coachSt(); if(!c.logs[memberId]) c.logs[memberId] = {}; return c.logs[memberId]; }
function coachInitials(name){ return String(name || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase(); }
const _coFmtK = (n) => n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(Math.round(n));

// ---- periods --------------------------------------------------------
function coachRange(period, anchor, from, to){
  const a = anchor || todayKey();
  if(period === "day"){ return { cur:[a, a], prev:[todayKey(new Date(new Date(a + "T12:00:00").getTime() - 86400000)), todayKey(new Date(new Date(a + "T12:00:00").getTime() - 86400000))], label:"vs yesterday" }; }
  if(period === "all") return { cur:["0000-01-01", "9999-12-31"], prev:null, label:"all time" };
  if(period === "custom"){
    let f = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : todayKey(new Date(Date.now() - 27 * 86400000));
    let t = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : todayKey();
    if(f > t){ const x = f; f = t; t = x; }
    const days = Math.round((new Date(t + "T12:00:00") - new Date(f + "T12:00:00")) / 86400000) + 1;
    const pe = new Date(new Date(f + "T12:00:00").getTime() - 86400000), ps = new Date(pe.getTime() - (days - 1) * 86400000);
    return { cur:[f, t], prev:[todayKey(ps), todayKey(pe)], label:"vs the " + days + " days before" };
  }
  const r = _periodRanges(period === "year" ? "year" : period === "month" ? "month" : "week", a);
  return r;
}
const _coIn = (k, r) => k >= r[0] && k <= r[1];

// ---- stats ----------------------------------------------------------
// PR days are computed over ALL history first (a PR is relative to
// everything before it), then filtered into the period.
function coachPRSet(memberId){
  const log = coachLog(memberId); const best = {}; const prs = new Set();
  Object.keys(log).sort().forEach(k => (log[k] || []).forEach(r => {
    if(!(+r.weight > 0) || !(+r.reps > 0)) return;
    const est = _epley(+r.weight, +r.reps);
    if(!best[r.name] || est > best[r.name]){ if(best[r.name]) prs.add(k + "|" + r.name); best[r.name] = est; }
  }));
  return prs;
}
function coachStats(memberId, range){
  const log = coachLog(memberId); const prs = coachPRSet(memberId);
  const out = { visits:0, sets:0, volume:0, prs:0, lifts:{}, days:[] };
  if(!range) return out;
  Object.keys(log).sort().forEach(k => {
    if(!_coIn(k, range)) return;
    const rows = log[k] || [];
    if(!rows.length) return;
    out.visits++; let vol = 0, sets = 0;
    rows.forEach(r => {
      const w = +r.weight || 0, reps = +r.reps || 0, n = +r.sets || 1;
      sets += n; vol += w * reps * n;
      const L = out.lifts[r.name] = out.lifts[r.name] || { name:r.name, sessions:new Set(), best:null, est:0, sets:0, volume:0 };
      L.sessions.add(k); L.sets += n; L.volume += w * reps * n;
      const est = _epley(w, reps);
      if(!L.best || w > L.best.weight || (w === L.best.weight && reps > L.best.reps)) L.best = { weight:w, reps, date:k };
      if(est > L.est) L.est = est;
      if(prs.has(k + "|" + r.name)) out.prs++;
    });
    out.sets += sets; out.volume += vol;
    out.days.push({ date:k, rows, sets, volume:vol, prs:rows.filter(r => prs.has(k + "|" + r.name)).map(r => r.name) });
  });
  Object.values(out.lifts).forEach(L => { L.sessions = L.sessions.size; });
  return out;
}
function coachAllStats(range){
  const c = coachSt(); const t = { members:c.members.length, visits:0, sets:0, prs:0, volume:0 };
  c.members.forEach(m => { const s = coachStats(m.id, range); t.visits += s.visits; t.sets += s.sets; t.prs += s.prs; t.volume += s.volume; });
  return t;
}
function coachLastVisit(memberId){ const log = coachLog(memberId); const ks = Object.keys(log).filter(k => (log[k] || []).length).sort(); return ks[ks.length - 1] || null; }
const _coDelta = (cur, prev, unitStr) => prev == null ? "" : ((cur - prev) >= 0 ? "+" : "−") + _coFmtK(Math.abs(cur - prev)) + (unitStr ? " " + unitStr : "");

// ---- writes ---------------------------------------------------------
// v58 model, from how the coach actually works: she writes the MONTH PLAN
// once (which workout the class does on which date — usually "every
// Monday is X"), never presets individuals because she does not know who
// will come, and in the morning ticks who showed up and fills in weights.
//   coach.plan = { [date]: workoutId }       the class workout per date
//   coach.att  = { [date]: { [memberId]: true } }   who came
function coachAddMember(name){
  const c = coachSt(); const m = { id: uid(), name: String(name).trim().slice(0, 40), since: todayKey() };
  c.members.push(m); c.members.sort((a, b) => a.name.localeCompare(b.name)); save(); return m;
}
function coachLogRows(memberId, dateKey, rows){
  const log = coachLog(memberId); if(!log[dateKey]) log[dateKey] = [];
  const clean = rows.map(r => ({
    name: String(r.name || "").trim().slice(0, 60),
    weight: Math.min(2000, Math.max(0, +r.weight || 0)),
    reps: Math.min(200, Math.max(0, Math.round(+r.reps || 0))),
    sets: Math.min(50, Math.max(1, Math.round(+r.sets || 1))),
  })).filter(r => r.name && r.reps > 0);
  clean.forEach(r => log[dateKey].push(r));
  if(clean.length) coachAtt(dateKey)[memberId] = true;
  save(); return clean.length;
}
function coachAtt(dateKey){ const c = coachSt(); c.att = c.att || {}; if(!c.att[dateKey]) c.att[dateKey] = {}; return c.att[dateKey]; }
function coachCame(memberId, dateKey){ const c = coachSt(); return !!((c.att || {})[dateKey] || {})[memberId] || ((c.logs[memberId] || {})[dateKey] || []).length > 0; }
function coachWorkout(id){ return coachSt().workouts.find(w => w.id === id) || null; }
function coachPlanFor(dateKey){ const c = coachSt(); c.plan = c.plan || {}; return coachWorkout(c.plan[dateKey]); }
// Tick a member in for a date: they get the class workout's lifts, ready
// for weights. Unticking removes the visit and its rows.
function coachCheckIn(memberId, dateKey, on){
  const log = coachLog(memberId); const att = coachAtt(dateKey);
  if(!on){ delete att[memberId]; delete log[dateKey]; save(); return; }
  att[memberId] = true;
  const w = coachPlanFor(dateKey);
  if(w && !(log[dateKey] || []).length) log[dateKey] = w.exercises.map(e => ({ name: e.name, weight: +e.weight || 0, reps: +e.reps || 0, sets: +e.sets || 1 }));
  save();
}
function coachSetCell(memberId, dateKey, lift, field, value, tpl){
  const log = coachLog(memberId); if(!log[dateKey]) log[dateKey] = [];
  let row = log[dateKey].find(r => r.name === lift);
  if(!row){ row = { name: lift, weight: 0, reps: (tpl && +tpl.reps) || 0, sets: (tpl && +tpl.sets) || 1 }; log[dateKey].push(row); }
  const lim = field === "weight" ? 2000 : 200;
  row[field] = Math.min(lim, Math.max(0, field === "weight" ? (+value || 0) : Math.round(+value || 0)));
  coachAtt(dateKey)[memberId] = true; save();
}
function coachLastWeight(memberId, lift, beforeKey){
  const log = coachLog(memberId); const ks = Object.keys(log).filter(k => k < beforeKey).sort().reverse();
  for(const k of ks){ const r = (log[k] || []).find(x => x.name === lift && +x.weight > 0); if(r) return r.weight; }
  return null;
}
function coachMonthDates(ym){ const [y, mo] = ym.split("-").map(Number); const out = []; for(let d = 1; d <= 31; d++){ const dt = new Date(y, mo - 1, d); if(dt.getMonth() !== mo - 1) break; out.push(dt); } return out; }
// "Every Monday is Lower A": write a weekday pattern across a month.
function coachFillMonth(ym, pattern){
  const c = coachSt(); c.plan = c.plan || {}; let n = 0;
  coachMonthDates(ym).forEach(dt => { const id = pattern[dt.getDay()]; const k = todayKey(dt);
    if(id === undefined) return; if(id){ c.plan[k] = id; n++; } else delete c.plan[k]; });
  save(); return n;
}

// ---- demo gym (deterministic) ------------------------------------------
function coachLoadDemo(){
  const c = coachSt(); let seed = 7; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const W = (name, ex) => ({ id: uid(), name, exercises: ex.map(([n, sets, reps]) => ({ name:n, sets, reps, weight:0 })) });
  c.workouts = [
    W("Lower A", [["Back Squat",4,6],["Romanian Deadlift",3,8],["Hip Thrust",3,10],["Walking Lunge",2,12]]),
    W("Upper A", [["Bench Press",4,6],["Lat Pulldown",3,10],["Overhead Press",3,8],["Dumbbell Row",3,10]]),
    W("Full Body", [["Deadlift",3,5],["Front Squat",3,6],["Pull-Up",3,6],["Incline Dumbbell Press",3,10]]),
    W("Lower B", [["Front Squat",4,6],["Hip Thrust",4,8],["Leg Press",3,12],["Leg Curl",3,12]]),
    W("Upper B", [["Overhead Press",4,6],["Barbell Row",4,8],["Incline Dumbbell Press",3,10],["Face Pull",3,15]]),
  ];
  const byDow = [null, c.workouts[0], c.workouts[1], c.workouts[2], c.workouts[3], c.workouts[4], c.workouts[2]]; // Sun off
  const base = { "Back Squat":115, "Romanian Deadlift":115, "Hip Thrust":135, "Walking Lunge":30, "Bench Press":75, "Lat Pulldown":80, "Overhead Press":50, "Dumbbell Row":35, "Deadlift":155, "Front Squat":95, "Pull-Up":0, "Incline Dumbbell Press":30, "Leg Press":180, "Leg Curl":60, "Barbell Row":75, "Face Pull":30 };
  const people = [["Maya Chen",[1,3,5],1.0],["Jordan Reyes",[1,2,4,6],1.35],["Priya Nair",[2,4],0.75],["Sam Okafor",[1,2,4,5],1.6],["Lena Fischer",[1,3],0.85],["Theo Park",[3,5,6],1.2],["Ana Souza",[1,2,3,4,5],1.05],["Chris Walker",[2,6],1.45]];
  c.members = []; c.logs = {}; c.att = {}; c.plan = {};
  const start = new Date(); start.setDate(start.getDate() - 70); const today = todayKey();
  for(let i = 0; i <= 100; i++){ const d = new Date(start.getTime() + i * 86400000); const w = byDow[d.getDay()]; if(w) c.plan[todayKey(d)] = w.id; }
  people.forEach(([name, days, f]) => {
    const m = { id: uid(), name, since: todayKey(start) }; c.members.push(m); const log = coachLog(m.id);
    for(let i = 0; i <= 70; i++){
      const d = new Date(start.getTime() + i * 86400000); const k = todayKey(d); const w = byDow[d.getDay()];
      if(!w || !days.includes(d.getDay()) || k >= today || rnd() < 0.15) continue;
      const week = Math.floor(i / 7);
      log[k] = w.exercises.map(e => ({ name: e.name, sets: e.sets, reps: e.reps, weight: base[e.name] ? Math.round(base[e.name] * f * (1 + 0.02 * week) * (rnd() < 0.15 ? 0.96 : 1) / 5) * 5 : 0 }));
      coachAtt(k)[m.id] = true;
    }
  });
  c.members.sort((a, b) => a.name.localeCompare(b.name));
  c.ui = { screen:"today", period:"month", date: today }; save();
}

// ---- screens --------------------------------------------------------
const CO_PERIODS = [["day","Day"],["week","Week"],["month","Month"],["year","Year"],["all","All"],["custom","Custom"]];
const CO_TABS = [["today","Class"],["calendar","Calendar"],["members","Members"],["workouts","Workouts"]];
function coachGo(screen, patch){ const ui = coachSt().ui; ui.screen = screen; Object.assign(ui, patch || {}); save(); renderCoach(); }
function coachLibList(){ try{ return allLibraryExercises(); }catch(e){ return (DATA.movements || []).slice(); } }
function coachDatalist(id){ return `<datalist id="${id}">${coachLibList().slice(0, 1200).map(n => `<option value="${escape(n)}">`).join("")}</datalist>`; }
function coachHead(ui, right){
  return `<div class="co-top"><h1>Coach</h1><div class="co-top-r">${right || ""}</div></div>
    <nav class="co-tabs">${CO_TABS.map(([id, l]) => `<button type="button" class="${(ui.screen || "today") === id ? "on" : ""}" data-cotab="${id}">${l}</button>`).join("")}</nav>`;
}
function coachBindHead(root){ root.querySelectorAll("[data-cotab]").forEach(b => b.addEventListener("click", () => coachGo(b.getAttribute("data-cotab"), { memberId:null, lift:null, workoutId:null }))); }
function coachPeriodSeg(ui){
  return `<div class="co-period" id="coPeriod">${CO_PERIODS.map(([id, l]) => `<button type="button" class="${(ui.period || "month") === id ? "on" : ""}" data-period="${id}">${l}</button>`).join("")}</div>
    ${(ui.period === "custom") ? `<div class="co-custom"><label><span>From</span><input type="date" id="coFrom" value="${escape(ui.from || "")}"></label><label><span>To</span><input type="date" id="coTo" value="${escape(ui.to || "")}"></label></div>` : ""}`;
}
function coachBindPeriod(root, ui){
  root.querySelectorAll("[data-period]").forEach(b => b.addEventListener("click", () => { ui.period = b.getAttribute("data-period"); if(ui.period === "custom" && !ui.from){ ui.from = todayKey(new Date(Date.now() - 27 * 86400000)); ui.to = todayKey(); } save(); renderCoach(); }));
  const f = root.querySelector("#coFrom"), t = root.querySelector("#coTo");
  if(f) f.addEventListener("change", () => { ui.from = f.value; save(); renderCoach(); });
  if(t) t.addEventListener("change", () => { ui.to = t.value; save(); renderCoach(); });
}
const _coShift = (k, n) => todayKey(new Date(new Date(k + "T12:00:00").getTime() + n * 86400000));

function renderCoach(){
  const root = document.getElementById("coach"); if(!root) return;
  const c = coachSt(), ui = c.ui;
  if(!coachOn()){
    root.innerHTML = `<div class="co-top"><h1>Coach</h1></div><div class="hv-empty">The coach hub is off. Turn it on in Settings.</div>
      <button type="button" class="btn btn-cyan" data-go="settings">Open Settings</button>`;
    return;
  }
  const screen = ui.screen || "today";
  if(screen === "member" && coachMember(ui.memberId)) return renderCoachMember(root, c, ui);
  if(screen === "workout" && coachWorkout(ui.workoutId)) return renderCoachWorkoutEdit(root, c, ui);
  if(screen === "workouts" || screen === "workout"){ ui.screen = "workouts"; return renderCoachWorkouts(root, c, ui); }
  if(screen === "calendar") return renderCoachCalendar(root, c, ui);
  if(screen === "members" || screen === "member"){ ui.screen = "members"; return renderCoachMembers(root, c, ui); }
  ui.screen = "today"; return renderCoachToday(root, c, ui);
}

// CLASS SHEET — the morning screen. One row per member, one column per
// lift in today's workout. Tick who came, type the weights. Saves as she
// types; nothing re-renders under her fingers.
function renderCoachToday(root, c, ui){
  const k = /^\d{4}-\d{2}-\d{2}$/.test(ui.date || "") ? ui.date : todayKey(); ui.date = k;
  const w = coachPlanFor(k); const ex = w ? w.exercises : [];
  const here = c.members.filter(m => coachCame(m.id, k)).length;
  const row = (m) => { const on = coachCame(m.id, k); const rows = (c.logs[m.id] || {})[k] || [];
    return `<tr class="${on ? "on" : ""}" data-m="${m.id}">
      <th><label class="co-chk"><input type="checkbox" data-att="${m.id}" ${on ? "checked" : ""}><i></i><span>${escape(m.name)}</span></label></th>
      ${ex.map((e, i) => { const r = rows.find(x => x.name === e.name); const last = coachLastWeight(m.id, e.name, k);
        return `<td><input type="number" inputmode="decimal" step="any" min="0" max="2000" data-cell="${i}" value="${r && r.weight ? r.weight : ""}" placeholder="${last != null ? last : "–"}" ${on ? "" : "disabled"}></td>`; }).join("")}
      <td class="co-open"><button type="button" data-open="${m.id}" aria-label="Open ${escape(m.name)}">›</button></td></tr>`; };
  root.innerHTML = `
    ${coachHead(ui, `<button type="button" class="co-btn" id="coAddMember">+ Member</button>`)}
    <div class="co-datebar">
      <button type="button" class="co-ic" id="coPrev" aria-label="Previous day">‹</button>
      <div class="co-date"><b>${k === todayKey() ? "Today" : fmtDate(k)}</b><span>${k === todayKey() ? fmtDate(k) : ""}</span></div>
      <button type="button" class="co-ic" id="coNext" aria-label="Next day">›</button>
      ${k !== todayKey() ? `<button type="button" class="co-link" id="coToday">Today</button>` : ""}
    </div>
    <div class="co-panel co-wod">
      <div><span class="co-lbl">Class workout</span>
        <select id="coDayW"><option value="">No workout planned</option>${c.workouts.map(x => `<option value="${x.id}" ${w && w.id === x.id ? "selected" : ""}>${escape(x.name)}</option>`).join("")}</select></div>
      <div class="co-count"><b>${here}</b><span>of ${c.members.length} here</span></div>
    </div>
    ${!c.members.length ? `<div class="co-panel co-empty"><b>No members yet.</b><span>Add members, or load the demo gym from Settings to see the hub working.</span><button type="button" class="co-btn solid" id="coDemo">Load demo gym</button></div>`
    : `<div class="co-grid"><table class="co-table">
        <thead><tr><th>Member</th>${ex.map(e => `<th><b>${escape(e.name)}</b><span>${e.sets} × ${e.reps}</span></th>`).join("")}<th></th></tr></thead>
        <tbody>${c.members.map(row).join("")}</tbody></table></div>
      <p class="co-hint">${w ? `Tick who came, then type the top weight in ${unit()} for each lift. Grey numbers are what they lifted last time.` : "No workout is planned for this day. Pick one above, or tick members in and log lifts from their page."}</p>`}`;
  coachBindHead(root);
  root.querySelector("#coPrev").onclick = () => coachGo("today", { date: _coShift(k, -1) });
  root.querySelector("#coNext").onclick = () => coachGo("today", { date: _coShift(k, 1) });
  const td = root.querySelector("#coToday"); if(td) td.onclick = () => coachGo("today", { date: todayKey() });
  root.querySelector("#coDayW").addEventListener("change", (e) => { c.plan = c.plan || {}; if(e.target.value) c.plan[k] = e.target.value; else delete c.plan[k]; save(); renderCoach(); });
  const add = root.querySelector("#coAddMember"); if(add) add.addEventListener("click", () => openNameModal({ title:"New member", label:"Name", placeholder:"First and last name", cta:"Add member" }, (v) => { coachAddMember(v); renderCoach(); }));
  const demo = root.querySelector("#coDemo"); if(demo) demo.addEventListener("click", () => { coachLoadDemo(); renderCoach(); });
  root.querySelectorAll("[data-att]").forEach(cb => cb.addEventListener("change", () => { coachCheckIn(cb.getAttribute("data-att"), k, cb.checked); renderCoach(); }));
  root.querySelectorAll("[data-cell]").forEach(inp => inp.addEventListener("change", () => { const mId = inp.closest("tr").getAttribute("data-m"); const e = ex[+inp.getAttribute("data-cell")]; coachSetCell(mId, k, e.name, "weight", inp.value, e); }));
  root.querySelectorAll("[data-open]").forEach(b => b.addEventListener("click", () => coachGo("member", { memberId: b.getAttribute("data-open"), lift:null })));
}

// CALENDAR — the month plan. A weekday pattern fills the month in one go;
// any single day can be changed. Each cell shows the workout and how many
// came. Tap a day to open its class sheet.
function renderCoachCalendar(root, c, ui){
  const now = new Date(); const ym = /^\d{4}-\d{2}$/.test(ui.ym || "") ? ui.ym : now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0"); ui.ym = ym;
  const dates = coachMonthDates(ym); const first = dates[0]; const today = todayKey(); c.plan = c.plan || {};
  const shiftM = (n) => { const d = new Date(first.getFullYear(), first.getMonth() + n, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  // current pattern = the most common workout on each weekday this month
  const pat = [0,1,2,3,4,5,6].map(dow => { const cnt = {}; dates.filter(d => d.getDay() === dow).forEach(d => { const id = c.plan[todayKey(d)] || ""; cnt[id] = (cnt[id] || 0) + 1; }); return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || ""; });
  const cells = []; for(let i = 0; i < first.getDay(); i++) cells.push(`<div class="co-cal-x"></div>`);
  dates.forEach(d => { const k = todayKey(d); const w = coachWorkout(c.plan[k]); const n = c.members.filter(m => coachCame(m.id, k)).length;
    cells.push(`<button type="button" class="co-cal-d ${k === today ? "today" : ""} ${w ? "has" : ""}" data-day="${k}"><i>${d.getDate()}</i>${w ? `<b>${escape(w.name)}</b>` : ""}${n ? `<span>${n} came</span>` : ""}</button>`); });
  root.innerHTML = `
    ${coachHead(ui)}
    <div class="co-datebar">
      <button type="button" class="co-ic" id="coPrev" aria-label="Previous month">‹</button>
      <div class="co-date"><b>${first.toLocaleDateString(undefined, { month:"long", year:"numeric" })}</b></div>
      <button type="button" class="co-ic" id="coNext" aria-label="Next month">›</button>
    </div>
    <div class="co-panel">
      <span class="co-lbl">Weekly pattern for this month</span>
      <div class="co-pat">${["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((d, i) => `<label><span>${d}</span><select data-pat="${i}"><option value="">Off</option>${c.workouts.map(x => `<option value="${x.id}" ${pat[i] === x.id ? "selected" : ""}>${escape(x.name)}</option>`).join("")}</select></label>`).join("")}</div>
      <button type="button" class="co-btn solid" id="coFill">Fill the month</button>
    </div>
    <div class="co-cal"><div class="co-cal-h">${["S","M","T","W","T","F","S"].map(d => `<span>${d}</span>`).join("")}</div><div class="co-cal-g">${cells.join("")}</div></div>
    <p class="co-hint">Tap a day to open its class sheet, or change that one day's workout there.</p>`;
  coachBindHead(root);
  root.querySelector("#coPrev").onclick = () => coachGo("calendar", { ym: shiftM(-1) });
  root.querySelector("#coNext").onclick = () => coachGo("calendar", { ym: shiftM(1) });
  root.querySelector("#coFill").addEventListener("click", () => {
    if(!c.workouts.length){ toast("Create a workout first", "pink"); return coachGo("workouts"); }
    const pattern = {}; root.querySelectorAll("[data-pat]").forEach(sel => { pattern[+sel.getAttribute("data-pat")] = sel.value; });
    const n = coachFillMonth(ym, pattern); toast(`${n} class${n === 1 ? "" : "es"} planned`, "cyan"); renderCoach();
  });
  root.querySelectorAll("[data-day]").forEach(b => b.addEventListener("click", () => coachGo("today", { date: b.getAttribute("data-day") })));
}

// MEMBERS — a sortable table, like the sheet it replaces.
function renderCoachMembers(root, c, ui){
  const r = coachRange(ui.period || "month", todayKey(), ui.from, ui.to);
  const t = coachAllStats(r.cur), pt = r.prev ? coachAllStats(r.prev) : null;
  const q = (ui.q || "").toLowerCase(), sort = ui.sort || "name";
  let rows = c.members.filter(m => !q || m.name.toLowerCase().includes(q)).map(m => ({ m, s: coachStats(m.id, r.cur), last: coachLastVisit(m.id) || "" }));
  const key = { name:(x) => x.m.name.toLowerCase(), visits:(x) => -x.s.visits, last:(x) => x.last ? -Date.parse(x.last) : Infinity, volume:(x) => -x.s.volume, prs:(x) => -x.s.prs }[sort];
  rows.sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : a.m.name.localeCompare(b.m.name)));
  const th = (id, l, cls) => `<th class="${cls || ""}"><button type="button" class="${sort === id ? "on" : ""}" data-sort="${id}">${l}</button></th>`;
  const d = (cur, prev) => pt ? `<i>${_coDelta(cur, prev)} ${r.label}</i>` : `<i>${r.label}</i>`;
  root.innerHTML = `
    ${coachHead(ui, `<button type="button" class="co-btn" id="coAddMember">+ Member</button>`)}
    ${coachPeriodSeg(ui)}
    <div class="co-kpis">
      <div><span>Members</span><b>${t.members}</b><i>&nbsp;</i></div>
      <div><span>Visits</span><b>${t.visits}</b>${d(t.visits, pt && pt.visits)}</div>
      <div><span>Volume</span><b>${_coFmtK(t.volume)}<small> ${unit()}</small></b>${d(t.volume, pt && pt.volume)}</div>
      <div><span>PRs</span><b>${t.prs}</b>${d(t.prs, pt && pt.prs)}</div>
    </div>
    <label class="co-search">${HV_I.search}<input type="search" id="coQ" placeholder="Search members" value="${escape(ui.q || "")}" autocomplete="off"></label>
    <div class="co-grid"><table class="co-table co-list">
      <thead><tr>${th("name","Member")}${th("visits","Visits","n")}${th("last","Last visit","n")}${th("volume","Volume","n")}${th("prs","PRs","n")}</tr></thead>
      <tbody>${rows.map(({ m, s, last }) => `<tr data-member="${m.id}"><th><span class="co-av">${escape(coachInitials(m.name))}</span>${escape(m.name)}</th><td class="n">${s.visits}</td><td class="n">${last ? new Date(last + "T12:00:00").toLocaleDateString(undefined, { month:"short", day:"numeric" }) : "–"}</td><td class="n">${_coFmtK(s.volume)}</td><td class="n ${s.prs ? "pr" : ""}">${s.prs || "–"}</td></tr>`).join("") || `<tr><td colspan="5" class="co-none">${c.members.length ? "No member called that." : "No members yet."}</td></tr>`}</tbody>
    </table></div>`;
  coachBindHead(root); coachBindPeriod(root, ui);
  root.querySelector("#coAddMember").addEventListener("click", () => openNameModal({ title:"New member", label:"Name", placeholder:"First and last name", cta:"Add member" }, (v) => { const m = coachAddMember(v); toast("Added " + m.name, "cyan"); renderCoach(); }));
  root.querySelectorAll("[data-sort]").forEach(b => b.addEventListener("click", () => { ui.sort = b.getAttribute("data-sort"); save(); renderCoach(); }));
  root.querySelector("#coQ").addEventListener("input", (e) => { ui.q = e.target.value; const v = e.target.value; renderCoach(); const i2 = root.querySelector("#coQ"); if(i2){ i2.focus(); i2.setSelectionRange(v.length, v.length); } });
  root.querySelectorAll("[data-member]").forEach(tr => tr.addEventListener("click", () => coachGo("member", { memberId: tr.getAttribute("data-member"), lift:null })));
}

function renderCoachMember(root, c, ui){
  const m = coachMember(ui.memberId);
  const r = coachRange(ui.period || "month", todayKey(), ui.from, ui.to);
  const s = coachStats(m.id, r.cur), ps = r.prev ? coachStats(m.id, r.prev) : null;
  const allS = coachStats(m.id, ["0000-01-01", "9999-12-31"]); const log = coachLog(m.id); const prs = coachPRSet(m.id);
  const d = (cur, prev) => ps ? `<i>${_coDelta(cur, prev)} ${r.label}</i>` : `<i>${r.label}</i>`;
  const back = `<div class="co-top"><button type="button" class="co-ic" id="coBack" aria-label="Back">‹</button><h1>${escape(ui.lift || m.name)}</h1><div class="co-top-r">${ui.lift ? "" : `<button type="button" class="co-ic" id="coMore" aria-label="More">⋯</button>`}</div></div>`;

  if(ui.lift){
    const days = Object.keys(log).sort().reverse().map(k => ({ k, rows: (log[k] || []).filter(x => x.name === ui.lift) })).filter(x => x.rows.length);
    const L = allS.lifts[ui.lift];
    root.innerHTML = `${back}
      <p class="co-sub">${escape(m.name)} · ${days.length} session${days.length === 1 ? "" : "s"}</p>
      ${L ? `<div class="co-kpis two"><div><span>Heaviest</span><b>${L.best.weight || "BW"}<small>${L.best.weight ? " " + unit() : ""} × ${L.best.reps}</small></b><i>${fmtDate(L.best.date)}</i></div><div><span>Est. 1RM</span><b>${Math.round(L.est)}<small> ${unit()}</small></b><i>all time</i></div></div>` : ""}
      <div class="co-grid"><table class="co-table co-list"><thead><tr><th>Date</th><th class="n">Sets × reps</th><th class="n">Weight</th><th class="n">Volume</th></tr></thead>
      <tbody>${days.map(x => x.rows.map(y => `<tr class="${prs.has(x.k + "|" + ui.lift) ? "prrow" : ""}"><th>${fmtDate(x.k)}</th><td class="n">${y.sets} × ${y.reps}</td><td class="n">${y.weight || "BW"}${prs.has(x.k + "|" + ui.lift) ? " · PR" : ""}</td><td class="n">${_coFmtK(y.weight * y.reps * (y.sets || 1))}</td></tr>`).join("")).join("")}</tbody></table></div>`;
    root.querySelector("#coBack").onclick = () => coachGo("member", { lift:null });
    return;
  }
  const lifts = Object.values(s.lifts).sort((a, b) => b.volume - a.volume);
  root.innerHTML = `${back}
    <div class="co-actions"><button type="button" class="co-btn solid" id="coLogLift">Log a lift</button></div>
    ${coachPeriodSeg(ui)}
    <div class="co-kpis">
      <div><span>Visits</span><b>${s.visits}</b>${d(s.visits, ps && ps.visits)}</div>
      <div><span>Volume</span><b>${_coFmtK(s.volume)}<small> ${unit()}</small></b>${d(s.volume, ps && ps.volume)}</div>
      <div><span>Sets</span><b>${s.sets}</b>${d(s.sets, ps && ps.sets)}</div>
      <div><span>PRs</span><b>${s.prs}</b>${d(s.prs, ps && ps.prs)}</div>
    </div>
    <div class="co-h">Lifts</div>
    <div class="co-grid"><table class="co-table co-list"><thead><tr><th>Lift</th><th class="n">Best</th><th class="n">Est. 1RM</th><th class="n">Change</th><th class="n">Sessions</th></tr></thead>
      <tbody>${lifts.map(L => { const pL = ps && ps.lifts[L.name]; const ch = !ps ? "–" : !pL ? "new" : L.best.weight === pL.best.weight ? "same" : _coDelta(L.best.weight, pL.best.weight);
        return `<tr data-lift="${escape(L.name)}"><th>${escape(L.name)}</th><td class="n">${L.best.weight || "BW"} × ${L.best.reps}</td><td class="n">${Math.round(L.est) || "–"}</td><td class="n">${ch}</td><td class="n">${L.sessions}</td></tr>`; }).join("") || `<tr><td colspan="5" class="co-none">Nothing logged in this period.</td></tr>`}</tbody></table></div>
    <div class="co-h">Sessions</div>
    <div class="co-grid"><table class="co-table co-list"><thead><tr><th>Date</th><th>Workout</th><th class="n">Sets</th><th class="n">Volume</th></tr></thead>
      <tbody>${s.days.slice().reverse().slice(0, 60).map(D => { const w = coachPlanFor(D.date); return `<tr data-day="${D.date}" class="${D.prs.length ? "prrow" : ""}"><th>${fmtDate(D.date)}</th><td>${escape(w ? w.name : D.rows.map(x => x.name).slice(0, 2).join(", "))}${D.prs.length ? " · PR" : ""}</td><td class="n">${D.sets}</td><td class="n">${_coFmtK(D.volume)}</td></tr>`; }).join("") || `<tr><td colspan="4" class="co-none">No sessions in this period.</td></tr>`}</tbody></table></div>`;
  coachBindPeriod(root, ui);
  root.querySelector("#coBack").onclick = () => coachGo("members");
  root.querySelector("#coLogLift").addEventListener("click", () => openCoachLogModal(m.id));
  root.querySelectorAll("[data-lift]").forEach(tr => tr.addEventListener("click", () => coachGo("member", { lift: tr.getAttribute("data-lift") })));
  root.querySelectorAll("[data-day]").forEach(tr => tr.addEventListener("click", () => openCoachDayModal(m.id, tr.getAttribute("data-day"))));
  root.querySelector("#coMore").addEventListener("click", () => openModal(m.name, `
      <button type="button" class="btn btn-ghost" id="coRename">Rename</button>
      <button type="button" class="btn btn-pink" id="coRemove" style="margin-top:8px">Remove member</button>
      <div class="modal-foot"><button class="btn btn-ghost" data-close>Close</button></div>`, (mb) => {
    mb.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    mb.querySelector("#coRename").addEventListener("click", () => openNameModal({ title:"Rename", label:"Name", value:m.name, cta:"Save" }, (v) => { m.name = v.trim().slice(0, 40); save(); renderCoach(); }));
    mb.querySelector("#coRemove").addEventListener("click", () => confirmDestructive({ title:"Remove " + m.name + "?", body:"Their whole log goes with them.", cta:"Remove" }, () => { c.members = c.members.filter(x => x.id !== m.id); delete c.logs[m.id]; save(); coachGo("members"); }));
  }));
}

// Shared entry rows (log modal, day modal, workout editor): a labelled
// table, 16px inputs so iOS does not zoom and jump on focus.
function coachRowsHtml(rows, order){
  const col = { w:[unit(), "co-w", "decimal", "weight"], r:["Reps", "co-r", "numeric", "reps"], s:["Sets", "co-s", "numeric", "sets"] };
  return `<table class="co-edit"><thead><tr><th>Lift</th>${order.map(o => `<th>${col[o][0]}</th>`).join("")}<th></th></tr></thead><tbody id="coRows">${rows.map(r => coachRowHtml(r, order)).join("")}</tbody></table>`;
}
function coachRowHtml(r, order){
  const col = { w:["co-w", "decimal", r.weight || ""], r:["co-r", "numeric", r.reps || ""], s:["co-s", "numeric", r.sets || ""] };
  return `<tr class="co-row"><td><input type="text" list="coLib" class="co-name" value="${escape(r.name || "")}" placeholder="Pick or type" maxlength="60" autocomplete="off"></td>${order.map(o => `<td><input type="number" class="${col[o][0]}" value="${col[o][2]}" inputmode="${col[o][1]}" min="0" step="any"></td>`).join("")}<td><button type="button" class="co-del" aria-label="Remove row">×</button></td></tr>`;
}
function coachBindRows(root, order){
  const body = root.querySelector("#coRows");
  body.addEventListener("click", (e) => { const b = e.target.closest(".co-del"); if(b){ b.closest("tr").remove(); } });
  root.querySelector("#coAddRow").addEventListener("click", () => { body.insertAdjacentHTML("beforeend", coachRowHtml({ sets:3 }, order)); body.lastElementChild.querySelector(".co-name").focus(); });
}
const coachReadRows = (root) => [...root.querySelectorAll(".co-row")].map(r => ({ name: r.querySelector(".co-name").value, weight: r.querySelector(".co-w").value, reps: r.querySelector(".co-r").value, sets: r.querySelector(".co-s").value }));

function openCoachLogModal(memberId, dateKey){
  const m = coachMember(memberId); if(!m) return;
  openModal("Log a lift · " + m.name, `
    ${coachDatalist("coLib")}
    <label><span>Date</span><input type="date" id="coDate" value="${escape(dateKey || todayKey())}"></label>
    ${coachRowsHtml([{ sets:3 }], ["w","r","s"])}
    <button type="button" class="co-btn" id="coAddRow">+ Another lift</button>
    <div class="modal-foot"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-cyan" id="coSave">Save</button></div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    coachBindRows(root, ["w","r","s"]);
    root.querySelector("#coSave").addEventListener("click", () => {
      const n = coachLogRows(memberId, root.querySelector("#coDate").value || todayKey(), coachReadRows(root));
      if(!n){ toast("Add a lift with reps", "pink"); return; }
      closeModal(); toast(`Logged ${n} lift${n === 1 ? "" : "s"} for ${m.name}`, "cyan"); renderCoach();
    });
  });
}
function openCoachDayModal(memberId, dateKey){
  const m = coachMember(memberId); const log = coachLog(memberId); const rows = log[dateKey] || [];
  openModal(fmtDate(dateKey) + " · " + m.name, `
    ${coachDatalist("coLib")}
    ${coachRowsHtml(rows.length ? rows : [{ sets:3 }], ["w","r","s"])}
    <button type="button" class="co-btn" id="coAddRow">+ Another lift</button>
    <div class="modal-foot"><button class="btn btn-pink" id="coDelDay">Delete day</button><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-cyan" id="coSave">Save</button></div>
  `, (root) => {
    root.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    coachBindRows(root, ["w","r","s"]);
    root.querySelector("#coSave").addEventListener("click", () => { const fresh = coachReadRows(root); log[dateKey] = []; const n = coachLogRows(memberId, dateKey, fresh); if(!n){ delete log[dateKey]; delete coachAtt(dateKey)[memberId]; } save(); closeModal(); renderCoach(); });
    root.querySelector("#coDelDay").addEventListener("click", () => confirmDestructive({ title:"Delete this day?", body:`${fmtDate(dateKey)} for ${m.name}.`, cta:"Delete" }, () => { coachCheckIn(memberId, dateKey, false); closeModal(); renderCoach(); }));
  });
}

function renderCoachWorkouts(root, c, ui){
  c.plan = c.plan || {}; const uses = {}; Object.values(c.plan).forEach(id => { uses[id] = (uses[id] || 0) + 1; });
  root.innerHTML = `
    ${coachHead(ui, `<button type="button" class="co-btn" id="coNewW">+ Workout</button>`)}
    <div class="co-grid"><table class="co-table co-list"><thead><tr><th>Workout</th><th>Lifts</th><th class="n">On calendar</th></tr></thead>
      <tbody>${c.workouts.map(w => `<tr data-w="${w.id}"><th>${escape(w.name || "Untitled")}</th><td class="co-wrap">${w.exercises.map(e => `${escape(e.name)} ${e.sets}×${e.reps}`).join(" · ")}</td><td class="n">${uses[w.id] || 0}</td></tr>`).join("") || `<tr><td colspan="3" class="co-none">No saved workouts yet.</td></tr>`}</tbody></table></div>
    <p class="co-hint">Write each class workout once. Put it on the Calendar, and it appears on the class sheet that day.</p>`;
  coachBindHead(root);
  root.querySelector("#coNewW").addEventListener("click", () => { const w = { id: uid(), name: "", exercises: [] }; c.workouts.push(w); save(); coachGo("workout", { workoutId: w.id }); });
  root.querySelectorAll("[data-w]").forEach(tr => tr.addEventListener("click", () => coachGo("workout", { workoutId: tr.getAttribute("data-w") })));
}
function renderCoachWorkoutEdit(root, c, ui){
  const w = coachWorkout(ui.workoutId);
  root.innerHTML = `
    <div class="co-top"><button type="button" class="co-ic" id="coBack" aria-label="Back">‹</button><h1>${w.name ? escape(w.name) : "New workout"}</h1><div class="co-top-r"></div></div>
    ${coachDatalist("coLib")}
    <div class="co-panel">
      <label class="co-field"><span class="co-lbl">Workout name</span><input type="text" id="coWName" value="${escape(w.name)}" placeholder="Lower A, Upper A, Full body" maxlength="40"></label>
      ${coachRowsHtml(w.exercises.length ? w.exercises : [{ sets:3 }], ["s","r","w"])}
      <button type="button" class="co-btn" id="coAddRow">+ Another lift</button>
      <p class="co-hint">Weight is optional. Leave it blank and each member gets their own on the class sheet.</p>
      <div class="co-actions two"><button type="button" class="co-btn solid" id="coSaveW">Save workout</button><button type="button" class="co-btn danger" id="coDelW">Delete</button></div>
    </div>`;
  coachBindRows(root, ["s","r","w"]);
  const read = () => { w.name = root.querySelector("#coWName").value.trim().slice(0, 40); w.exercises = coachReadRows(root).map(e => ({ name: e.name.trim().slice(0, 60), sets: Math.max(1, Math.round(+e.sets || 3)), reps: Math.max(0, Math.round(+e.reps || 0)), weight: Math.max(0, +e.weight || 0) })).filter(e => e.name); };
  const drop = () => { c.workouts = c.workouts.filter(x => x !== w); Object.keys(c.plan || {}).forEach(k => { if(c.plan[k] === w.id) delete c.plan[k]; }); };
  root.querySelector("#coBack").onclick = () => { read(); if(!w.name && !w.exercises.length) drop(); save(); coachGo("workouts"); };
  root.querySelector("#coSaveW").addEventListener("click", () => { read(); if(!w.name){ toast("Give the workout a name", "pink"); return; } if(!w.exercises.length){ toast("Add at least one lift", "pink"); return; } save(); toast("Saved " + w.name, "cyan"); coachGo("workouts"); });
  root.querySelector("#coDelW").addEventListener("click", () => confirmDestructive({ title:"Delete this workout?", body:"It comes off the calendar. Sessions already logged keep their lifts.", cta:"Delete" }, () => { drop(); save(); coachGo("workouts"); }));
}

// Settings card + Home pill + More row all follow state.coach.enabled.
function renderCoachSetting(){
  const cb = document.getElementById("coachEnabled"); if(cb) cb.checked = coachOn();
  const row = document.getElementById("moreCoachRow"); if(row) row.classList.toggle("hidden", !coachOn());
  // Inside a real gym the hub is shared: loading the demo gym or clearing
  // it from one phone would hit every coach, so those two buttons go away.
  let inGym = false;
  try{ const g = cloudSignedIn() && cloudMeta().gym; inGym = !!(g && g.role !== "member"); }catch(e){ _report("coach setting gym", e); }
  ["coachDemoBtn", "coachClearBtn"].forEach(id => { const b = document.getElementById(id); if(b) b.classList.toggle("hidden", inGym); });
  const gc = document.getElementById("gptCard"); if(gc && CLOUD_CFG.hideGpt) gc.classList.add("hidden");
  const card = document.getElementById("coachCard"); if(!card || card._bound) return; card._bound = true;
  cb.addEventListener("change", () => { coachSt().enabled = cb.checked; save(); renderCoachSetting(); toast(cb.checked ? "Coach hub on — it is on Home" : "Coach hub off", "cyan"); });
  document.getElementById("coachDemoBtn").addEventListener("click", () => { coachSt().enabled = true; coachLoadDemo(); renderCoachSetting(); toast("Demo gym loaded", "cyan"); go("coach"); });
  document.getElementById("coachClearBtn").addEventListener("click", () => confirmDestructive({ title:"Clear all coach data?", body:"Every member, log and saved workout in the coach hub.", cta:"Clear" }, () => { state.coach = { enabled: coachOn(), members:[], logs:{}, workouts:[], plan:{}, att:{}, ui:{} }; save(); renderCoachSetting(); toast("Coach data cleared", "pink"); }));
}
onReady(() => { const row = document.getElementById("moreCoachRow"); if(row) row.classList.toggle("hidden", !coachOn()); });

// =================================================================
// CHATGPT LINK — /api/gpt (netlify/edge-functions/gpt.js + gpt-core.mjs)
// The phone stays the source of truth. After every save the app pushes a
// snapshot (debounced); ChatGPT reads that. ChatGPT writes by queueing
// entries; the app pulls them on open / foreground / every 90s and applies
// each one through the SAME write paths the UI uses (logSession, meals,
// setPlanLines), then acks. One token, set once in Settings; the same
// token is the GPT Action's API key. Never put the token in code.
// =================================================================
const GPT_BASE = "/api/gpt";
function gptCfg(){ if(!state.gpt) state.gpt = { token: "", lastPush: null, lastPull: null, applied: [] }; return state.gpt; }
function gptOn(){ const g = state.gpt; return !!(g && g.token && g.token.length >= 16); }
function gptHeaders(){ return { "content-type": "application/json", "authorization": "Bearer " + gptCfg().token }; }

let _gptPushT = null, _gptPushing = false, _gptDirty = false;
function _gptSchedulePush(){
  if(!gptOn()) return;
  _gptDirty = true;
  clearTimeout(_gptPushT);
  _gptPushT = setTimeout(gptPush, 4000);
}
async function gptPush(){
  if(!gptOn() || !navigator.onLine) return false;
  if(_gptPushing){ _gptDirty = true; return false; }
  _gptPushing = true; _gptDirty = false;
  try{
    const snap = Object.assign({}, state); delete snap.exPhotos; delete snap.gpt;
    const res = await fetch(GPT_BASE + "/state", { method: "PUT", headers: gptHeaders(), body: JSON.stringify({ state: snap, today: todayKey() }) });
    if(!res.ok){ const j = await res.json().catch(() => ({})); throw new Error(j.error || ("HTTP " + res.status)); }
    gptCfg().lastPush = new Date().toISOString(); gptCfg().lastError = null;
    try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){ _report("gpt save", e); }
    _gptRenderStatus();
    return true;
  }catch(e){
    gptCfg().lastError = String(e.message || e); _report("gpt push", e); _gptRenderStatus();
    return false;
  }finally{
    _gptPushing = false;
    if(_gptDirty) _gptSchedulePush();
  }
}

// Apply ONE queued entry. Same shape as the brain-dump result, same write
// paths. Returns the number of items written.
function applyGptAction(a){
  if(!a || typeof a !== "object") return 0;
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(a.date || "") ? a.date : todayKey();
  const day = dayObj(dateKey);
  let n = 0;
  ["breakfast","lunch","dinner","snacks"].forEach(slot => {
    ((a.meals || {})[slot] || []).forEach(it => {
      if(!it || !it.name) return;
      day.meals[slot].push({ id: uid(), name: String(it.name), serving: it.serving || "", cal: Math.round(+it.cal || 0), p: +it.p || 0, c: +it.c || 0, f: +it.f || 0, src: "chatgpt" });
      if(typeof _trackRecent === "function") _trackRecent({ name: it.name, serving: it.serving, cal: it.cal, p: it.p, c: it.c, f: it.f });
      n++;
    });
  });
  (a.sessions || []).forEach(s => {
    if(!s) return;
    const note = "ChatGPT" + (s.name ? " · " + s.name : "") + (a.note ? " · " + a.note : "");
    if(!(s.lifts || []).length){
      logSession(dateKey, { name: s.name || "Session", lift: s.name || "Session", weight: 0, reps: 0, sets: 1,
        type: s.type === "cardio" ? "cardio" : (s.type || "wod"), durationMin: s.duration_min || null, notes: note }, { quiet: true });
      n++;
    } else {
      (s.lifts || []).forEach(l => (l.sets || []).forEach(st => {
        logSession(dateKey, { name: l.exercise, lift: l.exercise, weight: +st.weight || 0, reps: +st.reps || 0, sets: 1, type: "strength", notes: note }, { quiet: true });
        n++;
      }));
    }
  });
  if(+a.water_oz > 0){ day.water = (day.water || 0) + (+a.water_oz); n++; }
  if(+a.weight > 0){
    if(!state.weights) state.weights = [];
    const cur = state.weights.find(w => w.date === dateKey);
    if(cur) cur.val = +a.weight; else state.weights.push({ date: dateKey, val: +a.weight });
    state.weights.sort((x, y) => x.date < y.date ? -1 : 1);
    n++;
  }
  if(a.plan && Array.isArray(a.plan.lines)){
    const fresh = a.plan.lines.filter(t => typeof t === "string" && t.trim()).map(t => ({ id: uid(), text: t.trim(), done: false }));
    const lines = a.plan.mode === "replace" ? fresh : planLinesFor(dateKey).concat(fresh);
    setPlanLines(dateKey, lines);
    n++;
  }
  return n;
}

let _gptPulling = false;
async function gptPull(){
  if(!gptOn() || !navigator.onLine || _gptPulling) return;
  _gptPulling = true;
  try{
    const res = await fetch(GPT_BASE + "/actions", { headers: gptHeaders() });
    if(!res.ok){ const j = await res.json().catch(() => ({})); throw new Error(j.error || ("HTTP " + res.status)); }
    const j = await res.json();
    const g = gptCfg(); g.applied = Array.isArray(g.applied) ? g.applied : [];
    const pending = (j.pending || []).filter(p => p && p.id && !g.applied.includes(p.id));
    let items = 0; const ids = [];
    pending.forEach(p => {
      try{ items += applyGptAction(p.action); }catch(e){ _report("gpt apply", e); }
      ids.push(p.id); g.applied.push(p.id);
    });
    (j.pending || []).forEach(p => { if(p && p.id && !ids.includes(p.id) && g.applied.includes(p.id)) ids.push(p.id); }); // re-ack anything acked before but still there
    if(g.applied.length > 300) g.applied = g.applied.slice(-300);
    g.lastPull = new Date().toISOString(); g.lastError = null;
    if(ids.length){
      await fetch(GPT_BASE + "/actions/ack", { method: "POST", headers: gptHeaders(), body: JSON.stringify({ ids }) }).catch(e => _report("gpt ack", e));
    }
    if(items){ save(); renderAll(); toast(`Added ${items} item${items === 1 ? "" : "s"} from ChatGPT`, "cyan"); }
    else { try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){ _report("gpt save", e); } }
    _gptRenderStatus();
  }catch(e){
    gptCfg().lastError = String(e.message || e); _report("gpt pull", e); _gptRenderStatus();
  }finally{ _gptPulling = false; }
}

function _gptAgo(iso){
  if(!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if(m < 1) return "just now"; if(m < 60) return m + " min ago";
  const h = Math.round(m / 60); if(h < 48) return h + " hr ago";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function _gptRenderStatus(){
  const el = document.getElementById("gptStatus"); if(!el) return;
  const g = state.gpt || {};
  if(!gptOn()){ el.textContent = "off"; el.className = "card-meta"; return; }
  el.className = "card-meta" + (g.lastError ? " is-err" : " is-on");
  el.textContent = g.lastError ? ("error: " + g.lastError) : ("on · sent " + _gptAgo(g.lastPush) + " · checked " + _gptAgo(g.lastPull));
}
function renderGptLink(){
  const card = document.getElementById("gptCard"); if(!card) return;
  const inp = document.getElementById("gptToken");
  if(inp && document.activeElement !== inp) inp.value = gptOn() ? "••••••••••••••••" : "";
  const link = document.getElementById("gptSpecUrl");
  if(link){ const u = location.origin + GPT_BASE + "/openapi.json"; link.textContent = u; link.href = u; }
  card.classList.toggle("is-on", gptOn());
  _gptRenderStatus();
  if(card._bound) return; card._bound = true;
  document.getElementById("gptForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = (inp.value || "").trim();
    if(v.startsWith("••")) { toast("Token unchanged", "cyan"); return; }
    if(v.length < 16){ toast("Token must be at least 16 characters", "pink"); return; }
    gptCfg().token = v; gptCfg().lastError = null; save();
    renderGptLink(); toast("ChatGPT link on", "cyan");
    gptPush().then(ok => { if(ok) gptPull(); });
  });
  document.getElementById("gptSyncBtn").addEventListener("click", async () => {
    if(!gptOn()){ toast("Paste the token first", "pink"); return; }
    toast("Syncing…", "cyan"); const ok = await gptPush(); if(ok) await gptPull();
    if(ok && !gptCfg().lastError) toast("Synced", "cyan");
  });
  document.getElementById("gptOffBtn").addEventListener("click", () => {
    state.gpt = { token: "", lastPush: null, lastPull: null, applied: [] }; save(); renderGptLink(); toast("ChatGPT link off", "pink");
  });
}
onReady(() => {
  if(gptOn()) setTimeout(() => { gptPull(); if(!gptCfg().lastPush) gptPush(); }, 1500);
  document.addEventListener("visibilitychange", () => { if(document.visibilityState === "visible" && gptOn()) gptPull(); });
  setInterval(() => { if(document.visibilityState === "visible" && gptOn()) gptPull(); }, 90 * 1000);
  window.addEventListener("online", () => { if(gptOn()){ gptPush(); gptPull(); } });
});

// =================================================================
// TEST SEAM — the only thing this IIFE exposes. Pure functions only, so
// the smoke suite can assert on the maths without the UI in the way.
// Never put state mutators here.
// =================================================================
window.__bermo = {
  save,
  profileHeightIn,
  profileAgeYears,
  activityFor: (k) => autoComputeActivity(k),
  parseMovementText,
  parseWorkoutText,
  logSession,
  designGoalPlan,
  buildProgram,
  readHeightField,
  parseHealthNote,
  subMusclesForExercise,
  emphasisForExercise,
  emphCredit,
  partCreditsForExercise,
  subCoverageForRange,
  whyTags,
  foodTags,
  _pearson,
};


// =================================================================

// PIPELINES — explicit composition (replaces the old wrapper chains).

// Order preserved from the original patch application order.

// =================================================================

function renderSettings(){
  renderSettingsBase();
  renderAISetup();
  try{ renderCoachSetting(); }catch(e){ _report("coach setting", e); }
  try{ renderGptLink(); }catch(e){ _report("gpt link", e); }
  try{ renderAccount(); }catch(e){ _report("account", e); }
  try{ renderDiagnostics(); }catch(e){ _report("diag", e); }
}

// ---- DIAGNOSTICS: what the app knows about itself. Read-only; the two
// buttons copy a text report or download the whole state as JSON.
function _diagReport(){
  const errs = window.__errs || [];
  let bytes = 0;
  try{ bytes = (localStorage.getItem(KEY) || "").length; }catch(e){}
  const days = Object.keys(state.days || {}).length;
  const sessions = Object.values(state.days || {}).reduce((n, d) => n + ((d.sessions || []).length), 0);
  const lines = [
    "Bermo Tracker diagnostics",
    "version: " + (document.getElementById("appVer") ? document.getElementById("appVer").textContent.trim() : "?"),
    "schema: " + (state.schema || "?") + " (app " + SCHEMA + ")",
    "storage: " + (bytes / 1024).toFixed(0) + " KB",
    "days logged: " + days + "  sessions: " + sessions,
    "units: " + ((state.profile || {}).units || "imperial"),
    "online: " + navigator.onLine + "  sw: " + ("serviceWorker" in navigator),
    "ua: " + navigator.userAgent,
    "",
    "errors (" + errs.length + "):"
  ].concat(errs.map(e => new Date(e.t).toLocaleString() + "  [" + e.where + "]  " + e.msg));
  return lines.join("\n");
}
function renderDiagnostics(){
  const body = document.getElementById("diagBody"), meta = document.getElementById("diagMeta");
  if(!body) return;
  const errs = window.__errs || [];
  let bytes = 0;
  try{ bytes = (localStorage.getItem(KEY) || "").length; }catch(e){}
  if(meta) meta.textContent = errs.length ? errs.length + " error" + (errs.length === 1 ? "" : "s") + " this session" : "no errors this session";
  const rows = [
    ["Schema", (state.schema || "?") + " of " + SCHEMA],
    ["Storage used", (bytes / 1024).toFixed(0) + " KB of ~5,000 KB"],
    ["Days with data", String(Object.keys(state.days || {}).length)],
    ["Offline ready", ("serviceWorker" in navigator && navigator.serviceWorker.controller) ? "yes" : "not yet"]
  ];
  body.innerHTML = `<div class="diag-grid">${rows.map(r => `<div class="diag-row"><span>${escape(r[0])}</span><b>${escape(r[1])}</b></div>`).join("")}</div>` +
    (errs.length ? `<ul class="diag-errs">${errs.slice(-8).reverse().map(e => `<li><span>${escape(new Date(e.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true }))}</span><em>${escape(e.where)}</em>${escape(e.msg)}</li>`).join("")}</ul>` : "");
  const copy = document.getElementById("diagCopyBtn"), exp = document.getElementById("diagExportBtn");
  if(copy && !copy._bound){ copy._bound = true; copy.addEventListener("click", async () => {
    try{ await navigator.clipboard.writeText(_diagReport()); toast("Report copied"); }
    catch(e){ _report("diag copy", e); toast("Could not copy"); }
  }); }
  if(exp && !exp._bound){ exp._bound = true; exp.addEventListener("click", () => {
    try{
      const blob = new Blob([JSON.stringify(state)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "bermo-tracker-" + todayKey() + ".json";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }catch(e){ _report("diag export", e); toast("Export failed"); }
  }); }
}

function renderBody(){
  renderBodyBase();
  try{ renderBodyComp(); }catch(e){ console.warn("body comp", e); }
  try{ renderBodyTopStats(); }catch(e){ console.warn("body top", e); }
}

function renderFitness(){
  try{ renderProgramCallout(); }catch(e){ console.warn("prog callout", e); }
  renderFitnessBase();
  renderLiftsList();
  renderBodyCoverage();
  try{ renderFitTotals(); }catch(e){ console.warn("fit totals", e); }
  try{ renderFitWeekList(); }catch(e){ console.warn("fit week", e); }
  try{ renderFitDayCard(); }catch(e){ console.warn("fit day", e); }
  try{ renderSessionCard(); }catch(e){ console.warn("session card", e); }
  try{ renderPrCallout(); }catch(e){ console.warn("pr callout", e); }
  try{ renderPrList(); }catch(e){ console.warn("pr list", e); }
  try{ renderMuscleMap(); }catch(e){ console.warn("muscle map", e); }
  try{ renderFitProgress(); }catch(e){ console.warn("fit progress", e); }
  try{ renderFitTopStats(); }catch(e){ console.warn("fit top", e); }
  try{ renderMonthCalendar(); }catch(e){ console.warn("calendar", e); }
  try{ applyFitSub(); }catch(e){ console.warn("fit subnav", e); }
}

function renderDashboard(){
  // v60: Home IS the dashboard. The legacy dashboard DOM and its renders
  // were removed with an orphan sweep.
  try{ renderHome(); }catch(e){ _report("home", e); }
}

function openLiftDetail(lift){
  openLiftDetailBase(lift);
  openLiftDetailStep_OpenLiftDetail(lift);
}


function drawActivityRings(){
  drawActivityRingsBase();
  drawActivityRingsStep_DrawRingsForStrip();
}


function renderDetailView(){
  renderDetailViewBase();
  ensureMetricTabs();
}


function go(tab){
  goBase(tab);
  goStep_GoForTrends(tab);
}

function renderTrends(){
  renderTrendsBase();
  try{ renderBigPicture(); }catch(e){ console.warn("big picture", e); }
  try{ renderWhy(); }catch(e){ console.warn("why", e); }
  try{ renderNotesCard(); }catch(e){ console.warn("notes", e); }
  try{ renderSubMuscles(); }catch(e){ console.warn("sub muscles", e); }
  try{ renderFoodQuality(); }catch(e){ console.warn("food quality", e); }
  try{ renderBodyPartTrends(); }catch(e){ console.warn("bp trends", e); }
  try{ renderCorrelations(); }catch(e){ console.warn("correlations", e); }
  renderTrendsStep_RenderTrendsForSym();
}

function renderNutrition(){
  renderNutritionBase();
  try{ renderDiary(); }catch(e){ console.warn("diary", e); }
  renderNutritionStep_RenderNutritionForFlags(); // decorates diary items — must follow renderDiary
  renderDetail();
  try{ renderNutTopStats(); }catch(e){ console.warn("nut top", e); }
  try{ renderNutrientsTable(); }catch(e){ console.warn("nutrients", e); }
  try{ renderMicros(); }catch(e){ console.warn("micros", e); }
  try{ renderMacroCalc("nutMacroCalc"); }catch(e){ console.warn("macro calc", e); }
  try{
    if(window._nutSub === "calories") renderCalSub();
    else if(window._nutSub === "macros") renderMacroSub();
  }catch(e){ console.warn("nut sub", e); }
}

// ---------- DEMO SEED ----------
// The demo gym, plus one member's own app filled from her class history,
// so both sides of the product have something real-looking to tap.
function demoSeed(){
  const c = coachSt(); c.enabled = true; coachLoadDemo();
  const maya = c.members.find(m => m.name === "Maya Chen") || c.members[0];
  const t = todayKey(), day = dayObj(t);
  const food = [["breakfast","Greek yogurt, berries, granola",320,24,38,8],["breakfast","Coffee with milk",60,3,5,3],["lunch","Chicken burrito bowl",560,44,58,16],["snacks","Protein shake",160,30,4,3]];
  food.forEach(([slot, name, cal, p, cb, f]) => day.meals[slot].push({ id: uid(), name, cal, p, c: cb, f, qty: 1 }));
  day.water = 48;
  // this morning's class: most of the room is in, weights typed
  const wid = c.plan[t], w = c.workouts.find(x => x.id === wid);
  if(w){ c.members.slice(0, 5).forEach((m, i) => { if(i === 2) return; coachAtt(t)[m.id] = true;
    const prev = Object.keys(c.logs[m.id] || {}).sort().reverse().map(k => c.logs[m.id][k]);
    coachLog(m.id)[t] = w.exercises.map(e => { let last = 0; for(const rows of prev){ const hit = rows.find(r => r.name === e.name); if(hit){ last = hit.weight; break; } } return { name: e.name, sets: e.sets, reps: e.reps, weight: last }; }); }); }
  else c.ui.screen = "calendar";
  // Maya's own app = her class history, and her week = the gym's plan on her days
  const log = (maya && c.logs[maya.id]) || {};
  Object.keys(log).sort().forEach(k => log[k].filter(r => r.weight > 0 || /pull-up/i.test(r.name)).forEach(r => logSession(k, { name: r.name, type:"strength", weight: r.weight, reps: r.reps, sets: r.sets }, { quiet:true })));
  const ws = weekStart(new Date());
  for(let i = 0; i < 7; i++){ const d = new Date(ws.getTime()); d.setDate(d.getDate() + i); const k = todayKey(d); const pw = c.workouts.find(x => x.id === c.plan[k]);
    if(pw && (log[k] || (k > t && [1, 3, 5].includes(d.getDay())))) setPlanLines(k, [{ text: pw.name + " class", done: !!log[k] }].concat(pw.exercises.slice(0, 3).map(e => ({ text: e.name, done: !!log[k] })))); }
  save();
  go(/[?&]view=member\b/.test(location.search) ? "dashboard" : "coach");
}
if(DEMO) onReady(demoSeed);

// =================================================================
// ACCOUNTS + CLOUD (v69) — Supabase
// Off unless tracker/cloud-config.js holds a project URL and anon key, and
// never on in demo mode. With it off the app behaves exactly as before:
// one browser, no server.
//
// With it on: a person signs in with an email code. Their log is kept in
// this browser (so the gym basement with no signal still works) AND saved
// to their account, split into small documents; two phones are merged, not
// overwritten. A coach's hub belongs to the GYM, not to the coach's phone:
// every coach of that gym sees the same roster and class, and a member who
// joins gets their own class lifts in their own log. Rules and merge logic
// are in tracker/cloud-core.js; the database and its access rules are in
// supabase/migrations/. What each person can see is enforced by the
// database, not by this file.
//
// Storage keys:
//   bermo.cloud.uid            who is signed in on this device (chooses KEY)
//   bermo.tracker.u.<uid>      that person's log
//   bermo.cloud.sync.<uid>     sync bookkeeping (revisions seen, gym, cursor)
//   bermo.cloud.auth           the sign-in session (managed by supabase-js)
// =================================================================
const CC = window.BERMO_CLOUD_CORE || null;
const CLOUD_CFG = window.BERMO_CLOUD || {};
function cloudConfigured(){ return !DEMO && !!CC && !!(CLOUD_CFG.url && CLOUD_CFG.anonKey); }
function cloudSignedIn(){ return cloudConfigured() && !!CLOUD_UID; }
const CLOUD_SYNC_KEY = "bermo.cloud.sync." + CLOUD_UID;

let _cloudMeta = null;
function cloudMeta(){
  if(_cloudMeta) return _cloudMeta;
  let m = null;
  try{ m = JSON.parse(localStorage.getItem(CLOUD_SYNC_KEY) || "null"); }catch(e){ _report("cloud meta", e); }
  m = (m && typeof m === "object") ? m : {};
  m.user = m.user || { shadow: {}, cursor: null };
  m.user.shadow = m.user.shadow || {};
  m.gymDocs = m.gymDocs || {}; m.applied = m.applied || {}; m.gyms = m.gyms || [];
  return (_cloudMeta = m);
}
function cloudMetaSave(){
  if(!CLOUD_UID) return;
  try{ localStorage.setItem(CLOUD_SYNC_KEY, JSON.stringify(cloudMeta())); }catch(e){ _report("cloud meta save", e); }
}

let _sbP = null;
function cloudClient(){
  if(_sbP) return _sbP;
  _sbP = new Promise((resolve, reject) => {
    if(window.__bermoTestClient) return resolve(window.__bermoTestClient);
    const make = () => {
      try{
        resolve(window.supabase.createClient(CLOUD_CFG.url, CLOUD_CFG.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "bermo.cloud.auth" },
        }));
      }catch(e){ _sbP = null; reject(e); }
    };
    if(window.supabase && window.supabase.createClient) return make();
    const s = document.createElement("script");
    s.src = "./vendor/supabase.js?v=2.109.0";
    s.onload = make;
    s.onerror = () => { _sbP = null; reject(new Error("Could not load sign-in. Check your connection.")); };
    document.head.appendChild(s);
  });
  return _sbP;
}
async function cloudRpc(name, args){
  const sb = await cloudClient();
  const { data, error } = await sb.rpc(name, args || {});
  if(error) throw new Error(error.message || String(error));
  return data;
}

// ---- sync ---------------------------------------------------------
let _cloudBusy = false, _cloudAgain = false, _cloudT = null, _cloudErr = null, _cloudNeedsUpdate = false, _cloudGymsAt = 0;
function _cloudSchedule(ms){
  if(!cloudSignedIn()) return;
  clearTimeout(_cloudT);
  _cloudT = setTimeout(() => { cloudSync(); }, ms == null ? 3000 : ms);
}
// Never redraw under someone's fingers: a coach typing a weight or a member
// mid-workout keeps their screen until they pause.
function _cloudUiBusy(){
  const a = document.activeElement;
  if(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
  return !!document.querySelector("#modal.open, .workout-overlay.open, #detailOverlay.open, #fabSheet.open");
}
let _cloudRenderT = null, _cloudRenderTries = 0;
function _cloudRenderSoon(){
  clearTimeout(_cloudRenderT);
  if(_cloudUiBusy() && _cloudRenderTries < 120){ _cloudRenderTries++; _cloudRenderT = setTimeout(_cloudRenderSoon, 2500); return; }
  _cloudRenderTries = 0;
  try{ if(state.profile.onboarded) renderAll(); }catch(e){ _report("cloud render", e); }
}

function _cloudApplyMemberRows(meta){
  if(!meta.gym || meta.gym.role !== "member" || !meta.gym.memberId) return 0;
  const todo = CC.planMemberApply(meta.gymDocs, meta.gym.memberId, meta.applied, todayKey());
  todo.forEach(it => {
    const day = state.days[it.date];
    // only rows this feature wrote (gymKey) are ever removed
    if(day && Array.isArray(day.sessions)){
      for(let i = day.sessions.length - 1; i >= 0; i--){ if(day.sessions[i] && day.sessions[i].gymKey === it.key) day.sessions.splice(i, 1); }
    }
    it.rows.forEach(r => logSession(it.date, { name: String(r.name).slice(0, 60), type: "strength", weight: +r.weight || 0, reps: +r.reps || 0,
      sets: Math.min(50, Math.max(1, Math.round(+r.sets || 1))), notes: "Class", src: "gym", gymKey: it.key }, { quiet: true }));
    if(it.hash) meta.applied[it.key] = it.hash; else delete meta.applied[it.key];
  });
  return todo.length;
}

async function _cloudSyncGym(meta){
  let changed = 0;
  if(!_cloudGymsAt || Date.now() - _cloudGymsAt > 5 * 60000){
    meta.gyms = (await cloudRpc("my_gyms")) || [];
    _cloudGymsAt = Date.now();
  }
  const g = meta.gyms.find(x => x.role !== "member") || meta.gyms[0] || null;
  if(!g){
    if(meta.gym){
      // access ended (removed, or the gym closed): the roster leaves this phone
      if(meta.gym.role !== "member"){ state.coach = { enabled: false, members: [], logs: {}, workouts: [], ui: {} }; changed++; }
      meta.gym = null; meta.gymDocs = {};
    }
    return changed;
  }
  const staff = g.role !== "member";
  const sameSpace = meta.gym && meta.gym.id === g.id && (meta.gym.role !== "member") === staff;
  if(!sameSpace){
    const mine = meta.gym && meta.gym.id === g.id && meta.gym.fresh;   // just created here: upload this phone's hub
    if(staff && !mine){
      const c = state.coach;
      if(c && ((c.members || []).length || (c.workouts || []).length)){
        // a hub that was on this phone before joining is set aside, never mixed into a real gym
        try{ localStorage.setItem("bermo.coach.backup." + Date.now(), JSON.stringify(c)); }catch(e){ _report("coach backup", e); }
      }
      state.coach = { enabled: true, members: [], logs: {}, workouts: [], ui: (c && c.ui) || {} };
      changed++;
    }
    meta.gym = { id: g.id, shadow: {}, cursor: null };
    meta.gymDocs = {}; meta.applied = {};
  }
  meta.gym.role = g.role; meta.gym.name = g.name; meta.gym.memberId = g.member_id || null; delete meta.gym.fresh;
  const sp = {
    merge: CC.mergeGymDoc, shadow: meta.gym.shadow, cursor: meta.gym.cursor, canPush: staff,
    pull: (since, limit) => cloudRpc("pull_gym_docs", { p_gym: g.id, p_since: since, p_limit: limit }),
    push: (batch) => cloudRpc("push_gym_docs", { p_gym: g.id, p_docs: batch }),
  };
  if(staff){
    const c = coachSt();
    if(!c.enabled){ c.enabled = true; changed++; }
    sp.getDocs = () => CC.coachToGymDocs(coachSt());
    sp.applyDoc = (d) => CC.applyGymDoc(coachSt(), d);
  } else {
    sp.getDocs = () => meta.gymDocs;
    sp.applyDoc = (d) => { const id = CC.idOf(d); if(d.deleted) delete meta.gymDocs[id]; else meta.gymDocs[id] = { kind: d.kind, key: d.key, data: d.data }; };
  }
  const st = await CC.syncSpace(sp);
  meta.gym.cursor = sp.cursor;
  changed += st.applied;
  if(!staff) changed += _cloudApplyMemberRows(meta);
  return changed;
}

async function cloudSync(){
  if(!cloudSignedIn()){ return false; }
  if(!navigator.onLine){ _cloudRenderStatus(); return false; }
  if(_cloudBusy){ _cloudAgain = true; return false; }
  _cloudBusy = true; _cloudAgain = false;
  const meta = cloudMeta();
  let changed = 0, ok = false;
  try{
    const sb = await cloudClient();
    const s = await sb.auth.getSession();
    const sess = s && s.data && s.data.session;
    if(!sess || !sess.user || sess.user.id !== CLOUD_UID){ meta.signedOut = true; throw new Error("Sign in again to keep saving"); }
    meta.signedOut = false; meta.email = sess.user.email || meta.email || "";
    const sp = {
      getDocs: () => CC.stateToUserDocs(state), applyDoc: (d) => CC.applyUserDoc(state, d), merge: CC.mergeUserDoc, schema: SCHEMA,
      shadow: meta.user.shadow, cursor: meta.user.cursor,
      allowMassDelete: !!meta.wipe, lostLocal: () => !state.profile.onboarded,
      pull: (since, limit) => cloudRpc("pull_user_docs", { p_since: since, p_limit: limit }),
      push: (batch) => cloudRpc("push_user_docs", { p_docs: batch }),
    };
    const st = await CC.syncSpace(sp);
    meta.user.cursor = sp.cursor; meta.wipe = false;
    changed += st.applied;
    _cloudNeedsUpdate = !!st.needsUpdate;
    if(st.skipped && st.skipped.length) _report("cloud", "too large to save: " + st.skipped.join(", "));
    changed += await _cloudSyncGym(meta);
    meta.last = new Date().toISOString(); meta.synced = true;
    _cloudErr = null; ok = true;
  }catch(e){
    _cloudErr = String(e && e.message || e).slice(0, 160); _report("cloud sync", e);
  }finally{
    _cloudBusy = false;
    cloudMetaSave();
    if(changed){
      try{ state = migrate(state); }catch(e){ _report("cloud migrate", e); }
      try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){ save(); }
      _cloudRenderSoon();
    }
    _cloudRenderStatus();
    if(_cloudAgain) _cloudSchedule(1500);
  }
  return ok;
}
function _cloudPending(){
  try{
    const m = cloudMeta();
    if(CC.planPush(CC.stateToUserDocs(state), m.user.shadow, SCHEMA).out.length) return true;
    if(m.gym && m.gym.role !== "member" && CC.planPush(CC.coachToGymDocs(coachSt()), m.gym.shadow, SCHEMA).out.length) return true;
  }catch(e){ _report("cloud pending", e); }
  return false;
}

// ---- sign in / out --------------------------------------------------
// One signed-out form, used by Settings → Account and by the welcome
// screen. Stages:
//   signin  email + password
//   create  email + new password  (then a code, if the project confirms emails)
//   reset   email                 (then a code + a new password)
//   code    the emailed 6 digit code
// The username IS the email. "Get a new password" doubles as "which email
// did I use": it says plainly when no account uses the email typed.
// There is deliberately no stored password hint: a hint has to be shown to
// anyone who types the email, so it hands a stranger a clue to someone
// else's health log. "Show password" and an always-available reset do the
// same job safely.
let _acctStage = "signin", _acctEmail = "", _acctBusy = false, _acctCode = null, _acctCodeFor = "reset";
const _acctEmailOk = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
function _authMsg(error, fallback){
  const m = String((error && error.message) || "").toLowerCase();
  if(/invalid login credentials/.test(m)) return "That email and password do not match. Check both, or get a new password.";
  if(/already registered|already exists|already been registered/.test(m)) return "An account already uses that email. Sign in, or get a new password.";
  if(/signups not allowed|user not found/.test(m)) return "No account uses that email. Check the spelling or try another email.";
  if(/rate limit|too many|security purposes/.test(m)) return "Too many tries. Wait a minute, then try again.";
  if(/(expired|invalid)/.test(m) && /(token|otp|code)/.test(m)) return "That code did not work. Check it, or send a new one.";
  if(/password/.test(m) && /(least|short|weak|characters)/.test(m)) return "Use a password with at least 8 characters.";
  if(/not confirmed/.test(m)) return "This email is not confirmed yet. Tap Get a new password to get a code.";
  return (error && error.message) || fallback;
}
async function cloudSignInPassword(email, password){
  const sb = await cloudClient();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if(error || !data || !data.user) throw new Error(_authMsg(error, "Could not sign in"));
  await cloudAdopt(data.user);
}
// true = signed in already; false = a confirmation code is on its way.
async function cloudCreateAccount(email, password){
  const sb = await cloudClient();
  const { data, error } = await sb.auth.signUp({ email, password });
  if(error) throw new Error(_authMsg(error, "Could not create the account"));
  const u = data && data.user;
  if(u && Array.isArray(u.identities) && u.identities.length === 0) throw new Error(_authMsg({ message: "already registered" }));
  if(u && data.session){ await cloudAdopt(u); return true; }
  return false;
}
async function cloudSendReset(email){
  const sb = await cloudClient();
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if(error) throw new Error(_authMsg(error, "Could not send the code"));
}
async function cloudFinishCode(email, code, newPassword){
  const sb = await cloudClient();
  const { data, error } = await sb.auth.verifyOtp({ email, token: code, type: _acctCodeFor === "signup" ? "signup" : "email" });
  if(error || !data || !data.user) throw new Error(_authMsg(error || { message: "invalid token" }, "That code did not work"));
  if(_acctCodeFor === "reset" && newPassword){
    const up = await sb.auth.updateUser({ password: newPassword });
    // signed in either way; say so if the password itself was not saved
    if(up && up.error){ try{ sessionStorage.setItem("bermo.cloud.note", "You are signed in, but the new password was not saved. Set it again in Settings, Account."); }catch(e){ _report("cloud note", e); } }
  }
  await cloudAdopt(data.user);
}
function cloudSetPassword(){
  openNameModal({ title: "Set a new password", label: "New password", type: "password", maxlength: 72, cta: "Save",
    hint: "At least 8 characters. You stay signed in on this device.", emptyMsg: "Enter a new password" }, async (pw) => {
    if(pw.length < 8){ toast("Use a password with at least 8 characters", "pink"); return; }
    try{
      const sb = await cloudClient();
      const { error } = await sb.auth.updateUser({ password: pw });
      if(error) throw new Error(_authMsg(error, "Could not save the password"));
      toast("New password saved", "cyan");
    }catch(e){ toast(String(e.message || e), "err"); }
  });
}
function _acctAuthHtml(){
  const e = escape(_acctEmail);
  const email = `<label class="span-2"><span>Email</span><input type="email" data-a="email" inputmode="email" autocomplete="username" placeholder="you@example.com" value="${e}"></label>`;
  const show = `<button type="button" class="btn btn-ghost span-2" data-a="show">Show password</button>`;
  if(_acctStage === "code"){
    const reset = _acctCodeFor === "reset";
    return `<p class="gpt-p">We sent a 6 digit code to <b>${e}</b>. It can take a minute. Check spam if you do not see it.</p>
      <form class="form form-grid" data-a="form">
        <label class="span-2"><span>Code</span><input type="text" data-a="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="123456"></label>
        ${reset ? `<label class="span-2"><span>New password</span><input type="password" data-a="pw" autocomplete="new-password" maxlength="72" placeholder="At least 8 characters"></label>${show}` : ""}
        <button type="submit" class="btn btn-cyan">${reset ? "Save and sign in" : "Finish"}</button>
        <button type="button" class="btn btn-ghost" data-a="to-${reset ? "reset" : "create"}">Back</button>
      </form>`;
  }
  if(_acctStage === "reset"){
    return `<p class="gpt-p">Enter the email on your account. We email you a code, then you choose a new password. If no account uses that email, we tell you, so this is also how to check which email you used.</p>
      <form class="form form-grid" data-a="form">
        ${email}
        <button type="submit" class="btn btn-cyan">Email me a code</button>
        <button type="button" class="btn btn-ghost" data-a="to-signin">Back</button>
      </form>`;
  }
  if(_acctStage === "create"){
    return `<p class="gpt-p">Your email is your username. Your log is saved to your account and comes back on any phone.</p>
      <form class="form form-grid" data-a="form">
        ${email}
        <label class="span-2"><span>Password</span><input type="password" data-a="pw" autocomplete="new-password" maxlength="72" placeholder="At least 8 characters"></label>
        ${show}
        <button type="submit" class="btn btn-cyan">Create account</button>
        <button type="button" class="btn btn-ghost" data-a="to-signin">Back</button>
      </form>`;
  }
  return `<p class="gpt-p">Sign in to save your log to your account and get it back on any phone. Gym members and coaches sign in here too.</p>
    <form class="form form-grid" data-a="form">
      ${email}
      <label class="span-2"><span>Password</span><input type="password" data-a="pw" autocomplete="current-password" maxlength="72" placeholder="Your password"></label>
      ${show}
      <button type="submit" class="btn btn-cyan">Sign in</button>
      <button type="button" class="btn btn-ghost" data-a="to-create">Create account</button>
      <button type="button" class="btn btn-ghost span-2" data-a="to-reset">Get a new password</button>
    </form>
    <p class="gpt-p">Forgot which email you used? Your email is your username. Tap Get a new password and type it. If no account uses that email, we say so.</p>`;
}
function _acctAuthBind(root, rerender){
  const q = (a) => root.querySelector('[data-a="' + a + '"]');
  const val = (a) => { const el = q(a); return el ? String(el.value || "") : ""; };
  const keepEmail = () => { const v = val("email").trim().toLowerCase(); if(v) _acctEmail = v; return _acctEmail; };
  const go = (stage) => { keepEmail(); _acctStage = stage; const a = document.activeElement; if(a && root.contains(a) && a.blur) a.blur(); rerender(); };
  const needEmail = () => { const v = keepEmail(); if(!_acctEmailOk(v)){ toast("Enter your email", "pink"); return ""; } return v; };
  const needPw = () => { const p = val("pw"); if(p.length < 8){ toast("Use a password with at least 8 characters", "pink"); return ""; } return p; };
  const show = q("show");
  if(show) show.addEventListener("click", () => { const p = q("pw"); if(!p) return; const on = p.type === "password"; p.type = on ? "text" : "password"; show.textContent = on ? "Hide password" : "Show password"; });
  ["signin", "create", "reset"].forEach(s => { const b = q("to-" + s); if(b) b.addEventListener("click", () => go(s)); });
  const form = q("form"); if(!form) return;
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if(_acctBusy) return; _acctBusy = true;
    try{
      if(_acctStage === "signin"){
        const em = needEmail(); if(!em) return;
        const p = val("pw"); if(!p){ toast("Enter your password", "pink"); return; }
        await cloudSignInPassword(em, p);
      } else if(_acctStage === "create"){
        const em = needEmail(); if(!em) return;
        const p = needPw(); if(!p) return;
        const done = await cloudCreateAccount(em, p);
        if(!done){ _acctCodeFor = "signup"; go("code"); }
      } else if(_acctStage === "reset"){
        const em = needEmail(); if(!em) return;
        await cloudSendReset(em);
        _acctCodeFor = "reset"; go("code");
      } else if(_acctStage === "code"){
        const c = val("code").replace(/\D/g, "");
        if(c.length < 6){ toast("Enter the code from the email", "pink"); return; }
        let p = "";
        if(_acctCodeFor === "reset"){ p = needPw(); if(!p) return; }
        await cloudFinishCode(_acctEmail, c, p);
      }
    }catch(err){ toast(String(err && err.message || err), "err"); }
    finally{ _acctBusy = false; }
  });
}
function _localHasLog(raw){
  try{ const st = JSON.parse(raw || "null"); return !!(st && ((st.profile && st.profile.onboarded) || Object.keys(st.days || {}).length)); }catch(e){ return false; }
}
// Decide what this device shows for the person who just signed in, then
// reload (the whole app is built from KEY at load, the same way a colour
// change reloads).
async function cloudAdopt(user){
  const uid = user.id, userKey = "bermo.tracker.u." + uid, ANON = "bermo.tracker.v1";
  const finish = () => { try{ localStorage.setItem("bermo.cloud.uid", uid); }catch(e){ _report("cloud uid", e); } location.reload(); };
  let anonRaw = null;
  try{ if(localStorage.getItem(userKey)) return finish(); anonRaw = localStorage.getItem(ANON); }catch(e){ _report("cloud adopt", e); }
  if(!_localHasLog(anonRaw)) return finish();
  // This device already holds a log from before signing in.
  let hasCloud = true;
  try{ const r = await cloudRpc("pull_user_docs", { p_since: null, p_limit: 1 }); hasCloud = !!(r && r.docs && r.docs.length); }catch(e){ _report("cloud adopt pull", e); }
  const claim = () => {
    try{ localStorage.setItem(userKey, anonRaw); localStorage.setItem(ANON + ".before-account", anonRaw); localStorage.removeItem(ANON); }catch(e){ _report("cloud claim", e); }
    finish();
  };
  if(!hasCloud) return claim();     // new account: the log on this device becomes the account's log
  if(!$("#gate").classList.contains("hidden")) $("#modal").classList.add("over-gate");
  openModal("Add this device's log?", `
    <p class="hn-intro">This device has a log that is not in your account yet. Add it to your account, or leave it off?</p>
    <p class="hn-intro">Adding keeps everything from both. If someone else used this device before you, leave it off.</p>
    <div class="modal-foot">
      <button class="btn btn-ghost" id="adoptSkip">Leave it off</button>
      <button class="btn btn-cyan" id="adoptAdd">Add it</button>
    </div>`, () => {
    document.getElementById("adoptSkip").addEventListener("click", () => { closeModal(); finish(); });
    document.getElementById("adoptAdd").addEventListener("click", () => { closeModal(); claim(); });
  });
}
async function cloudSignOut(){
  let pending = true;
  try{ await cloudSync(); pending = _cloudPending(); }catch(e){ _report("cloud signout sync", e); }
  const go = async () => {
    try{ const sb = await cloudClient(); await sb.auth.signOut(); }catch(e){ _report("cloud signout", e); }
    try{
      // a shared phone or front-desk tablet must not keep the last person's log
      if(!pending){ localStorage.removeItem(KEY); localStorage.removeItem(CLOUD_SYNC_KEY); }
      localStorage.removeItem("bermo.cloud.uid");
    }catch(e){ _report("cloud signout clear", e); }
    location.reload();
  };
  if(!pending) return go();
  confirmDestructive({ title: "Not everything is saved yet", body: "This device is offline or the last save did not finish. If you sign out now, the unsaved entries stay on this device and are sent the next time you sign in here.", cta: "Sign out" }, go);
}
function cloudDeleteAccount(){
  confirmDestructive({
    title: "Delete your account?",
    body: "Your sign-in and everything saved in your account are deleted for good: meals, workouts, weigh-ins, goals. A gym keeps its own class records. There is no undo.",
    warn: "Export a backup first if you want a copy.", cta: "Delete my account", exportFirst: true,
  }, async () => {
    try{
      await cloudRpc("delete_my_account");
      try{ const sb = await cloudClient(); await sb.auth.signOut(); }catch(e){ _report("cloud signout", e); }
      try{ localStorage.removeItem(KEY); localStorage.removeItem(CLOUD_SYNC_KEY); localStorage.removeItem("bermo.cloud.uid"); }catch(e){ _report("cloud delete clear", e); }
      location.reload();
    }catch(e){ toast(String(e.message || e), "err"); }
  });
}

// ---- gym actions ------------------------------------------------------
async function _cloudGymChanged(){ _cloudGymsAt = 0; await cloudSync(); renderAccount(); try{ renderCoachSetting(); }catch(e){ _report("coach setting", e); } }
function cloudCreateGym(){
  openNameModal({ title: "Set up a gym", label: "Gym name", placeholder: "Your gym", cta: "Create",
    intro: "You become the owner. The coach hub on this phone becomes the gym's hub, and you can invite coaches and members." }, async (name) => {
    try{
      const id = await cloudRpc("create_gym", { p_name: name.slice(0, 80) });
      const m = cloudMeta(); m.gym = { id, shadow: {}, cursor: null, role: "owner", name, fresh: true }; cloudMetaSave();
      coachSt().enabled = true; save();
      toast("Gym created", "cyan"); await _cloudGymChanged();
    }catch(e){ toast(String(e.message || e), "err"); }
  });
}
async function cloudJoin(raw){
  const code = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if(code.length < 8){ toast("Enter the code from your coach", "pink"); return; }
  try{
    const res = code.length >= 10
      ? await cloudRpc("claim_member", { p_code: code })
      : await cloudRpc("join_gym", { p_code: code, p_name: String(state.profile.name || "").slice(0, 40) });
    if(!res || !res.ok){
      const why = res && res.error;
      toast(why === "too_many_tries" ? "Too many tries. Wait an hour, then try again." : why === "already_linked" ? "You are already linked in this gym" : "That code did not work. Ask your coach for a new one.", "pink");
      return;
    }
    toast("You are in", "cyan"); await _cloudGymChanged();
  }catch(e){ toast(String(e.message || e), "err"); }
}
async function cloudInvite(role){
  const g = cloudMeta().gym; if(!g) return;
  try{
    const code = await cloudRpc("create_invite", { p_gym: g.id, p_role: role });
    _acctCode = { text: code.slice(0, 4) + "-" + code.slice(4), note: role === "coach" ? "Coach code. Works once per coach for 14 days. Only share it with people who should see every member." : "Member code. Good for 14 days. Members type it in Settings, Account." };
    renderAccount();
  }catch(e){ toast(String(e.message || e), "err"); }
}
async function cloudClaimCode(memberId){
  const g = cloudMeta().gym; if(!g || !memberId) return;
  try{
    const code = await cloudRpc("make_claim_code", { p_gym: g.id, p_member: memberId });
    const m = coachMember(memberId);
    _acctCode = { text: code.slice(0, 5) + "-" + code.slice(5), note: "Personal code for " + (m ? m.name : "this member") + ". Works once. It gives them their own history, so only they should get it." };
    renderAccount();
  }catch(e){ toast(/already linked/.test(String(e.message)) ? "That member already has an account linked" : String(e.message || e), "err"); }
}
function cloudLeaveGym(){
  const g = cloudMeta().gym; if(!g) return;
  confirmDestructive({ title: "Leave " + (g.name || "this gym") + "?", body: "You stop getting class lifts from this gym. What is already in your log stays.", cta: "Leave" }, async () => {
    try{ await cloudRpc("leave_gym", { p_gym: g.id }); toast("Left the gym", "cyan"); await _cloudGymChanged(); }
    catch(e){ toast(String(e.message || e), "err"); }
  });
}

// ---- Settings → Account card -----------------------------------------
function _cloudRenderStatus(){
  const el = document.getElementById("acctStatus"); if(!el) return;
  if(!cloudSignedIn()){ el.textContent = "off"; el.className = "card-meta"; return; }
  const m = cloudMeta();
  el.setAttribute("data-at", m.last || "");
  const bad = _cloudErr || _cloudNeedsUpdate;
  el.className = "card-meta" + (bad ? " is-err" : " is-on");
  el.textContent = _cloudNeedsUpdate ? "update the app to keep saving"
    : _cloudErr ? (navigator.onLine ? _cloudErr : "offline, will save later")
    : !navigator.onLine ? "offline, will save later"
    : ("saved " + _gptAgo(m.last));
}
function renderAccount(){
  const card = document.getElementById("acctCard"); if(!card) return;
  card.classList.toggle("hidden", !cloudConfigured());
  const link = document.getElementById("gateSignIn"); if(link) link.classList.toggle("hidden", !cloudConfigured() || cloudSignedIn());
  if(!cloudConfigured()) return;
  const body = document.getElementById("acctBody");
  if(body.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName)){ _cloudRenderStatus(); return; }
  const m = cloudSignedIn() ? cloudMeta() : null;
  let h = "";
  if(!m){
    h = _acctAuthHtml();
  } else {
    const g = m.gym, staff = g && g.role !== "member";
    h = `<p class="gpt-p">Signed in as <b>${escape(m.email || "your account")}</b>. Your log is saved to your account and kept on this device for when there is no signal.</p>`;
    if(m.signedOut) h += `<p class="gpt-p">Your sign-in on this device ran out. Sign out, then sign in again to keep saving.</p>`;
    if(!g){
      h += `<p class="gpt-p">Part of a gym? Enter the code from your coach.</p>
        <form id="acctJoinForm" class="form form-grid">
          <label class="span-2"><span>Gym code</span><input type="text" id="acctJoinCode" autocomplete="off" autocapitalize="characters" maxlength="14" placeholder="ABCD-2345"></label>
          <button type="submit" class="btn btn-cyan">Join</button>
          <button type="button" class="btn btn-ghost" id="acctNewGym">Set up a gym</button>
        </form>`;
    } else if(staff){
      const open = coachSt().members;
      h += `<p class="gpt-p">Gym: <b>${escape(g.name || "")}</b>, you are ${g.role === "owner" ? "the owner" : "a coach"}. The coach hub is shared with every coach of this gym.</p>
        <div class="form form-grid">
          <button type="button" class="btn btn-cyan" id="acctInvMember">Get a member code</button>
          ${g.role === "owner" ? `<button type="button" class="btn btn-ghost" id="acctInvCoach">Get a coach code</button>` : ""}
          ${open.length ? `<label class="span-2"><span>Give an existing member their history</span><select id="acctClaimSel"><option value="">Choose a member</option>${open.map(x => `<option value="${escape(x.id)}">${escape(x.name)}</option>`).join("")}</select></label>` : ""}
        </div>`;
      if(_acctCode) h += `<div class="gpt-url" id="acctCodeOut">${escape(_acctCode.text)}</div><p class="gpt-p">${escape(_acctCode.note)}</p>`;
    } else {
      h += `<p class="gpt-p">Gym: <b>${escape(g.name || "")}</b>. The lifts your coach logs for you in class are added to your log.</p>
        <div class="form form-grid"><button type="button" class="btn btn-ghost span-2" id="acctLeave">Leave this gym</button></div>`;
    }
    h += `<div class="form form-grid">
        <button type="button" class="btn btn-ghost" id="acctSync">Save now</button>
        <button type="button" class="btn btn-ghost" id="acctOut">Sign out</button>
        <button type="button" class="btn btn-ghost span-2" id="acctPw">Set a new password</button>
        <button type="button" class="btn btn-pink span-2" id="acctDelete">Delete my account</button>
      </div>`;
  }
  body.innerHTML = h;
  _cloudRenderStatus();
  const by = (id) => document.getElementById(id);
  const guard = (fn) => async (e) => {
    if(e && e.preventDefault) e.preventDefault();
    if(_acctBusy) return; _acctBusy = true;
    try{ await fn(); }catch(err){ toast(String(err && err.message || err), "err"); }
    finally{ _acctBusy = false; }
  };
  if(!m) _acctAuthBind(body, renderAccount);
  if(by("acctJoinForm")) by("acctJoinForm").addEventListener("submit", guard(async () => { const v = by("acctJoinCode").value; by("acctJoinCode").blur(); await cloudJoin(v); }));
  if(by("acctNewGym")) by("acctNewGym").addEventListener("click", cloudCreateGym);
  if(by("acctInvMember")) by("acctInvMember").addEventListener("click", guard(() => cloudInvite("member")));
  if(by("acctInvCoach")) by("acctInvCoach").addEventListener("click", guard(() => cloudInvite("coach")));
  if(by("acctClaimSel")) by("acctClaimSel").addEventListener("change", guard(async () => { const v = by("acctClaimSel").value; by("acctClaimSel").blur(); await cloudClaimCode(v); }));
  if(by("acctLeave")) by("acctLeave").addEventListener("click", cloudLeaveGym);
  if(by("acctSync")) by("acctSync").addEventListener("click", guard(async () => { toast("Saving", "cyan"); const ok = await cloudSync(); toast(ok ? "Saved to your account" : (_cloudErr || "Could not save right now"), ok ? "cyan" : "pink"); }));
  if(by("acctOut")) by("acctOut").addEventListener("click", guard(cloudSignOut));
  if(by("acctPw")) by("acctPw").addEventListener("click", cloudSetPassword);
  if(by("acctDelete")) by("acctDelete").addEventListener("click", cloudDeleteAccount);
}
// The welcome screen: sign in or create an account without filling in the
// setup first. Same form as Settings → Account.
function cloudGateSignIn(){
  // the welcome screen sits above normal modals, so this one is raised over it
  const lower = () => $("#modal").classList.toggle("over-gate", false);
  $("#modal").classList.add("over-gate");
  _acctStage = "signin";
  openModal("Your account", `<div id="acctGate"></div>`, () => {});
  $$("#modal [data-close]").forEach(b => b.addEventListener("click", lower, { once: true }));
  const stage = () => {
    const root = document.getElementById("acctGate"); if(!root) return;
    root.innerHTML = _acctAuthHtml();
    _acctAuthBind(root, stage);
  };
  stage();
}

// ---- start-up ---------------------------------------------------------
// A person signed in on this device but their log is not here yet (new
// phone): fetch it BEFORE deciding between the app and the setup screen,
// or they would be asked to set up from scratch.
function cloudNeedsFirstFetch(){ return cloudSignedIn() && !state.profile.onboarded && navigator.onLine; }
async function cloudFirstFetch(){
  const note = document.getElementById("cloudWait"); if(note) note.classList.remove("hidden");
  try{ await Promise.race([cloudSync(), new Promise(r => setTimeout(r, 12000))]); }catch(e){ _report("cloud first", e); }
  if(note) note.classList.add("hidden");
}
onReady(() => {
  const link = document.getElementById("gateSignIn");
  if(link){ link.classList.toggle("hidden", !cloudConfigured() || cloudSignedIn()); link.addEventListener("click", cloudGateSignIn); }
  if(!cloudConfigured()) return;
  if(!cloudSignedIn()){
    // a session exists but this device lost its pointer (storage partly cleared): pick it back up
    cloudClient().then(sb => sb.auth.getSession()).then(s => { const u = s && s.data && s.data.session && s.data.session.user; if(u) cloudAdopt(u); }).catch(e => _report("cloud session", e));
    return;
  }
  try{ const note = sessionStorage.getItem("bermo.cloud.note"); if(note){ sessionStorage.removeItem("bermo.cloud.note"); setTimeout(() => toast(note, "pink"), 900); } }catch(e){ _report("cloud note", e); }
  if(!cloudNeedsFirstFetch()) _cloudSchedule(800);
  document.addEventListener("visibilitychange", () => { if(document.visibilityState === "visible") _cloudSchedule(500); else if(_cloudPending()) cloudSync(); });
  window.addEventListener("online", () => _cloudSchedule(500));
  window.addEventListener("offline", _cloudRenderStatus);
  // coaches share one live class sheet: check more often than a member needs
  setInterval(() => { if(document.visibilityState === "visible" && !_cloudBusy) _cloudSchedule(0); }, 45000);
});


// ---------- SINGLE INIT ----------
document.addEventListener("DOMContentLoaded", () => {
  for(const step of INIT_QUEUE){
    try { step(); }
    catch(err){ console.error("[bermo] init step failed:", err); }
  }
});

})();
