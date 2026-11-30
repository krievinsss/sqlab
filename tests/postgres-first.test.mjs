import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('the classroom always loads PostgreSQL, even without configured PG',()=>{
  const app=read('public/app.js'),page=read('public/index.html');
  assert.match(app,/setEngine\('postgres'\)/);
  assert.match(app,/engines:\{postgres:false\}/);
  assert.doesNotMatch(app,/sqlite|mysql/i);
  assert.match(page,/id="shell"/);
  assert.match(page,/class="minimal-header"/);
  assert.match(page,/id="logout"/);
  assert.doesNotMatch(page,/sqlite|mysql/i);
  assert.match(page,/id="not-configured"/);
});
test('the API exposes only PostgreSQL execution paths',()=>{
  const api=read('api/index.js');
  assert.match(api,/ENGINE_SET = new Set\(\['postgres'\]\)/);
  assert.match(api,/PG_LAB_ADMIN_URL/);
  assert.match(api,/await runPg\(u\.id,q\)/);
  assert.doesNotMatch(api,/mysql|sqlite/i);
  assert.doesNotMatch(api,/DROP TABLE|TRUNCATE TABLE|DROP DATABASE/i);
});
test('teacher-only PostgreSQL readiness check remains available',()=>{
  const api=read('api/index.js');
  const start=api.indexOf("if(action==='pg-check'");
  const end=api.indexOf("if(action==='signup'",start);
  assert.ok(start>0&&end>start);
  const check=api.slice(start,end);
  assert.match(check,/auth\(req,true\)/);
  assert.match(check,/configured\('postgres'\)/);
  assert.match(check,/rolcreaterole OR rolsuper/);
  assert.match(check,/can_create_schemas/);
  assert.doesNotMatch(check,/password:|secret\(\)/);
});
test('legacy metadata rows remain intact in schema for backward compatibility',()=>{
  const schema=read('db/schema.sql');
  assert.match(schema,/sqlite_data TEXT/);
  assert.match(schema,/engine IN \('sqlite','postgres','mysql'\)/);
  assert.doesNotMatch(schema,/DROP TABLE|TRUNCATE TABLE|DELETE FROM/i);
});
