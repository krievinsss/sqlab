import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('PostgreSQL is the default for configured schools; SQLite remains the safe fallback',()=>{
  const app=read('public/app.js');
  const matched=app.match(/function defaultEngine\(engines\)\{[^}]+\}/);
  assert.ok(matched,'Default engine function is present');
  const context={};
  vm.runInNewContext(matched[0]+'; globalThis.choose=defaultEngine;',context);
  assert.equal(context.choose({postgres:true,sqlite:true}),'postgres');
  assert.equal(context.choose({postgres:false,sqlite:true}),'sqlite');
  assert.match(app,/setEngine\(defaultEngine\(state\.engines\)\)/);
  assert.match(app,/state\.workspace=null/);
});
test('Existing workspaces are accessible without a destructive database migration',()=>{
  const page=read('public/index.html');
  const app=read('public/app.js');
  assert.match(page,/<details id="legacy-workspaces"/);
  for(const engine of ['postgres','sqlite','mysql'])
    assert.match(page,new RegExp('data-engine="'+engine+'"'));
  assert.match(page,/id="course-notice"/);
  assert.match(app,/sqliteDb\.export\(\)/);
  assert.match(app,/saveWorkspace\(\{quiet:true\}\)/);
  assert.doesNotMatch(app,/DROP DATABASE|TRUNCATE TABLE/);
});
test('PostgreSQL readiness check only works for the teacher, without publishing connection secrets',()=>{
  const api=read('api/index.js');
  const start=api.indexOf("if(action==='pg-check'");
  const end=api.indexOf("if(action==='signup'",start);
  assert.ok(start>0&&end>start);
  const handler=api.slice(start,end);
  assert.match(handler,/auth\(req,true\)/);
  assert.match(handler,/configured\('postgres'\)/);
  assert.match(handler,/client\.query\('SELECT 1'\)/);
  assert.doesNotMatch(handler,/password:|secret\(\)/);
});
