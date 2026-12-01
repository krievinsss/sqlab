import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = file => readFileSync(new URL('../' + file,import.meta.url),'utf8');

test('both classroom and login screens have accessible theme toggles',()=>{
  const html = read('public/index.html');
  assert.match(html,/theme\.js\?v=/);
  assert.match(html,/theme\.css\?v=/);
  assert.equal((html.match(/data-theme-toggle/g)||[]).length,2);
  assert.match(html,/aria-label="Pārslēgt uz tumšo režīmu"/);
  assert.match(html,/class="theme-actions"/);
  assert.match(html,/class="auth-theme-row"/);
});

test('theme choice persists across page reloads, handles blocked storage, and updates all controls',()=>{
  const js = read('public/theme.js');
  assert.match(js,/localStorage\.getItem\(KEY\)/);
  assert.match(js,/localStorage\.setItem\(KEY,mode\)/);
  assert.match(js,/document\.documentElement\.dataset\.theme = mode/);
  assert.match(js,/setTheme\(selected,false\)/);
  assert.match(js,/querySelectorAll\('\[data-theme-toggle\]'\)/);
  assert.match(js,/aria-label/);
  assert.match(js,/SQLLabTheme/);
  assert.match(js,/catch \{/);
});

test('student, teacher, read-only viewer and sign-in have theme-specific styles',()=>{
  const css = read('public/theme.css');
  assert.match(css,/:root\[data-theme="dark"\]/);
  assert.match(css,/:root\[data-theme="light"\]/);
  for(const name of ['#student-view','#teacher-view','.tl-viewer','.wb-schema','.wb-preview','.result-table','#sql-editor','.auth-intro','.auth-card','.theme-toggle']){
    assert.ok(css.includes(name),'Theme missing '+name);
  }
  assert.match(css,/focus-visible/);
  assert.match(css,/scrollbar-color/);
});
