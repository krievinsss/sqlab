import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('existing workbench remains the only SQL editor',()=>{
  const page=read('public/index.html');
  assert.match(page,/workbench\.css/);
  assert.match(page,/workbench\.js/);
  for(const id of ['tables-list','sql-editor','query-output','run-sql','history-list']) {
    assert.ok(page.includes('id="'+id+'"'),id);
  }
  assert.doesNotMatch(page,/sql-wasm\.js/);
});

test('student inspection uses restricted PostgreSQL connections and read-only queries',()=>{
  const api=read('api/index.js');
  const start=api.indexOf("if(action==='inspect'");
  const end=api.indexOf("if(action==='explore'",start);
  assert.ok(start>0&&end>start);
  const inspect=api.slice(start,end);
  assert.match(inspect,/auth\(req\)/);
  assert.match(inspect,/ws\?\.provisioned/);
  assert.match(inspect,/inspectPg\(u\.id/);
  const helper=api.slice(api.indexOf('async function inspectPg(uid,'),api.indexOf('export default'));
  assert.match(helper,/available\.includes\(table\)/);
  assert.match(helper,/SELECT \* FROM/);
  assert.match(helper,/is_primary/);
  assert.match(api,/BEGIN TRANSACTION READ ONLY/);
  assert.doesNotMatch(inspect,/metaPool\.query|DELETE FROM|DROP TABLE|INSERT INTO|UPDATE /);
});

test('Workbench never overwrites editor SQL on a single table click',()=>{
  const app=read('public/app.js'),workbench=read('public/workbench.js');
  assert.match(app,/onExecuted\?\.\(\)/);
  assert.match(app,/window\.SQLLabRuntime=/);
  assert.match(workbench,/dblclick/);
  assert.doesNotMatch(app,/document\.querySelectorAll\('\.table-item'\)\.forEach\(btn=>btn\.addEventListener\('click'/);
  assert.doesNotMatch(workbench,/sqlite|mysql/i);
});

test('deployment has no SQLite/MySQL client engines or WASM dependency',()=>{
  const pkg=JSON.parse(read('package.json')),build=read('scripts/build.mjs');
  assert.deepEqual(Object.keys(pkg.dependencies),['pg']);
  assert.doesNotMatch(build,/sql-wasm|sql\.js/i);
});
