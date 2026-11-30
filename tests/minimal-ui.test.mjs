import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const page=read('public/index.html');
const app=read('public/app.js');
const css=read('public/workbench.css');

test('SQL Lab student UI contains only minimal header and workbench',()=>{
  assert.match(page,/class="minimal-header"/);
  assert.match(page,/class="minimal-brand"/);
  assert.match(page,/id="logout"/);
  assert.match(page,/class="ide-grid"/);
  for(const removed of ['class="sidebar"','class="topbar"','class="workspace-toolbar"','id="engine-nav"',
    'id="course-notice"','id="template-select"','id="clear-editor"','id="export-sql"',
    'id="engine-heading"','id="teacher-button"','id="top-avatar"']) {
    assert.ok(!page.includes(removed),removed+' should not be visible');
  }
});
test('student editor and classroom controls still exist',()=>{
  for(const id of ['auth','auth-form','shell','student-view','teacher-view','teacher-pg-check',
    'not-configured','provision-panel','provision-btn','editor-content','sql-editor',
    'run-sql','save-workspace','query-output','tables-list','refresh-tables','history-list']) {
    assert.ok(page.includes('id="'+id+'"'),id);
  }
  for(const reference of ['runSQL','refreshTables','editChanged','saveWorkspace','provision',
    'loadTeacher','checkPostgresConnection'])assert.ok(app.includes(reference),reference);
});
test('removed interface controls have no dangling event listeners',()=>{
  for(const ref of ["$('template-select')","$('clear-editor')","$('export-sql')",
    "$('engine-heading')","$('crumb-engine')","$('engine-description')",
    "$('sidebar-info')","$('top-avatar')","$('profile-name')","$('teacher-button')"]){
    assert.ok(!app.includes(ref),ref+' must not be accessed');
  }
  assert.match(app,/\$\('logout'\)\.addEventListener\('click',logout\)/);
  assert.match(app,/\$\('saved-status'\)\.textContent=label/);
  assert.match(page,/id="saved-status" class="sr-only"/);
});
test('SQL Lab fills viewport while allowing smaller screen layouts',()=>{
  assert.match(css,/#shell\.app-shell\s*\{[\s\S]*?flex-direction:column/);
  assert.match(css,/grid-template-columns:minmax\(185px,230px\) minmax\(0,1\.85fr\) minmax\(255px,1fr\)/);
  assert.match(css,/height:calc\(100dvh - 84px\)/);
  assert.match(css,/@media\(max-width:1200px\)/);
  assert.match(css,/@media\(max-width:760px\)/);
});
