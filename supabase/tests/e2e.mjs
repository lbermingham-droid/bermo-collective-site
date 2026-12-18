// End to end: the app's real sync code (tracker/cloud-core.js) talking to
// the real database functions. Each "device" below is a separate copy of
// the app's saved state, exactly as two phones would hold it.
//   cd supabase/tests && npm install && node e2e.mjs
import { createRequire } from "node:module";
import { makeDb, addUser, rpc, reporter, eq, ok } from "./harness.mjs";
const require = createRequire(import.meta.url);
const C = require("../../tracker/cloud-core.js");

const db = await makeDb();
const R = reporter("END TO END SYNC");
const t = R.t;

const emptyDay = () => ({ meals: { breakfast: [], lunch: [], dinner: [], snacks: [] }, water: 0, sessions: [], wodId: null, wodResult: null });
const freshState = () => ({ profile: { name: "", units: "imperial", onboarded: false }, goals: { cal: 2000 }, customFoods: [], days: {}, weights: [], measurements: [], prs: {}, wodIndex: 0, plan: {}, ui: { tab: "home" }, schema: 3 });

// A device: its own state, its own sync bookkeeping.
function device(uid){
  const d = { uid, state: freshState(), user: { shadow: {}, cursor: null }, gym: { shadow: {}, cursor: null } };
  d.sync = () => C.syncSpace({
    getDocs: () => C.stateToUserDocs(d.state),
    applyDoc: (doc) => C.applyUserDoc(d.state, doc),
    merge: C.mergeUserDoc, schema: 3, pageSize: d.pageSize, allowMassDelete: d.allowMassDelete, lostLocal: () => !d.state.profile.onboarded,
    get shadow(){ return d.user.shadow; },
    get cursor(){ return d.user.cursor; }, set cursor(v){ d.user.cursor = v; },
    pull: (since, limit) => rpc(db, uid, "pull_user_docs", { p_since: since, p_limit: limit }),
    push: (batch) => rpc(db, uid, "push_user_docs", { p_docs: batch }),
  });
  d.syncGym = (gymId, canPush = true) => {
    if(!d.state.coach) d.state.coach = { enabled: true, members: [], logs: {}, workouts: [], plan: {}, att: {}, ui: {} };
    d.gymDocs = d.gymDocs || {};
    return C.syncSpace({
      getDocs: () => canPush ? C.coachToGymDocs(d.state.coach) : d.gymDocs,
      applyDoc: (doc) => { if(canPush) C.applyGymDoc(d.state.coach, doc); else if(doc.deleted) delete d.gymDocs[C.idOf(doc)]; else d.gymDocs[C.idOf(doc)] = doc; },
      merge: C.mergeGymDoc, canPush,
      get shadow(){ return d.gym.shadow; },
      get cursor(){ return d.gym.cursor; }, set cursor(v){ d.gym.cursor = v; },
      pull: (since, limit) => rpc(db, uid, "pull_gym_docs", { p_gym: gymId, p_since: since, p_limit: limit }),
      push: (batch) => rpc(db, uid, "push_gym_docs", { p_gym: gymId, p_docs: batch }),
    });
  };
  return d;
}

const lexi = await addUser(db, "lexi@test");
const phone = device(lexi), laptop = device(lexi);

await t("first sign-in uploads what is already on the phone", async () => {
  phone.state.profile = { name: "Lexi", units: "imperial", onboarded: true };
  phone.state.days["2026-12-17"] = Object.assign(emptyDay(), { meals: { breakfast: [{ id: "f1", name: "Eggs", cal: 210 }], lunch: [], dinner: [], snacks: [] }, sessions: [{ id: "s1", name: "Back Squat", weight: 135, reps: 5 }] });
  phone.state.days["2026-12-18"] = emptyDay();                       // only viewed, nothing logged
  phone.state.plan["2026-W51"] = { mon: { lines: [{ id: "l1", text: "Legs" }], exercises: [] } };
  phone.state.exPhotos = { "Back Squat": "data:image/png;base64," + "A".repeat(5000) };
  phone.state.gpt = { token: "secret-token-value-123456" };
  const s = await phone.sync();
  ok(s.pushed >= 8, "pushed " + s.pushed);
  const rows = (await db.query("select kind, key from public.user_docs where user_id = $1 order by 1, 2", [lexi])).rows.map(r => r.kind + ":" + r.key);
  ok(rows.includes("day:2026-12-17") && rows.includes("meta:plan/2026-W51") && rows.includes("meta:profile"), rows.join(","));
  ok(!rows.includes("day:2026-12-18"), "an empty day is not stored");
});

