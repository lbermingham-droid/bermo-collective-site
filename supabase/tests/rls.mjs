// Access rules: who can read and write what. Every test here is a thing
// that would be a privacy or data-loss incident if it failed in a real gym.
//   cd supabase/tests && npm install && node rls.mjs
import { makeDb, addUser, as, rpc, reporter, denied, eq, ok } from "./harness.mjs";

const db = await makeDb();
const R = reporter("ACCESS RULES");
const t = R.t;

const owner  = await addUser(db, "owner@gym-one.test");     // owns gym one
const coach  = await addUser(db, "coach@gym-one.test");     // coach at gym one
const member = await addUser(db, "member@gym-one.test");    // member at gym one
const other  = await addUser(db, "owner@gym-two.test");     // owns gym two
const stranger = await addUser(db, "stranger@nowhere.test");

const doc = (kind, key, v, base_rev = 0, extra = {}) => Object.assign({ kind, key, data: { v }, base_rev, schema: 3 }, extra);
const pullUser = async (uid) => (await rpc(db, uid, "pull_user_docs", {})).docs;
const pullGym = async (uid, gym) => (await rpc(db, uid, "pull_gym_docs", { p_gym: gym })).docs;

// ---------------------------------------------------------------- baseline
await t("every table has row level security switched on", async () => {
  const r = await db.query(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  eq(r.rows, [], "tables without RLS");
});

await t("a signed-out visitor can read no table and call no function", async () => {
  for(const tb of ["profiles","user_docs","gyms","gym_memberships","gym_docs","gym_member_links","gym_invites","gym_join_failures"]){
    await denied(as(db, null, tx => tx.query(`select * from public.${tb}`)));
  }
  await denied(rpc(db, null, "pull_user_docs", {}));
  await denied(rpc(db, null, "create_gym", { p_name: "x" }));
  await denied(rpc(db, null, "join_gym", { p_code: "ABCDEFGH" }));
});

// ---------------------------------------------------------------- personal
await t("a person's log is saved and comes back", async () => {
  const res = await rpc(db, member, "push_user_docs", { p_docs: [
    doc("day", "2026-12-18", { meals: { breakfast: [{ id: "a", name: "Oats", cal: 300 }] }, sessions: [], water: 16 }),
    doc("meta", "profile", { name: "Member", sex: "female" }),
    doc("meta", "weights", [{ date: "2026-12-18", val: 141.2 }]),
  ] });
  ok(res.every(r => r.ok && r.rev === 1), "push ok");
  eq((await pullUser(member)).length, 3);
});

await t("nobody else can read it: not another member, not the coach, not the gym owner", async () => {
  for(const u of [owner, coach, other, stranger]){
    eq(await pullUser(u), []);
    eq((await as(db, u, tx => tx.query("select * from public.user_docs"))).rows, []);
  }
});

await t("nobody else can change or delete it", async () => {
  for(const u of [owner, other]){
    const up = await as(db, u, tx => tx.query("update public.user_docs set data = '{}'::jsonb"));
    eq(up.affectedRows, 0);
    const del = await as(db, u, tx => tx.query("delete from public.user_docs"));
    eq(del.affectedRows, 0);
    await denied(as(db, u, tx => tx.query("insert into public.user_docs (user_id, kind, key) values ($1, 'day', '2026-01-01')", [member])));
  }
  eq((await pullUser(member)).length, 3);
});

await t("an out-of-date device cannot overwrite a newer save (it gets the newer copy back)", async () => {
  const first = await rpc(db, member, "push_user_docs", { p_docs: [doc("meta", "profile", { name: "Member", sex: "female", age: 31 }, 1)] });
  eq([first[0].ok, first[0].rev], [true, 2]);
  const stale = await rpc(db, member, "push_user_docs", { p_docs: [doc("meta", "profile", { name: "Old phone" }, 1)] });
  eq(stale[0].ok, false);
  eq(stale[0].data.v.age, 31);
  eq(stale[0].rev, 2);
});

await t("an old app version cannot overwrite data saved by a newer version", async () => {
  await rpc(db, member, "push_user_docs", { p_docs: [doc("meta", "goals", { cal: 2000 }, 0, { schema: 4 })] });
  const res = await rpc(db, member, "push_user_docs", { p_docs: [doc("meta", "goals", { cal: 1 }, 1, { schema: 3 })] });
  eq([res[0].ok, res[0].newer_schema], [false, true]);
});

await t("an oversized document is refused instead of filling the database", async () => {
  await denied(rpc(db, member, "push_user_docs", { p_docs: [doc("meta", "big", "x".repeat(700000))] }));
  await denied(rpc(db, member, "push_user_docs", { p_docs: Array.from({ length: 201 }, (_, i) => doc("day", "2020-01-" + String(i).padStart(2, "0"), {})) }));
});

// ---------------------------------------------------------------- gyms
let gymOne, gymTwo;
await t("a coach creates a gym and becomes its owner", async () => {
  gymOne = await rpc(db, owner, "create_gym", { p_name: "Gym One" });
  gymTwo = await rpc(db, other, "create_gym", { p_name: "Gym Two" });
  const mine = await rpc(db, owner, "my_gyms", {});
  eq(mine.map(g => [g.name, g.role]), [["Gym One", "owner"]]);
});

await t("the owner saves roster, workouts, plan and class log", async () => {
  const res = await rpc(db, owner, "push_gym_docs", { p_gym: gymOne, p_docs: [
    doc("member", "m1", { id: "m1", name: "Alex Rivera", since: "2026-01-05" }),
    doc("member", "m2", { id: "m2", name: "Jordan Lee", since: "2026-02-01" }),
    doc("workout", "w1", { id: "w1", name: "Monday strength", exercises: [{ name: "Back Squat", sets: 5, reps: 5 }] }),
    doc("plan", "2026-12-18", "w1"),
    doc("mday", "m1|2026-12-18", { rows: [{ name: "Back Squat", weight: 185, reps: 5, sets: 5 }], present: true }),
    doc("mday", "m2|2026-12-18", { rows: [{ name: "Back Squat", weight: 135, reps: 5, sets: 5 }], present: true }),
  ] });
  ok(res.every(r => r.ok), "push ok");
  eq((await pullGym(owner, gymOne)).length, 6);
});

await t("another gym's owner, and a stranger, see nothing of this gym and cannot write to it", async () => {
  for(const u of [other, stranger, member]){
    eq(await pullGym(u, gymOne), []);
    eq((await as(db, u, tx => tx.query("select * from public.gym_docs where gym_id = $1", [gymOne]))).rows, []);
    eq((await as(db, u, tx => tx.query("select * from public.gyms where id = $1", [gymOne]))).rows, []);
    await denied(rpc(db, u, "push_gym_docs", { p_gym: gymOne, p_docs: [doc("member", "hack", { name: "x" })] }));
    await denied(as(db, u, tx => tx.query("insert into public.gym_docs (gym_id, kind, key) values ($1, 'member', 'hack')", [gymOne])));
    await denied(rpc(db, u, "create_invite", { p_gym: gymOne }));
    await denied(rpc(db, u, "make_claim_code", { p_gym: gymOne, p_member: "m1" }));
  }
});

await t("nobody can make themselves a member or owner by writing to the table directly", async () => {
  for(const u of [stranger, member]){
    await denied(as(db, u, tx => tx.query("insert into public.gym_memberships (gym_id, user_id, role) values ($1, $2, 'owner')", [gymOne, u])));
    await denied(as(db, u, tx => tx.query("update public.gym_memberships set role = 'owner'")));
  }
});

let memberCode, coachCode, memberRosterId;
await t("a member joins with the gym code and gets their own roster entry", async () => {
  memberCode = await rpc(db, owner, "create_invite", { p_gym: gymOne, p_role: "member" });
  ok(/^[A-Z2-9]{8}$/.test(memberCode), "code shape " + memberCode);
  const res = await rpc(db, member, "join_gym", { p_code: memberCode.toLowerCase().slice(0, 4) + "-" + memberCode.slice(4), p_name: "Sam Member" });
  eq([res.ok, res.role], [true, "member"]);
  memberRosterId = res.member_id;
  ok(memberRosterId && memberRosterId !== "m1" && memberRosterId !== "m2", "own roster id");
});

await t("joining twice does nothing extra, and a member code never upgrades anyone", async () => {
  const again = await rpc(db, member, "join_gym", { p_code: memberCode });
  eq([again.ok, again.role, again.member_id], [true, "member", memberRosterId]);
  const o = await rpc(db, owner, "join_gym", { p_code: memberCode });
  eq(o.role, "owner");
  eq((await db.query("select uses from public.gym_invites where code = $1", [memberCode])).rows[0].uses, 1);
});

await t("a member sees the class plan and ONLY their own log, never another member's", async () => {
  await rpc(db, owner, "push_gym_docs", { p_gym: gymOne, p_docs: [
    doc("mday", memberRosterId + "|2026-12-18", { rows: [{ name: "Back Squat", weight: 95, reps: 5, sets: 5 }], present: true }),
  ] });
  const docs = await pullGym(member, gymOne);
  const ids = docs.map(d => d.kind + ":" + d.key).sort();
  eq(ids, ["mday:" + memberRosterId + "|2026-12-18", "member:" + memberRosterId, "plan:2026-12-18", "workout:w1"].sort());
  const direct = await as(db, member, tx => tx.query("select key from public.gym_docs where kind = 'mday' and member_id <> $1", [memberRosterId]));
  eq(direct.rows, []);
});

await t("a member cannot edit the gym, their own numbers, roles or invites", async () => {
  await denied(rpc(db, member, "push_gym_docs", { p_gym: gymOne, p_docs: [doc("mday", memberRosterId + "|2026-12-18", { rows: [{ name: "Back Squat", weight: 900, reps: 5 }], present: true }, 1)] }));
  eq((await as(db, member, tx => tx.query("update public.gym_docs set data = '{}'::jsonb"))).affectedRows, 0);
  await denied(rpc(db, member, "create_invite", { p_gym: gymOne }));
  await denied(rpc(db, member, "set_gym_role", { p_gym: gymOne, p_user: member, p_role: "owner" }));
  await denied(rpc(db, member, "make_claim_code", { p_gym: gymOne, p_member: "m1" }));
  eq((await as(db, member, tx => tx.query("select * from public.gym_invites"))).rows, []);
  eq((await as(db, member, tx => tx.query("update public.gyms set name = 'Hacked'"))).affectedRows, 0);
});

await t("only the owner can invite a coach; a coach can run the class but not hand out coach access", async () => {
  coachCode = await rpc(db, owner, "create_invite", { p_gym: gymOne, p_role: "coach", p_max_uses: 1 });
  const res = await rpc(db, coach, "join_gym", { p_code: coachCode });
  eq([res.ok, res.role, res.member_id], [true, "coach", null]);
  eq((await pullGym(coach, gymOne)).length, 8);
  const push = await rpc(db, coach, "push_gym_docs", { p_gym: gymOne, p_docs: [doc("mday", "m1|2026-12-19", { rows: [], present: true })] });
  eq(push[0].ok, true);
  await denied(rpc(db, coach, "create_invite", { p_gym: gymOne, p_role: "coach" }));
  await denied(rpc(db, coach, "set_gym_role", { p_gym: gymOne, p_user: coach, p_role: "owner" }));
  ok(await rpc(db, coach, "create_invite", { p_gym: gymOne, p_role: "member" }), "coach can invite members");
});

await t("a used-up, expired or revoked code stops working", async () => {
  eq((await rpc(db, stranger, "join_gym", { p_code: coachCode })).ok, false);            // max_uses 1, already used
  const c2 = await rpc(db, owner, "create_invite", { p_gym: gymOne });
  await db.query("update public.gym_invites set expires_at = now() - interval '1 day' where code = $1", [c2]);
  eq((await rpc(db, stranger, "join_gym", { p_code: c2 })).ok, false);
  const c3 = await rpc(db, owner, "create_invite", { p_gym: gymOne });
  await as(db, owner, tx => tx.query("update public.gym_invites set revoked = true where code = $1", [c3]));
  eq((await rpc(db, stranger, "join_gym", { p_code: c3 })).ok, false);
  eq((await rpc(db, stranger, "my_gyms", {})), []);
});

await t("two coaches saving the same member-day: the second gets the first one's copy back, nothing is overwritten blind", async () => {
  const a = await rpc(db, owner, "push_gym_docs", { p_gym: gymOne, p_docs: [doc("mday", "m2|2026-12-18", { rows: [{ name: "Back Squat", weight: 140, reps: 5, sets: 5 }], present: true }, 1)] });
  eq(a[0].ok, true);
  const b = await rpc(db, coach, "push_gym_docs", { p_gym: gymOne, p_docs: [doc("mday", "m2|2026-12-18", { rows: [{ name: "Deadlift", weight: 200, reps: 3, sets: 1 }], present: true }, 1)] });
  eq(b[0].ok, false);
  eq(b[0].data.v.rows[0].weight, 140);
});

await t("a personal claim code links the right person to an existing roster entry, once", async () => {
  const code = await rpc(db, coach, "make_claim_code", { p_gym: gymOne, p_member: "m1" });
  const res = await rpc(db, stranger, "claim_member", { p_code: code });
  eq([res.ok, res.member_id], [true, "m1"]);
  const docs = await pullGym(stranger, gymOne);
  ok(docs.some(d => d.key === "m1|2026-12-18") && !docs.some(d => d.kind === "mday" && !d.key.startsWith("m1|")), "sees only m1 log");
  eq((await rpc(db, other, "claim_member", { p_code: code })).ok, false);                 // code is spent
  await denied(rpc(db, coach, "make_claim_code", { p_gym: gymOne, p_member: "m1" }));      // already linked
  eq((await as(db, member, tx => tx.query("select claim_code from public.gym_member_links where claim_code is not null"))).rows, []);
});

await t("guessing codes is cut off after ten wrong tries in an hour", async () => {
  const guesser = await addUser(db, "guesser@nowhere.test");
  for(let i = 0; i < 10; i++) eq((await rpc(db, guesser, "join_gym", { p_code: "WRONG" + i + "AAA" })).error, "bad_code");
  eq((await rpc(db, guesser, "join_gym", { p_code: memberCode })).error, "too_many_tries");
  eq((await rpc(db, guesser, "claim_member", { p_code: "ABCDEFGHJK" })).error, "too_many_tries");
});

await t("removing someone ends their access at once", async () => {
  await rpc(db, owner, "set_gym_role", { p_gym: gymOne, p_user: stranger, p_role: "remove" });
  eq(await pullGym(stranger, gymOne), []);
  eq(await rpc(db, stranger, "my_gyms", {}), []);
});

await t("a gym always keeps an owner", async () => {
  await denied(rpc(db, owner, "set_gym_role", { p_gym: gymOne, p_user: owner, p_role: "coach" }));
  await denied(rpc(db, owner, "set_gym_role", { p_gym: gymOne, p_user: owner, p_role: "remove" }));
  await denied(rpc(db, owner, "leave_gym", { p_gym: gymOne }));
  await denied(rpc(db, owner, "delete_my_account", {}));
});

await t("delete my account removes the person's log and login, and leaves the gym's records intact", async () => {
  await rpc(db, member, "delete_my_account", {});
  eq((await db.query("select count(*)::int as n from public.user_docs where user_id = $1", [member])).rows[0].n, 0);
  eq((await db.query("select count(*)::int as n from auth.users where id = $1", [member])).rows[0].n, 0);
  eq((await db.query("select count(*)::int as n from public.gym_memberships where user_id = $1", [member])).rows[0].n, 0);
  eq((await db.query("select user_id from public.gym_member_links where member_id = $1", [memberRosterId])).rows[0].user_id, null);
  ok((await pullGym(owner, gymOne)).some(d => d.key === memberRosterId + "|2026-12-18"), "class record kept");
});

await t("a sole owner with nobody else in the gym can delete their account, and the gym goes with it", async () => {
  await rpc(db, other, "delete_my_account", {});
  eq((await db.query("select count(*)::int as n from public.gyms where id = $1", [gymTwo])).rows[0].n, 0);
});

await t("gym two never appeared in gym one's data at any point", async () => {
  const all = await db.query("select distinct gym_id from public.gym_docs");
  eq(all.rows.map(r => r.gym_id), [gymOne]);
});

R.done();
