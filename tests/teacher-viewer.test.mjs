import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path => readFileSync(new URL('../' + path,import.meta.url),'utf8');

test('teacher can open a visually complete student workspace from student detail',()=>{
  const page=read('public/index.html'),app=read('public/app.js'),viewer=read('public/teacher-viewer.js');
  assert.match(page,/teacher-viewer\.js\?v=/);
  assert.match(page,/teacher-viewer\.css\?v=/);
  assert.match(app,/data-open-student-view/);
  assert.match(app,/SQLLabTeacherViewer\.open\(state\.currentStudent\)/);
  assert.match(viewer,/tl-schema-list/);
  assert.match(viewer,/tl-sql-draft/);
  assert.match(viewer,/tl-result/);
  assert.match(viewer,/tl-preview-cards/);
  assert.match(viewer,/teacher-student/);
  assert.match(viewer,/teacher-inspect/);
  assert.match(viewer,/role','dialog/);
  assert.match(viewer,/aria-modal/);
  assert.match(viewer,/closeTeacherViewer/);
  assert.match(viewer,/teacherEscape/);
});

test('server grants teacher inspection only to authenticated teachers, not arbitrary SQL',()=>{
  const api=read('api/index.js');
  const at=api.indexOf("if(action==='teacher-inspect'");
  const end=api.indexOf("return json(res,404",at);
  const endpoint=api.slice(at,end);
  assert.ok(at>0&&end>at);
  assert.match(endpoint,/await auth\(req,true\)/);
  assert.match(endpoint,/SELECT id FROM lab_users WHERE id=\$1/);
  assert.match(endpoint,/ws\?\.provisioned/);
  assert.match(endpoint,/inspectPg\(uid,String\(req\.query\.table\|\|''\),50\)/);
  assert.doesNotMatch(endpoint,/runPg\(uid,req\./);
  assert.doesNotMatch(endpoint,/provisionPg|UPDATE lab_workspaces|DROP TABLE/);
  const helper=api.slice(api.indexOf('async function inspectPgQuery'),api.indexOf('export default'));
  assert.match(helper,/pgPersonalUrl\(uid\)/);
  assert.match(helper,/BEGIN TRANSACTION READ ONLY/);
  assert.match(helper,/ROLLBACK/);
  assert.match(helper,/available\.includes\(table\)/);
  assert.match(helper,/replaceAll\('"','""'\)/);
  assert.match(helper,/LIMIT '\+\(limit===50\?50:8\)/);
});

test('schema explorer grows to use full sidebar rather than 240px max',()=>{
  const student=read('public/workbench.css'),teacher=read('public/teacher-viewer.css');
  assert.match(student,/#shell #student-view \.wb-schema \.tables-list\{[\s\S]*?max-height:none;[\s\S]*?overflow-y:auto;/);
  assert.match(student,/#shell #student-view \.wb-schema \.explorer-panel\{[\s\S]*?flex:1 1 auto;/);
  assert.match(teacher,/\.tl-schema-list\{[^}]*flex:1;[^}]*max-height:none;[^}]*overflow-y:auto/);
  assert.match(teacher,/\.tl-viewer-grid\{[^}]*grid-template-columns/);
  assert.match(teacher,/\.tl-readonly-indicator/);
});