await t("photos, the ChatGPT token and screen settings never leave the device", async () => {
  const raw = JSON.stringify((await db.query("select key, data from public.user_docs where user_id = $1", [lexi])).rows);
  ok(!raw.includes("secret-token") && !raw.includes("base64") && !raw.includes('"tab"'), "private fields stayed local");
});

await t("a new device signs in and gets everything back", async () => {
  await laptop.sync();
  eq(laptop.state.profile.name, "Lexi");
  eq(laptop.state.days["2026-12-17"].sessions[0].weight, 135);
  eq(laptop.state.plan["2026-W51"].mon.lines[0].text, "Legs");
  eq(laptop.state.ui.tab, "home");
});

await t("nothing changed means nothing is sent", async () => {
  const s = await phone.sync(); const s2 = await laptop.sync();
  eq([s.pushed, s2.pushed, s.applied, s2.applied], [0, 0, 0, 0]);
});

await t("different days logged on two devices both survive", async () => {
  phone.state.days["2026-12-18"] = Object.assign(emptyDay(), { sessions: [{ id: "s2", name: "Bench Press", weight: 95, reps: 8 }] });
  laptop.state.days["2026-12-16"] = Object.assign(emptyDay(), { water: 40 });
  await phone.sync(); await laptop.sync(); await phone.sync();
  eq(phone.state.days["2026-12-16"].water, 40);
  eq(laptop.state.days["2026-12-18"].sessions[0].name, "Bench Press");
});

await t("the SAME day edited on two devices while offline: both entries are kept", async () => {
  phone.state.days["2026-12-18"].meals.lunch.push({ id: "f2", name: "Chicken bowl", cal: 520 });
  laptop.state.days["2026-12-18"].sessions.push({ id: "s3", name: "Row", weight: 80, reps: 10 });
  laptop.state.days["2026-12-18"].water = 24;
  await phone.sync();
  const s = await laptop.sync();
  ok(s.merged >= 1, "merge happened");
  await phone.sync();
  for(const d of [phone, laptop]){
    eq(d.state.days["2026-12-18"].meals.lunch.map(x => x.id), ["f2"]);
    eq(d.state.days["2026-12-18"].sessions.map(x => x.id).sort(), ["s2", "s3"]);
    eq(d.state.days["2026-12-18"].water, 24);
  }
});

await t("weigh-ins from two devices are combined by date, and the best PR wins", async () => {
  phone.state.weights.push({ date: "2026-12-17", val: 141 }); phone.state.prs = { "Back Squat": { val: 185, date: "2026-12-17" } };
  laptop.state.weights.push({ date: "2026-12-18", val: 140.4 }); laptop.state.prs = { "Back Squat": { val: 165, date: "2026-12-10" }, "Bench Press": { val: 95, date: "2026-12-18" } };
  await phone.sync(); await laptop.sync(); await phone.sync();
  for(const d of [phone, laptop]){
    eq(d.state.weights.map(w => w.date), ["2026-12-17", "2026-12-18"]);
    eq([d.state.prs["Back Squat"].val, d.state.prs["Bench Press"].val], [185, 95]);
  }
});

await t("deleting a day on one device removes it on the other", async () => {
  delete phone.state.days["2026-12-16"];
  await phone.sync(); await laptop.sync();
  ok(!laptop.state.days["2026-12-16"], "gone on laptop");
});

await t("deleted on one device but edited on the other: the edit is kept", async () => {
  delete phone.state.days["2026-12-17"];
  laptop.state.days["2026-12-17"].sessions.push({ id: "s9", name: "Lunge", weight: 40, reps: 10 });
  await phone.sync(); await laptop.sync(); await phone.sync();
  eq(phone.state.days["2026-12-17"].sessions.map(x => x.id), ["s1", "s9"]);
});

await t("a year of history comes down in pages without missing a day", async () => {
  const big = await addUser(db, "big@test");
  const a = device(big), b = device(big);
  for(let i = 0; i < 365; i++){
    const dt = new Date(2026, 0, 1 + i);
    const k = dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
    a.state.days[k] = Object.assign(emptyDay(), { water: i + 1 });
  }
  await a.sync();
  b.pageSize = 50;
  await b.sync();
  eq(Object.keys(b.state.days).length, 365);
  eq(b.state.days["2026-12-31"].water, 365);
});

