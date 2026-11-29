import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('light workbench is loaded on the existing SQL Lab page',()=>{
  const page=read('public/index.html');
  assert.match(page,/workbench\.css/);
  assert.match(page,/workbench\.js/);
  for(const id of ['tables-list','sql-editor','query-output','run-sql','history-list'])assert.ok(page.includes('id="'+id+'"'),id);
});
test('student schema and table previews are read-only and use isolated user credentials',()=>{
  const api=read('api/index.js');
  const start=api.indexOf("if(action==='inspect'");
  const end=api.indexOf("if(action==='explore'",start);
  assert.ok(start>0&&end>start);
  const inspect=api.slice(start,end);
  assert.match(inspect,/auth\(req\)/);
  assert.match(inspect,/ws\?\.provisioned/);
  assert.match(inspect,/available\.includes\(table\)/);
  assert.match(inspect,/SELECT \* FROM/);
  assert.doesNotMatch(inspect,/metaPool\.query|DELETE FROM|DROP TABLE|INSERT INTO|UPDATE /);
});
test('existing SQLite persistence and PostgreSQL/MySQL engines remain in place',()=>{
  const app=read('public/app.js');
  const api=read('api/index.js');
  assert.match(app,/sqliteDb\.export\(\)/);
  assert.match(app,/window\.SQLLabRuntime=/);
  assert.match(app,/onExecuted\?\.\(\)/);
  assert.match(api,/PG_LAB_ADMIN_URL/);
  assert.match(api,/MYSQL_LAB_ADMIN_URL/);
});
