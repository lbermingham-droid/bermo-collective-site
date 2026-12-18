// BERMO Tracker accounts test: real app pages, real database rules.
//
// Each browser context below is one device (its own storage). The app runs
// unmodified; only two things are swapped: cloud-config.js is served with
// test values, and the Supabase client is replaced by a small stand-in
// that sends the SAME database calls to an in-process Postgres (PGlite)
// loaded with supabase/migrations. So this proves the app's sign-in flow,
// device handling and sync against the real access rules. It does not
// prove Supabase's own email delivery or the supabase-js library.
//
//   python3 -m http.server 8901 &
//   (cd supabase/tests && npm install)
//   node tracker/tests/cloud.js
const { chromium } = require("playwright");
const http = require("http");
const path = require("path");
const { pathToFileURL } = require("url");

const BASE = "http://127.0.0.1:8901/tracker/";
const API_PORT = 8902;
const results = [];
const pageErrors = [];
const ok = (name) => results.push(["PASS", name]);
const fail = (name, err) => results.push(["FAIL", name + " — " + String(err && err.message || err).split("\n")[0].slice(0, 200)]);
async function t(name, fn){ try{ await fn(); ok(name); }catch(e){ fail(name, e); } }
function must(v, msg){ if(!v) throw new Error(msg || "expected true"); }