await t("a phone whose storage was wiped does NOT delete the account: it gets everything back", async () => {
  const before = Object.keys(laptop.state.days).length;
  ok(before >= 2, "has days");
  phone.state = freshState();                       // storage cleared / corrupt save, bookkeeping survived
  for(let i = 1; i <= 20; i++) laptop.state.days["2026-11-" + String(i).padStart(2, "0")] = Object.assign(emptyDay(), { water: i });
  await laptop.sync();
  phone.state = freshState();
  const s = await phone.sync();
  ok(s.restored, "restore path taken");
  eq(Object.keys(phone.state.days).length, before + 20);
  eq(phone.state.profile.name, "Lexi");
  await laptop.sync();
  eq(Object.keys(laptop.state.days).length, before + 20);
});

await t("a deliberate wipe is honoured on every device", async () => {
  const solo = await addUser(db, "wipe@test");
  const a = device(solo), b = device(solo);
  a.state.profile.onboarded = true;
  for(let i = 1; i <= 15; i++) a.state.days["2026-10-" + String(i).padStart(2, "0")] = Object.assign(emptyDay(), { water: i });
  await a.sync(); await b.sync();
  eq(Object.keys(b.state.days).length, 15);
  a.state = freshState(); a.allowMassDelete = true;
  await a.sync(); await b.sync();
  eq(Object.keys(b.state.days).length, 0);
});

// ---------------------------------------------------------------- gym
const ownerId = await addUser(db, "owner@gym.test"), coachId = await addUser(db, "coach@gym.test"), memberId = await addUser(db, "member@gym.test");
const ownerPad = device(ownerId), coachPhone = device(coachId), memberPhone = device(memberId);
let gym, rosterId;

await t("the owner's existing coach hub becomes the gym's data", async () => {
  gym = await rpc(db, ownerId, "create_gym", { p_name: "Test Gym" });
  ownerPad.state.coach = { enabled: true, ui: { screen: "class" },
    members: [{ id: "xa1", name: "Alex Rivera", since: "2026-01-05" }, { id: "xb2", name: "Jordan Lee", since: "2026-02-01" }],
    workouts: [{ id: "xw1", name: "Monday strength", exercises: [{ name: "Back Squat", sets: 5, reps: 5, weight: 0 }] }],
    plan: { "2026-12-18": "xw1" },
    logs: { xa1: { "2026-12-18": [{ name: "Back Squat", weight: 185, reps: 5, sets: 5 }] } },
    att: { "2026-12-18": { xa1: true, xb2: true } } };
  const s = await ownerPad.syncGym(gym);
  eq(s.pushed, 6);
});

await t("a second coach joins and sees the same roster, plan and class", async () => {
  const code = await rpc(db, ownerId, "create_invite", { p_gym: gym, p_role: "coach" });
  await rpc(db, coachId, "join_gym", { p_code: code });
  await coachPhone.syncGym(gym);
  const c = coachPhone.state.coach;
  eq(c.members.map(m => m.name), ["Alex Rivera", "Jordan Lee"]);
  eq(c.plan["2026-12-18"], "xw1");
  eq(c.logs.xa1["2026-12-18"][0].weight, 185);
  eq(c.att["2026-12-18"], { xa1: true, xb2: true });
});

await t("two coaches typing weights for different members at the same time: both are saved", async () => {
  ownerPad.state.coach.logs.xa1["2026-12-18"][0].weight = 195;
  coachPhone.state.coach.logs.xb2 = { "2026-12-18": [{ name: "Back Squat", weight: 135, reps: 5, sets: 5 }] };
  await ownerPad.syncGym(gym); await coachPhone.syncGym(gym); await ownerPad.syncGym(gym);
  for(const d of [ownerPad, coachPhone]){
    eq(d.state.coach.logs.xa1["2026-12-18"][0].weight, 195);
    eq(d.state.coach.logs.xb2["2026-12-18"][0].weight, 135);
  }
});

