import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const api=readFileSync(new URL('../api/index.js',import.meta.url),'utf8');
const frontend=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');

test('provisioning is idempotent and creates admin-owned schema with only student CREATE/USAGE privileges',()=>{
  const start=api.indexOf('async function provisionPg(uid)');
  const end=api.indexOf('async function userWorkspace',start);
  assert.ok(start>=0 && end>start);
  const code=api.slice(start,end);
  assert.match(code,/SELECT 1 FROM pg_roles WHERE rolname=\$1/);
  assert.match(code,/CREATE SCHEMA IF NOT EXISTS/);
  assert.doesNotMatch(code,/CREATE SCHEMA[^\n]*AUTHORIZATION/); // comment is allowed; SQL query never uses AUTHORIZATION
  assert.match(code,/GRANT USAGE, CREATE ON SCHEMA/);
  assert.match(code,/REVOKE ALL ON SCHEMA/);
  assert.match(code,/SELECT current_schema\(\)/);
  assert.match(code,/pgPersonalUrl\(uid\)/);
  assert.match(code,/phase/);
  assert.doesNotMatch(code,/console\.error\([^\n]*password/);
});
test('student is provisioned only after the isolated login has passed verification',()=>{
  const provision=api.indexOf('async function provisionPg(uid)');
  const smoke=api.indexOf('const ready=await check.query',provision);
  const metadata=api.indexOf("UPDATE lab_workspaces SET provisioned=true",smoke);
  assert.ok(provision>=0&&smoke>provision&&metadata>smoke);
});
test('teacher receives both Neon CREATE ROLE and CREATE SCHEMA permission indicators',()=>{
  assert.match(api,/roleCanCreateRoles/);
  assert.match(api,/roleCanCreateSchemas/);
  assert.match(frontend,/data\.roleCanCreateRoles/);
  assert.match(frontend,/data\.roleCanCreateSchemas/);
});
