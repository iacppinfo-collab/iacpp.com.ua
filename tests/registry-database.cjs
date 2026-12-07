const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(__dirname, '..');
const schema = fs.readFileSync(path.join(root, 'supabase/registry.sql'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261207_optional_profile_fields.sql'), 'utf8');
// Exercise the actual previously deployed schema, not a handwritten approximation.
const previousSchema = execFileSync('git', ['show', 'ba0ca74:supabase/registry.sql'], { cwd: root, encoding: 'utf8' });
const adminId = '11111111-1111-4111-8111-111111111111';

async function setup(db, source) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
  `);
  await db.exec(source);
  await db.query('insert into auth.users (id) values ($1)', [adminId]);
  await db.query('insert into public.registry_admins (user_id) values ($1)', [adminId]);
}

async function checkOptionalFields(db) {
  const first = (await db.query('insert into public.registry_profiles default values returning *')).rows[0];
  const second = (await db.query('insert into public.registry_profiles default values returning *')).rows[0];
  assert.notEqual(first.id, second.id);
  for (const record of [first, second]) {
    assert.equal(record.status, 'draft');
    for (const key of ['member_number', 'country_code', 'latitude', 'longitude']) assert.equal(record[key], null);
    for (const key of ['display_name', 'country_name', 'city_name']) assert.deepEqual(record[key], { ua: '', en: '' });
  }
  await db.query(`update public.registry_profiles set display_name = $1, latitude = 50.45, status = 'published' where id = $2`, [{ ua: 'Local test', en: '' }, first.id]);
  await db.query(`update public.registry_profiles set member_number = 'TEST-OPTIONAL' where id = $1`, [first.id]);
  await assert.rejects(db.query(`update public.registry_profiles set member_number = 'TEST-OPTIONAL' where id = $1`, [second.id]), error => error.code === '23505');
  for (const assignment of ["member_number = ''", "country_code = 'U'", 'latitude = 90', 'longitude = 181', "status = 'invalid'", "display_name = '[]'::jsonb"]) {
    await assert.rejects(db.query(`update public.registry_profiles set ${assignment} where id = $1`, [second.id]), error => error.code === '23514');
  }

  await db.exec('set role anon;');
  assert.equal((await db.query("select count(*)::int as n from public.registry_profiles where status <> 'published'")).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int as n from public.registry_profiles where id = $1', [first.id])).rows[0].n, 1);
  await assert.rejects(db.exec('insert into public.registry_profiles default values;'), error => error.code === '42501');
  await db.exec('reset role; set role authenticated;');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", ['99999999-9999-4999-8999-999999999999']);
  await assert.rejects(db.exec('insert into public.registry_profiles default values;'), error => error.code === '42501');
  assert.equal((await db.query('select count(*)::int as n from public.registry_profiles where id = $1', [second.id])).rows[0].n, 0);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [adminId]);
  assert.equal((await db.query('select count(*)::int as n from public.registry_profiles where id = $1', [second.id])).rows[0].n, 1);
  await db.exec('insert into public.registry_profiles default values;');
  await db.exec('reset role;');
}

(async () => {
  for (const migrated of [false, true]) {
    const db = new PGlite();
    try {
      await setup(db, migrated ? previousSchema : schema);
      if (migrated) {
        await db.exec(`insert into public.registry_profiles (member_number, display_name, country_code, country_name, city_name, latitude, longitude)
          values ('EXISTING-TEST', '{"ua":"Existing test","en":"Existing test"}', 'UA', '{"ua":"Ukraine","en":"Ukraine"}', '{"ua":"Kyiv","en":"Kyiv"}', 50.45, 30.52);`);
        const before = (await db.query('select * from public.registry_profiles order by id')).rows;
        const policies = (await db.query("select policyname, cmd, roles, qual, with_check from pg_policies where schemaname = 'public' order by tablename, policyname")).rows;
        await db.exec(migration);
        await db.exec(migration);
        assert.deepEqual((await db.query('select * from public.registry_profiles order by id')).rows, before);
        assert.deepEqual((await db.query("select policyname, cmd, roles, qual, with_check from pg_policies where schemaname = 'public' order by tablename, policyname")).rows, policies);
      }
      await checkOptionalFields(db);
    } finally { await db.close(); }
  }
  console.log(JSON.stringify({ freshSchema: 'passed', existingDatabaseMigration: 'passed', repeatableMigration: true, existingRecordsAndPoliciesPreserved: true, blankAndPartialProfiles: 'passed', uniqueNumbersAndFormats: 'passed', roleSecurity: 'passed', database: 'isolated in-memory PostgreSQL', liveDatabaseWrites: 0 }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