(async () => {
  const H = await import(pathToFileURL(path.join(__dirname, "..", "..", "supabase", "tests", "harness.mjs")).href);
  const db = await H.makeDb();
  const users = {};   // email -> id
  const passwords = {};   // email -> password

  // The stand-in server: /auth/user and /rpc/<name>, same shapes supabase-js uses.
  const server = http.createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "content-type");
    if(req.method === "OPTIONS"){ res.writeHead(204); return res.end(); }
    let body = "";
    req.on("data", (c) => body += c);
    req.on("end", async () => {
      const send = (obj) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
      try{
        const j = JSON.parse(body || "{}");
        const user = (email) => ({ id: users[email], email });
        if(req.url === "/auth/signup"){
          if(users[j.email]) return send({ error: "User already registered" });
          if(String(j.password || "").length < 6) return send({ error: "Password should be at least 6 characters" });
          users[j.email] = await H.addUser(db, j.email); passwords[j.email] = j.password;
          return send({ user: user(j.email) });
        }
        if(req.url === "/auth/password"){
          if(!users[j.email] || passwords[j.email] !== j.password) return send({ error: "Invalid login credentials" });
          return send({ user: user(j.email) });
        }
        if(req.url === "/auth/otp"){
          if(!users[j.email] && !j.create) return send({ error: "Signups not allowed for otp" });
          return send({ ok: true });
        }
        if(req.url === "/auth/verify"){
          if(j.token !== "123456" || !users[j.email]) return send({ error: "Token has expired or is invalid" });
          return send({ user: user(j.email) });
        }
        if(req.url === "/auth/update"){
          const email = Object.keys(users).find(e => users[e] === j.uid);
          if(!email) return send({ error: "not signed in" });
          passwords[email] = j.password;
          return send({ ok: true });
        }
        const m = /^\/rpc\/([a-z_]+)$/.exec(req.url);
        if(m) return send({ data: await H.rpc(db, j.uid || null, m[1], j.args || {}) });
        send({ error: "not found" });
      }catch(e){ send({ error: String(e.message || e) }); }
    });
  });
  await new Promise(r => server.listen(API_PORT, "127.0.0.1", r));

  const browser = await chromium.launch({ executablePath: process.env.CI ? undefined : "/opt/pw-browsers/chromium" });
  async function device(){
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route("**/cloud-config.js*", (route) => route.fulfill({ contentType: "application/javascript",
      body: 'window.BERMO_CLOUD = { url: "https://test.invalid", anonKey: "test-anon-key", hideGpt: false };' }));
    await ctx.addInitScript((API) => {
      const sess = () => { try{ return JSON.parse(localStorage.getItem("test.session") || "null"); }catch(e){ return null; } };
      const post = async (url, body) => (await fetch(API + url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
      window.__bermoTestClient = {
        auth: {
          async signUp({ email, password }){
            const j = await post("/auth/signup", { email, password });
            if(j.error) return { data: { user: null, session: null }, error: { message: j.error } };
            localStorage.setItem("test.session", JSON.stringify(j.user));
            return { data: { user: j.user, session: { user: j.user } }, error: null };
          },
          async signInWithPassword({ email, password }){
            const j = await post("/auth/password", { email, password });
            if(j.error) return { data: { user: null, session: null }, error: { message: j.error } };
            localStorage.setItem("test.session", JSON.stringify(j.user));
            return { data: { user: j.user, session: { user: j.user } }, error: null };
          },
          async signInWithOtp({ email, options }){
            const j = await post("/auth/otp", { email, create: !options || options.shouldCreateUser !== false });
            return { error: j.error ? { message: j.error } : null };
          },
          async verifyOtp({ email, token }){
            const j = await post("/auth/verify", { email, token });
            if(j.error) return { data: null, error: { message: j.error } };
            localStorage.setItem("test.session", JSON.stringify(j.user));
            return { data: { user: j.user }, error: null };
          },
          async updateUser({ password }){
            const u = sess();
            const j = await post("/auth/update", { uid: u && u.id, password });
            return { data: null, error: j.error ? { message: j.error } : null };
          },
          async getSession(){ const u = sess(); return { data: { session: u ? { user: u } : null } }; },
          async signOut(){ localStorage.removeItem("test.session"); return { error: null }; },
        },
        async rpc(name, args){
          const u = sess();
          const j = await post("/rpc/" + name, { uid: u && u.id, args });
          return j.error ? { data: null, error: { message: j.error } } : { data: j.data, error: null };
        },
      };
    }, "http://127.0.0.1:" + API_PORT);
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => pageErrors.push(String(e.stack || e).slice(0, 400)));
    await page.goto(BASE, { waitUntil: "load" });
    await page.waitForTimeout(700);
    return { ctx, page };
  }
  const wizard = async (page, name) => {
    await page.fill("#wizName", name);
    await page.click("#wizNext"); await page.waitForTimeout(250);
    await page.click("#wizNext"); await page.waitForTimeout(400);
    await page.click("#wizApply"); await page.waitForTimeout(700);
  };
  const settings = async (page) => { await page.evaluate(() => document.querySelector('[data-tab="settings"]').click()); await page.waitForTimeout(350); };
  const PW = "correct-horse-9";
  const A_ = (root, a) => `${root} [data-a="${a}"]`;
  const toastText = (page) => page.evaluate(() => document.getElementById("toast").textContent);
  // create an account from Settings → Account
  const signIn = async (page, email) => {
    await settings(page);
    await page.click(A_("#acctBody", "to-create"));
    await page.fill(A_("#acctBody", "email"), email);
    await page.fill(A_("#acctBody", "pw"), PW);
    await Promise.all([page.waitForNavigation({ waitUntil: "load" }), page.click("#acctBody form button[type=submit]")]);
    await page.waitForTimeout(900);
  };
  const saved = async (page) => {
    await settings(page);
    // wait for a sync that FINISHED after this click, not a status left over from an earlier one
    await page.waitForTimeout(1100);
    const before = await page.getAttribute("#acctStatus", "data-at");
    await page.click("#acctSync");
    await page.waitForFunction((prev) => { const el = document.getElementById("acctStatus"); return el.getAttribute("data-at") !== prev && /^saved/.test(el.textContent); }, before, { timeout: 10000 });
  };
  // SHOTS=<folder> saves a picture of the Account card in each state.
  const shot = async (page, name) => {
    if(!process.env.SHOTS) return;
    await settings(page);
    await page.evaluate(() => document.getElementById("acctCard").scrollIntoView({ block: "start" }));
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(process.env.SHOTS, name + ".png") });
  };
  const shot2 = async (page, name) => { if(process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + ".png") }); };
  const stateOf = (page) => page.evaluate(() => { const uid = localStorage.getItem("bermo.cloud.uid"); return JSON.parse(localStorage.getItem(uid ? "bermo.tracker.u." + uid : "bermo.tracker.v1") || "null"); });
  const today = () => { const x = new Date(); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
  const count = async (sql, params) => (await db.query(sql, params)).rows[0].n;

  // ------------------------------------------------------------ one person
  const A = await device();
  await t("accounts card shows when configured, and is signed out", async () => {
    await wizard(A.page, "Lexi");
    await A.page.evaluate((d) => window.__bermo.logSession(d, { name: "Back Squat", type: "strength", weight: 135, reps: 5, sets: 3 }, { quiet: true }), today());
    await settings(A.page);
    must(await A.page.isVisible("#acctCard"), "card visible");
    await shot(A.page, "1-signed-out");
    must((await A.page.textContent("#acctStatus")) === "off", "status off");
  });

  await t("signing in to an account that does not exist is refused in plain words", async () => {
    await A.page.fill(A_("#acctBody", "email"), "lexi@example.test");
    await A.page.fill(A_("#acctBody", "pw"), "whatever-123");
    await A.page.click("#acctBody form button[type=submit]");
    await A.page.waitForTimeout(500);
    must(/do not match/.test(await toastText(A.page)), "message: " + await toastText(A.page));
    must(!(await A.page.evaluate(() => localStorage.getItem("bermo.cloud.uid"))), "still signed out");
  });

  await t("a password shorter than 8 characters is refused before anything is sent", async () => {
    await A.page.click(A_("#acctBody", "to-create"));
    await shot(A.page, "2-create-account");
    await A.page.fill(A_("#acctBody", "email"), "lexi@example.test");
    await A.page.fill(A_("#acctBody", "pw"), "short");
    await A.page.click("#acctBody form button[type=submit]");
    await A.page.waitForTimeout(300);
    must(/at least 8/.test(await toastText(A.page)), "message: " + await toastText(A.page));
    must(!users["lexi@example.test"], "no account was created");
    await A.page.click(A_("#acctBody", "show"));
    must((await A.page.getAttribute(A_("#acctBody", "pw"), "type")) === "text", "show password reveals what was typed");
    await A.page.click(A_("#acctBody", "to-signin"));
  });

  await t("creating an account keeps the log already on the phone and saves it to the account", async () => {
    await signIn(A.page, "lexi@example.test");
    must(await A.page.isVisible("#app"), "app shown, not the setup screen");
    const st = await stateOf(A.page);
    must(st.profile.name === "Lexi" && st.days[today()].sessions.length === 1, "log kept");
    await saved(A.page);
    const row = (await db.query("select data from public.user_docs where user_id = $1 and kind = 'day' and key = $2", [users["lexi@example.test"], today()])).rows[0];
    must(row && row.data.v.sessions[0].name === "Back Squat", "today's workout saved to the account");
    must(!(await A.page.evaluate(() => localStorage.getItem("bermo.tracker.v1"))), "signed-out copy moved into the account");
    await shot(A.page, "3-signed-in-no-gym");
  });

  if(process.env.DEBUG_STOP === "1"){
    console.log(results);
    console.log("errs", JSON.stringify(await A.page.evaluate(() => window.__errs || [])));
    console.log("status", await A.page.textContent("#acctStatus"));
    console.log("ls", JSON.stringify(await A.page.evaluate(() => Object.keys(localStorage).map(k => [k, localStorage.getItem(k).length]))));
    console.log("db", JSON.stringify((await db.query("select user_id, kind, key from public.user_docs")).rows));
    console.log("users", users);
    process.exit(0);
  }
  const B = await device();
  await t("a new phone: signing in from the welcome screen brings the whole log back, no setup again", async () => {
    must(await B.page.isVisible("#gate"), "starts on setup");
    await B.page.click("#gateSignIn");
    await B.page.fill(A_("#acctGate", "email"), "lexi@example.test");
    await B.page.fill(A_("#acctGate", "pw"), "the-wrong-password");
    await B.page.click("#acctGate form button[type=submit]");
    await B.page.waitForTimeout(500);
    must(/do not match/.test(await toastText(B.page)), "wrong password refused: " + await toastText(B.page));
    await shot2(B.page, "6-welcome-sign-in");
    await B.page.fill(A_("#acctGate", "pw"), PW);
    await Promise.all([B.page.waitForNavigation({ waitUntil: "load" }), B.page.click("#acctGate form button[type=submit]")]);
    await B.page.waitForFunction(() => !document.getElementById("app").classList.contains("hidden"), null, { timeout: 15000 });
    const st = await stateOf(B.page);
    must(st.profile.name === "Lexi" && st.profile.onboarded, "profile came down");
    must(st.days[today()].sessions[0].name === "Back Squat", "workout came down");
    must((await B.page.textContent("#tbName")) === "Lexi", "name on screen");
  });

  await t("logged on the second phone, it shows up on the first", async () => {
    await B.page.evaluate((d) => window.__bermo.logSession(d, { name: "Bench Press", type: "strength", weight: 95, reps: 8, sets: 3 }, { quiet: true }), today());
    await saved(B.page);
    await saved(A.page);
    const st = await stateOf(A.page);
    must(st.days[today()].sessions.map(s => s.name).sort().join() === "Back Squat,Bench Press", "both lifts on phone one: " + st.days[today()].sessions.map(s => s.name));
  });

  await t("offline: logging still works, says so, and saves when the signal is back", async () => {
    await A.ctx.setOffline(true);
    await A.page.evaluate((d) => window.__bermo.logSession(d, { name: "Row", type: "strength", weight: 80, reps: 10, sets: 3 }, { quiet: true }), today());
    await settings(A.page);
    await A.page.evaluate(() => window.dispatchEvent(new Event("offline")));
    must(/offline/.test(await A.page.textContent("#acctStatus")), "status says offline: " + await A.page.textContent("#acctStatus"));
    must((await stateOf(A.page)).days[today()].sessions.length === 3, "kept on the phone");
    await A.ctx.setOffline(false);
    await saved(A.page);
    const row = (await db.query("select data from public.user_docs where user_id = $1 and kind = 'day' and key = $2", [users["lexi@example.test"], today()])).rows[0];
    must(row.data.v.sessions.length === 3, "reached the account");
  });

  await t("the phone's saved log is lost (storage cleared): it comes back instead of wiping the account", async () => {
    await A.page.evaluate(() => localStorage.removeItem("bermo.tracker.u." + localStorage.getItem("bermo.cloud.uid")));
    await A.page.reload({ waitUntil: "load" });
    await A.page.waitForFunction(() => !document.getElementById("app").classList.contains("hidden"), null, { timeout: 15000 });
    must((await stateOf(A.page)).days[today()].sessions.length === 3, "log restored");
    must(await count("select count(*)::int as n from public.user_docs where user_id = $1 and deleted", [users["lexi@example.test"]]) === 0, "nothing was deleted from the account");
  });

  await t("get a new password: an email with no account says so (this is also 'which email did I use')", async () => {
    const R = await device();
    await R.page.click("#gateSignIn");
    await R.page.click(A_("#acctGate", "to-reset"));
    await R.page.fill(A_("#acctGate", "email"), "not-lexi@example.test");
    await R.page.click("#acctGate form button[type=submit]");
    await R.page.waitForTimeout(500);
    must(/No account uses that email/.test(await toastText(R.page)), "message: " + await toastText(R.page));
    must(!users["not-lexi@example.test"], "asking did not create an account");
    // the right email: code + a new password, then signed in with the log back
    await R.page.fill(A_("#acctGate", "email"), "lexi@example.test");
    await R.page.click("#acctGate form button[type=submit]");
    await R.page.waitForSelector(A_("#acctGate", "code"));
    await shot2(R.page, "7-new-password");
    await R.page.fill(A_("#acctGate", "code"), "000000");
    await R.page.fill(A_("#acctGate", "pw"), "brand-new-pass-7");
    await R.page.click("#acctGate form button[type=submit]");
    await R.page.waitForTimeout(500);
    must(/code did not work/.test(await toastText(R.page)), "wrong code refused: " + await toastText(R.page));
    must(passwords["lexi@example.test"] === PW, "a wrong code changes nothing");
    await R.page.fill(A_("#acctGate", "code"), "123456");
    await Promise.all([R.page.waitForNavigation({ waitUntil: "load" }), R.page.click("#acctGate form button[type=submit]")]);
    await R.page.waitForFunction(() => !document.getElementById("app").classList.contains("hidden"), null, { timeout: 15000 });
    must(passwords["lexi@example.test"] === "brand-new-pass-7", "new password saved");
    must((await stateOf(R.page)).profile.name === "Lexi", "signed in with the log back");
    // signed in: change it again from Settings
    await settings(R.page);
    await R.page.click("#acctPw");
    await R.page.fill("#nmValue", "third-password-3");
    await R.page.click("#nmSave");
    await R.page.waitForTimeout(500);
    must(passwords["lexi@example.test"] === "third-password-3", "changed from Settings");
    await R.ctx.close();
  });

  await t("an email that already has an account cannot be signed up again", async () => {
    const R = await device();
    await R.page.click("#gateSignIn");
    await R.page.click(A_("#acctGate", "to-create"));
    await R.page.fill(A_("#acctGate", "email"), "lexi@example.test");
    await R.page.fill(A_("#acctGate", "pw"), "another-pass-55");
    await R.page.click("#acctGate form button[type=submit]");
    await R.page.waitForTimeout(500);
    must(/already uses that email/.test(await toastText(R.page)), "message: " + await toastText(R.page));
    must(passwords["lexi@example.test"] === "third-password-3", "password untouched");
    await R.ctx.close();
  });

  // ------------------------------------------------------------ shared device
  await t("sign out on a shared device leaves nothing of that person behind", async () => {
    await settings(B.page);
    await Promise.all([B.page.waitForNavigation({ waitUntil: "load" }), B.page.click("#acctOut")]);
    await B.page.waitForTimeout(600);
    const keys = await B.page.evaluate(() => Object.keys(localStorage).filter(k => /^bermo\.(tracker|cloud)/.test(k)));
    must(keys.length === 0, "left behind: " + keys.join(","));
    must(await B.page.isVisible("#gate"), "back on the welcome screen");
  });

  await t("the next person on that device gets their own empty account, not the last person's log", async () => {
    await wizard(B.page, "Sam");
    await signIn(B.page, "sam@example.test");
    const st = await stateOf(B.page);
    must(st.profile.name === "Sam" && !Object.values(st.days).some(d => (d.sessions || []).length), "no trace of the first person");
    await saved(B.page);
    const raw = JSON.stringify((await db.query("select data from public.user_docs where user_id = $1", [users["sam@example.test"]])).rows);
    must(!raw.includes("Back Squat"), "nothing leaked into the second account");
  });

  // ------------------------------------------------------------ gym
  let memberCode = "", gymId = "";
  await t("a coach turns their hub into a gym and gets a member code", async () => {
    await settings(A.page);
    await A.page.click("#coachDemoBtn"); await A.page.waitForTimeout(600);      // an existing hub on this phone
    await settings(A.page);
    await A.page.click("#acctNewGym");
    await A.page.fill("#nmValue", "Test Gym");
    await A.page.click("#nmSave");
    await A.page.waitForFunction(() => !!document.getElementById("acctInvMember"), null, { timeout: 10000 });
    gymId = (await db.query("select id from public.gyms where name = 'Test Gym'")).rows[0].id;
    const n = await count("select count(*)::int as n from public.gym_docs where gym_id = $1 and kind = 'member'", [gymId]);
    must(n >= 5, "roster uploaded to the gym: " + n);
    await A.page.click("#acctInvMember");
    await A.page.waitForSelector("#acctCodeOut");
    memberCode = (await A.page.textContent("#acctCodeOut")).trim();
    must(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(memberCode), "code shown: " + memberCode);
    await shot(A.page, "4-gym-owner-with-code");
  });

  await t("inside a gym, 'load demo' and 'clear coach data' are gone", async () => {
    must(!(await A.page.isVisible("#coachDemoBtn")) && !(await A.page.isVisible("#coachClearBtn")), "buttons hidden");
  });

  await t("a member joins with the code; the coach sees them; class lifts land in the member's own log", async () => {
    await settings(B.page);
    await B.page.fill("#acctJoinCode", memberCode);
    await B.page.click("#acctJoinForm button[type=submit]");
    await B.page.waitForFunction(() => !!document.getElementById("acctLeave"), null, { timeout: 10000 });
    await shot(B.page, "5-gym-member");
    const link = (await db.query("select member_id from public.gym_member_links where gym_id = $1 and user_id = $2", [gymId, users["sam@example.test"]])).rows[0];
    must(link && link.member_id, "linked to a roster entry");
    await saved(A.page);
    const coach = (await stateOf(A.page)).coach;
    must(coach.members.some(m => m.id === link.member_id && m.name === "Sam"), "coach roster shows Sam");
    // the coach logs Sam's class (written the way the hub writes it), then both sync
    await H.rpc(db, users["lexi@example.test"], "push_gym_docs", { p_gym: gymId, p_docs: [{ kind: "mday", key: link.member_id + "|" + today(), base_rev: 0,
      data: { v: { present: true, rows: [{ name: "Deadlift", weight: 155, reps: 5, sets: 3 }] } } }] });
    await saved(B.page);
    const st = await stateOf(B.page);
    const got = (st.days[today()] || { sessions: [] }).sessions.filter(s => s.src === "gym");
    must(got.length === 1 && got[0].name === "Deadlift" && got[0].weight === 155, "class lift in member's log: " + JSON.stringify(got));
    await saved(B.page);
    must(((await stateOf(B.page)).days[today()].sessions.filter(s => s.src === "gym")).length === 1, "not duplicated on the next sync");
  });

  await t("a member has no coach hub and cannot see the roster", async () => {
    const st = await stateOf(B.page);
    must(!st.coach || !(st.coach.members || []).length, "no roster on the member's phone");
    const meta = await B.page.evaluate(() => localStorage.getItem("bermo.cloud.sync." + localStorage.getItem("bermo.cloud.uid")));
    must(!meta.includes("Maya") && !/"kind":"member","key":"(?!u)/.test(meta), "no other members in the member's storage");
  });

  await t("a member name containing HTML cannot run code on the coach's screen", async () => {
    const C2 = await device();
    await wizard(C2.page, 'Zed<img src=x onerror="window.__xss=1">');
    await signIn(C2.page, "zed@example.test");
    await settings(C2.page);
    await C2.page.fill("#acctJoinCode", memberCode);
    await C2.page.click("#acctJoinForm button[type=submit]");
    await C2.page.waitForFunction(() => !!document.getElementById("acctLeave"), null, { timeout: 10000 });
    await saved(A.page);
    await A.page.evaluate(() => document.querySelector('[data-tab="settings"]').click());
    await A.page.evaluate(() => { const b = document.querySelector('[data-go="coach"]'); if(b) b.click(); });
    await A.page.waitForTimeout(400);
    for(const tab of ["members", "class", "calendar"]){
      await A.page.evaluate((tb) => { const b = document.querySelector('[data-cotab="' + tb + '"]'); if(b) b.click(); }, tab);
      await A.page.waitForTimeout(300);
    }
    await settings(A.page);
    must(!(await A.page.evaluate(() => window.__xss)), "script ran");
    must((await stateOf(A.page)).coach.members.some(m => /^Zed</.test(m.name)), "the member is on the roster (so the screens above did render the name)");
    await C2.ctx.close();
  });

  await t("the member leaves the gym and stops receiving anything from it", async () => {
    await settings(B.page);
    await B.page.click("#acctLeave");
    await B.page.click("#cdYes");
    await B.page.waitForFunction(() => !!document.getElementById("acctJoinForm"), null, { timeout: 10000 });
    must(await count("select count(*)::int as n from public.gym_memberships where user_id = $1", [users["sam@example.test"]]) === 0, "membership gone");
  });

  await t("delete my account removes the login and the saved log", async () => {
    await settings(B.page);
    await B.page.click("#acctDelete");
    await Promise.all([B.page.waitForNavigation({ waitUntil: "load" }), B.page.click("#cdYes")]);
    await B.page.waitForTimeout(500);
    must(await count("select count(*)::int as n from auth.users where id = $1", [users["sam@example.test"]]) === 0, "login deleted");
    must(await count("select count(*)::int as n from public.user_docs where user_id = $1", [users["sam@example.test"]]) === 0, "log deleted");
    must(await B.page.isVisible("#gate"), "back on the welcome screen");
  });

  await t("demo mode never signs in or syncs", async () => {
    const D = await device();
    await D.page.goto(BASE + "?demo=gym", { waitUntil: "load" });
    await D.page.waitForTimeout(900);
    await D.page.evaluate(() => document.querySelector('[data-tab="settings"]').click());
    await D.page.waitForTimeout(300);
    must(!(await D.page.isVisible("#acctCard")), "no account card in demo");
    await D.ctx.close();
  });

  await browser.close();
  server.close();
  console.log("\n===== ACCOUNTS (browser) =====");
  results.forEach(r => console.log(r[0] + "  " + r[1]));
  console.log("PAGE ERRORS:", pageErrors.length, pageErrors.slice(0, 5));
  const pass = results.filter(r => r[0] === "PASS").length;
  console.log(`${pass}/${results.length}`);
  process.exit(pass === results.length && !pageErrors.length ? 0 : 1);
})();
