const $=id=>document.getElementById(id);
const state={role:'guest',user:null,engine:'postgres',engines:{postgres:false},workspaces:[],workspace:null,history:[],dirty:false,teacherStudents:[],currentStudent:null,loading:false,saveTimer:null};
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(message,error=false){const e=document.createElement('div');e.className='toast-msg'+(error?' err':'');e.textContent=message;$('toast').append(e);setTimeout(()=>e.remove(),4600);}
async function api(action,{method='GET',data,query={}}={}) {
  const qs=new URLSearchParams({action,...query});
  const response=await fetch('/api?'+qs,{method,credentials:'same-origin',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
  let payload;try{payload=await response.json();}catch{throw new Error('Neizdevās nolasīt servera atbildi.');}
  if(!response.ok)throw new Error(payload.error||'Servera kļūda.');return payload;
}
function initialDraft(){return `-- PostgreSQL SQL redaktors
-- Ieraksti savu pirmo SQL komandu.

`;}
function setSaveStatus(label){$('saved-status').textContent=label;}
function setLoading(value){state.loading=value;$('run-sql').disabled=value;$('save-workspace').disabled=value;$('run-sql').innerHTML=value?'◌ Izpilda...':'<span>▶</span> Izpildīt SQL';}
function lines(){const t=$('sql-editor');$('line-numbers').textContent=Array.from({length:Math.min(500,t.value.split('\n').length)},(_,i)=>i+1).join('\n');$('line-numbers').scrollTop=t.scrollTop;}
async function refreshWorkspace(){
  const engine=state.engine;const response=await api('workspace',{query:{engine}});
  if(engine!==state.engine)return;
  state.workspace=response.workspace;state.history=response.history;state.dirty=false;
  $('sql-editor').value=response.workspace.draft_sql||initialDraft(engine);lines();
  const ready=response.workspace.provisioned;
  $('not-configured').classList.toggle('hidden',response.configured);
  $('provision-panel').classList.toggle('hidden',!response.configured||ready);
  $('editor-content').classList.toggle('hidden',!response.configured||!ready);
  setSaveStatus('● Saglabāts');setResults(null);await refreshTables();renderHistory();
}
async function setEngine(engine){
  if(state.role!=='student'||engine!=='postgres')return;if(engine===state.engine&&state.workspace)return;
  if(state.dirty)try{await saveWorkspace({quiet:true});}catch(e){toast('Iepriekšējās izmaiņas nav saglabātas: '+e.message,true);return;}
  state.engine='postgres';state.workspace=null;
  $('editor-content').classList.add('hidden');$('provision-panel').classList.add('hidden');$('not-configured').classList.add('hidden');
  try{await refreshWorkspace();}catch(e){toast(e.message,true);}
}
function setResults(result){
  const output=$('query-output');$('result-status').textContent='—';$('run-meta').textContent='Gaida pirmo vaicājumu';
  if(!result){output.innerHTML='<div class="empty-results"><div class="empty-icon">⌁</div><h3>Šeit redzēsi rezultātus</h3><p>Uzraksti SQL vaicājumu un nospied “Izpildīt SQL”.</p></div>';return;}
  if(result.error){output.innerHTML='<div class="error-output">'+escapeHtml(result.error)+'</div>';$('result-status').textContent='Kļūda';$('result-status').style.color='var(--red)';$('run-meta').textContent='Pārbaudi vaicājuma sintaksi un datus';return;}
  $('result-status').style.color='var(--green)';$('result-status').textContent='Izpildīts';$('run-meta').textContent=`${result.rowCount??0} rindas · ${result.elapsedMs||0} ms`;
  if(!result.columns?.length){output.innerHTML='<div class="result-message">✓ Vaicājums izpildīts. '+(result.rowCount??0)+' ietekmētie ieraksti.</div>';return;}
  const cols=result.columns.slice(0,30);const rows=(result.rows||[]).slice(0,150);
  output.innerHTML=`<table class="result-table"><thead><tr>${cols.map(c=>`<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(c=>{const v=r?.[c];return `<td class="${v===null?'null-cell':''}" title="${escapeHtml(v===null?'NULL':typeof v==='object'?JSON.stringify(v):String(v??''))}">${escapeHtml(v===null?'NULL':typeof v==='object'?JSON.stringify(v):String(v??''))}</td>`;}).join('')}</tr>`).join('')}</tbody></table>${result.truncated?'<div class="result-message">Parādītas pirmās 150 rindas.</div>':''}`;
}
async function refreshTables(){
  const engine=state.engine;let tables=[];
  try {
    if(state.workspace?.provisioned){tables=(await api('explore',{query:{engine}})).tables||[];}
  }catch(e){$('tables-list').innerHTML=`<div class="side-muted">${escapeHtml(e.message)}</div>`;return;}
  if(engine!==state.engine)return;
  $('tables-list').innerHTML=tables.length?tables.map(t=>`<button class="table-item" data-table="${escapeHtml(t)}"><span>▤ ${escapeHtml(t)}</span><span>↗</span></button>`).join(''):'<div class="side-muted">Tabulu vēl nav. Izveido pirmo!</div>';
  // Tabulas klikšķis tikai atver priekšskatījumu. Dubultklikšķi apstrādā workbench.js.
}
function renderHistory(){
  $('history-list').innerHTML=state.history.length?state.history.map((h,i)=>`<button class="history-item" data-idx="${i}"><code>${escapeHtml(h.statement_preview)}</code><small><span class="${h.success?'good':'bad'}">${h.success?'● Izdevās':'● Kļūda'}</span> · ${new Date(h.created_at).toLocaleString('lv-LV')}</small></button>`).join(''):'<div class="side-muted">Vaicājumu vēl nav</div>';
  document.querySelectorAll('.history-item').forEach(b=>b.addEventListener('click',()=>{$('sql-editor').value=state.history[Number(b.dataset.idx)].statement_preview;editChanged();}));
}
function editChanged(){state.dirty=true;setSaveStatus('● Nesaglabāts');lines();clearTimeout(state.saveTimer);state.saveTimer=setTimeout(()=>{if(state.role==='student')saveWorkspace({quiet:true}).catch(()=>{})},1600);}
async function saveWorkspace({quiet=false}={}){
  if(state.role!=='student'||!state.workspace)return;
  clearTimeout(state.saveTimer);
  const engine=state.engine,draftSql=$('sql-editor').value;
  const data={engine,draftSql};
  setSaveStatus('● Saglabā...');
  await api('save',{method:'POST',data});
  if(engine===state.engine&&draftSql===$('sql-editor').value){state.dirty=false;setSaveStatus('● Saglabāts');}
  if(!quiet)toast('Projekts saglabāts!');
}
async function runSQL(){
  if(state.loading||state.role!=='student')return;
  const engine=state.engine,sql=$('sql-editor').value.trim();if(!sql){toast('Vispirms ieraksti SQL komandu.',true);return;}
  setLoading(true);const start=performance.now();
  try{
    const result=await api('run',{method:'POST',data:{engine,sql}});
    await saveWorkspace({quiet:true});
    setResults(result);await refreshTables();window.SQLLabRuntime?.onExecuted?.();
    const h={statement_preview:sql.slice(0,1200),success:true,created_at:new Date().toISOString()};state.history.unshift(h);state.history=state.history.slice(0,12);renderHistory();
  }catch(e){
    setResults({error:e.message});
    const h={statement_preview:sql.slice(0,1200),success:false,created_at:new Date().toISOString()};state.history.unshift(h);state.history=state.history.slice(0,12);renderHistory();
  }finally{setLoading(false);}
}
async function provision(){const engine=state.engine;try{$('provision-btn').disabled=true;$('provision-btn').textContent='Veido datubāzi...';await api('provision',{method:'POST',data:{engine}});toast('Personīgā datubāze izveidota!');await refreshWorkspace();}catch(e){toast('Neizdevās izveidot: '+e.message,true);}finally{$('provision-btn').disabled=false;$('provision-btn').textContent='+ Izveidot manu datubāzi';}}
async function logout(){try{await api('logout',{method:'POST'});}catch{}location.reload();}
function showAuth(){state.role='guest';$('shell').classList.add('hidden');$('auth').classList.remove('hidden');}
function showShell(){
  $('auth').classList.add('hidden');
  $('shell').classList.remove('hidden');
  if(state.role==='teacher'){
    $('student-view').classList.add('hidden');
    $('teacher-view').classList.remove('hidden');
    $('teacher-pg-message').textContent=state.engines.postgres
      ? 'Pārbaudi PostgreSQL savienojumu, pirms pārslēdz visu klasi.'
      : 'PostgreSQL laboratorija nav pieslēgta. Pārbaudi Vercel vides mainīgos.';
    loadTeacher().catch(e=>toast(e.message,true));
  }else{
    $('teacher-view').classList.add('hidden');
    $('student-view').classList.remove('hidden');
    state.workspace=null;
    setEngine('postgres');
  }
}
async function boot(){
  try{const me=await api('me');state.role=me.role;state.engines=me.engines||state.engines;state.user=me.user||null;state.workspaces=me.workspaces||[];if(me.role==='guest')showAuth();else showShell();}
  catch(e){showAuth();toast('Nevar pieslēgties: '+e.message,true);}
}
async function checkPostgresConnection(){
  const target=$('teacher-pg-message'),button=$('teacher-pg-check');
  if(button)button.disabled=true;
  target.textContent='Pārbauda PostgreSQL laboratorijas savienojumu...';
  try{
    const data=await api('pg-check');
    if(!data.connected){
      target.textContent='PostgreSQL laboratorijas savienojumu neizdevās pārbaudīt.';
    }else if(!data.roleCanCreateRoles || !data.roleCanCreateSchemas){
      target.textContent='⚠ Savienojums darbojas, bet Neon lomai trūkst tiesību: '+
        (!data.roleCanCreateRoles?'CREATE ROLE ':'')+
        (!data.roleCanCreateSchemas?'CREATE SCHEMA':'')+
        '. Neon Connect sadaļā izvēlies projekta īpašnieka lomu un tiešo savienojumu.';
    }else{
      target.textContent='✓ Savienojums darbojas, CREATE ROLE un CREATE SCHEMA tiesības pieejamas. Pārbaudi ar testa skolēnu!';
    }
  }catch(error){
    target.textContent='⚠ '+error.message+' Pārbaudi Vercel PG_LAB_ADMIN_URL.';
  }finally{if(button)button.disabled=false;}
}
function teacherStat(name,value){return `<div class="stat"><strong>${value}</strong><span>${name}</span></div>`}
async function loadTeacher(){
  const data=await api('teacher');state.teacherStudents=data.students||[];
  $('stats-row').innerHTML=teacherStat('Reģistrēti skolēni',state.teacherStudents.length)+teacherStat('SQL pieprasījumi',state.teacherStudents.reduce((x,s)=>x+s.query_count,0))+teacherStat('Izveidotas darba vides',state.teacherStudents.reduce((x,s)=>x+s.workspace_count,0));
  $('student-list').innerHTML=state.teacherStudents.length?state.teacherStudents.map(s=>`<button class="student-entry" data-uid="${s.id}"><span class="avatar">${escapeHtml(s.display_name.charAt(0).toUpperCase())}</span><span class="student-text"><strong>${escapeHtml(s.display_name)}</strong><small>${escapeHtml(s.class_group||'—')} · @${escapeHtml(s.username)}</small></span><span class="entry-count">${s.query_count} SQL</span></button>`).join(''):'<div class="side-muted">Vēl nav reģistrētu skolēnu.</div>';
  document.querySelectorAll('.student-entry').forEach(b=>b.addEventListener('click',()=>loadTeacherStudent(b.dataset.uid).catch(e=>toast(e.message,true))));
}
async function loadTeacherStudent(uid){
  const data=await api('teacher-student',{query:{uid}});state.currentStudent=uid;
  document.querySelectorAll('.student-entry').forEach(b=>b.classList.toggle('selected',b.dataset.uid===uid));
  const u=data.student,ws=(data.workspaces||[]).filter(w=>w.engine==='postgres'),logs=(data.logs||[]).filter(l=>l.engine==='postgres');
  $('student-detail').innerHTML=`<h3>${escapeHtml(u.display_name)}</h3><p class="muted">@${escapeHtml(u.username)} · ${escapeHtml(u.class_group||'Grupa nav norādīta')}</p><div class="teacher-student-actions">${ws.some(w=>w.provisioned)?'<button type="button" class="btn primary" data-open-student-view>▦ Atvērt skolēna darba vidi</button>':'<span class="muted">Skolēnam vēl nav izveidota PostgreSQL darba vide.</span>'}</div><h4>Darba vides</h4><div>${ws.length?ws.map(w=>`<span class="chip">${escapeHtml(w.engine)} ${w.provisioned?'✓':'(nav inicializēta)'}</span>`).join(''):'<span class="muted">Vēl nav izveidota neviena darba vide.</span>'}</div><h4>Saglabātais SQL kods</h4>${ws.map(w=>`<details><summary style="cursor:pointer;color:#adbdf4">${escapeHtml(w.engine)} redaktors</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:250px;overflow:auto;font-size:11px;color:#b5c9e5">${escapeHtml(w.draft_sql||'Nav saglabāta koda.')}</pre></details>`).join('')}<h4>SQL aktivitāte (${logs.length} jaunākie ieraksti)</h4>${logs.length?logs.map(l=>`<div class="log-entry ${l.success?'':'error'}"><span class="chip">${escapeHtml(l.engine)}</span><code>${escapeHtml(l.statement_preview)}</code><small>${new Date(l.created_at).toLocaleString('lv-LV')} · ${l.success?'Izpildīts':'Kļūda: '+escapeHtml(l.error_summary||'')}${l.duration_ms?' · '+l.duration_ms+'ms':''}</small></div>`).join(''):'<p class="muted">Pagaidām nav SQL vēstures.</p>'}`;
}
let signup=false;
$('auth-switch').addEventListener('click',()=>{signup=!signup;$('signup-fields').classList.toggle('hidden',!signup);$('auth-title').textContent=signup?'Izveido savu kontu':'Pieslēgties laboratorijai';$('auth-desc').textContent=signup?'Tavs SQL projekts būs saglabāts starp nodarbībām.':'Turpini darbu ar savu datubāzi.';$('auth-submit').innerHTML=signup?'Izveidot kontu <span>→</span>':'Pieslēgties <span>→</span>';$('auth-switch').innerHTML=signup?'Jau ir konts? <strong>Pieslēgties</strong>':'Vēl nav konta? <strong>Izveidot kontu</strong>';});
$('auth-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,fd=new FormData(form),data=Object.fromEntries(fd.entries());const btn=$('auth-submit');btn.disabled=true;try{await api(signup?'signup':'login',{method:'POST',data});await boot();toast(signup?'Konts izveidots!':'Esi pieslēdzies!');}catch(err){toast(err.message,true);}finally{btn.disabled=false;}});
$('sql-editor').addEventListener('input',editChanged);
$('sql-editor').addEventListener('scroll',()=>{$('line-numbers').scrollTop=$('sql-editor').scrollTop;});
$('sql-editor').addEventListener('keydown',e=>{if(e.key==='Tab'){e.preventDefault();const t=e.target,start=t.selectionStart;t.setRangeText('  ',start,t.selectionEnd,'end');editChanged();}if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();runSQL();}});
$('run-sql').addEventListener('click',runSQL);
$('save-workspace').addEventListener('click',()=>saveWorkspace().catch(e=>toast(e.message,true)));
$('refresh-tables').addEventListener('click',()=>refreshTables().catch(e=>toast(e.message,true)));
$('provision-btn').addEventListener('click',provision);
$('logout').addEventListener('click',logout);
$('student-detail').addEventListener('click',event=>{
  if(!event.target.closest('[data-open-student-view]')||!state.currentStudent)return;
  if(window.SQLLabTeacherViewer)window.SQLLabTeacherViewer.open(state.currentStudent);
  else toast('Skolēna darba vides skats nav ielādēts.',true);
});
$('teacher-refresh').addEventListener('click',()=>loadTeacher().catch(e=>toast(e.message,true)));
$('teacher-pg-check').addEventListener('click',checkPostgresConnection);
window.addEventListener('beforeunload',e=>{if(state.dirty){e.preventDefault();e.returnValue='';}});
window.SQLLabRuntime={state,refreshTables,api,runSQL,editChanged};
boot();
