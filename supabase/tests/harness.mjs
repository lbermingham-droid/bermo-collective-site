// Test harness: a real Postgres (PGlite, in process) with the two things
// Supabase provides that the migration relies on: the auth schema
// (auth.users, auth.uid()) and the anon / authenticated roles.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

export async function makeDb(){
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create schema auth;
    create schema extensions;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role anon nologin;
    create role authenticated nologin;
    grant usage on schema public, auth, extensions to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `);
  const dir = join(here, "..", "migrations");
  for(const f of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()){
    await db.exec(readFileSync(join(dir, f), "utf8"));
  }
  return db;
}

export async function addUser(db, email){
  const r = await db.query("insert into auth.users (email) values ($1) returning id", [email]);
  return r.rows[0].id;
}

// Run as a signed-in person (or as a signed-out visitor when uid is null).
export async function as(db, uid, fn){
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || ""]);
    return fn(tx);
  });
}

const CASTS = { p_docs: "jsonb", p_gym: "uuid", p_user: "uuid", p_since: "timestamptz", p_limit: "int", p_days: "int", p_max_uses: "int" };
// Same call shape as supabase.rpc(name, args).
export async function rpc(db, uid, name, args = {}){
  const keys = Object.keys(args);
  const sql = `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}${CASTS[k] ? "::" + CASTS[k] : ""}`).join(", ")}) as r`;
  const vals = keys.map(k => (args[k] !== null && typeof args[k] === "object") ? JSON.stringify(args[k]) : args[k]);
  return as(db, uid, async (tx) => (await tx.query(sql, vals)).rows[0].r);
}

export function reporter(title){
  const results = [];
  return {
    async t(name, fn){
      try{ await fn(); results.push(["PASS", name]); }
      catch(e){ results.push(["FAIL", name + " — " + String(e && e.message || e).split("\n")[0].slice(0, 200)]); }
    },
    done(){
      console.log(`\n===== ${title} =====`);
      results.forEach(r => console.log(r[0] + "  " + r[1]));
      const pass = results.filter(r => r[0] === "PASS").length;
      console.log(`${pass}/${results.length}`);
      if(pass !== results.length) process.exit(1);
    },
  };
}

export async function denied(p){
  let allowed = false;
  try{ await p; allowed = true; }catch(e){ return String(e.message || e); }
  if(allowed) throw new Error("expected this to be refused, but it was allowed");
}
export function eq(a, b, msg){ if(JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || "not equal") + ": " + JSON.stringify(a) + " vs " + JSON.stringify(b)); }
export function ok(v, msg){ if(!v) throw new Error(msg || "expected true"); }