await t("two coaches on the SAME member and day: neither lift is lost", async () => {
  ownerPad.state.coach.logs.xb2["2026-12-18"].push({ name: "Deadlift", weight: 205, reps: 3, sets: 1 });
  coachPhone.state.coach.logs.xb2["2026-12-18"].push({ name: "Pull-up", weight: 0, reps: 8, sets: 3 });
  await ownerPad.syncGym(gym); await coachPhone.syncGym(gym); await ownerPad.syncGym(gym);
  for(const d of [ownerPad, coachPhone]) eq(d.state.coach.logs.xb2["2026-12-18"].map(r => r.name).sort(), ["Back Squat", "Deadlift", "Pull-up"]);
});

await t("a member who joins sees only their own class log, and it lands in their own tracker once", async () => {
  const code = await rpc(db, coachId, "create_invite", { p_gym: gym, p_role: "member" });
  const j = await rpc(db, memberId, "join_gym", { p_code: code, p_name: "Sam Member" });
  rosterId = j.member_id;
  await coachPhone.syncGym(gym);
  ok(coachPhone.state.coach.members.some(m => m.id === rosterId && m.name === "Sam Member"), "coach sees the new member");
  coachPhone.state.coach.logs[rosterId] = { "2026-12-18": [{ name: "Back Squat", weight: 95, reps: 5, sets: 5 }, { name: "Plank", weight: 0, reps: 0, sets: 1 }] };
  coachPhone.state.coach.att["2026-12-18"][rosterId] = true;
  await coachPhone.syncGym(gym);
  const s = await memberPhone.syncGym(gym, false);
  eq(s.pushed, 0);
  const kinds = Object.keys(memberPhone.gymDocs).sort();
  eq(kinds, ["mday:" + rosterId + "|2026-12-18", "member:" + rosterId, "plan:2026-12-18", "workout:xw1"].sort());
  const applied = {};
  const todo = C.planMemberApply(memberPhone.gymDocs, rosterId, applied, "2026-12-18");
  eq(todo.length, 1); eq(todo[0].rows.map(r => r.name), ["Back Squat"]);   // the row with no reps is not a logged lift
  applied[todo[0].key] = todo[0].hash;
  eq(C.planMemberApply(memberPhone.gymDocs, rosterId, applied, "2026-12-18"), []);
});

await t("when the coach corrects a weight, the member's copy is updated, not duplicated", async () => {
  const applied = {}; let todo = C.planMemberApply(memberPhone.gymDocs, rosterId, applied, "2026-12-18"); applied[todo[0].key] = todo[0].hash;
  coachPhone.state.coach.logs[rosterId]["2026-12-18"][0].weight = 105;
  await coachPhone.syncGym(gym); await memberPhone.syncGym(gym, false);
  todo = C.planMemberApply(memberPhone.gymDocs, rosterId, applied, "2026-12-18");
  eq([todo.length, todo[0].rows[0].weight], [1, 105]);
});

await t("removing a member from the roster removes their rows everywhere", async () => {
  const c = ownerPad.state.coach; await ownerPad.syncGym(gym);
  c.members = c.members.filter(m => m.id !== "xb2"); delete c.logs.xb2; delete c.att["2026-12-18"].xb2;
  await ownerPad.syncGym(gym); await coachPhone.syncGym(gym);
  ok(!coachPhone.state.coach.members.some(m => m.id === "xb2") && !coachPhone.state.coach.logs.xb2, "gone on the other coach's phone");
});

await t("one coach tapping 'clear' cannot wipe the gym for everyone", async () => {
  for(let i = 0; i < 14; i++) ownerPad.state.coach.members.push({ id: "xm" + i, name: "Member " + String(i).padStart(2, "0"), since: "2026-03-01" });
  await ownerPad.syncGym(gym); await coachPhone.syncGym(gym);
  const n = coachPhone.state.coach.members.length;
  coachPhone.state.coach = { enabled: true, members: [], logs: {}, workouts: [], plan: {}, att: {}, ui: {} };
  const s = await coachPhone.syncGym(gym);
  ok(s.restored, "restore path taken");
  eq(coachPhone.state.coach.members.length, n);
  await ownerPad.syncGym(gym);
  eq(ownerPad.state.coach.members.length, n);
});

await t("a gym's data never shows up in anyone's personal log table", async () => {
  const n = (await db.query("select count(*)::int as n from public.user_docs where data::text like '%Alex Rivera%'")).rows[0].n;
  eq(n, 0);
});

R.done();
