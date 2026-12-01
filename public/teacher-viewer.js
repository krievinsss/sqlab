/* Teacher workspace viewer — read-only snapshot of a student's actual database. */
const teacherRuntime = window.SQLLabRuntime;
const teacherEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[char]));
const teacherCell = value => value === null ? 'NULL' : typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');

let teacherViewer = null;
let teacherViewerUid = '';
let teacherViewerGeneration = 0;
let teacherViewerSelected = '';
let teacherViewerOpener = null;
const teacherViewerCache = new Map();

function teacherEl(id){ return teacherViewer?.querySelector('#' + id); }

function setupTeacherViewer(){
  if(teacherViewer) return;
  teacherViewer = document.createElement('section');
  teacherViewer.id = 'teacher-student-viewer';
  teacherViewer.className = 'tl-viewer hidden';
  teacherViewer.setAttribute('role','dialog');
  teacherViewer.setAttribute('aria-modal','true');
  teacherViewer.setAttribute('aria-label','Skolēna PostgreSQL darba vides apskate');
  teacherViewer.innerHTML = [
    '<div class="tl-viewer-shell">',
      '<header class="tl-viewer-bar">',
        '<div class="tl-viewer-heading"><strong id="tl-student-name">Skolēna darba vide</strong>',
          '<span id="tl-student-subtitle">PostgreSQL · tikai lasīšanas režīms</span></div>',
        '<div class="tl-viewer-controls">',
          '<span class="tl-readonly-indicator">● TIKAI APSKATE</span>',
          '<button type="button" class="btn outline" id="tl-refresh">↻ Atjaunot</button>',
          '<button type="button" class="btn primary" id="tl-close">← Atpakaļ uz skolotāja paneli</button>',
        '</div>',
      '</header>',
      '<div class="tl-viewer-grid">',
        '<aside class="tl-schema">',
          '<div class="tl-pane-title"><strong>▦ Schema Explorer</strong><span class="tl-count" id="tl-count">0</span></div>',
          '<div class="tl-schema-list" id="tl-schema-list"><div class="tl-empty">Ielādē tabulas...</div></div>',
        '</aside>',
        '<main class="tl-center">',
          '<section class="tl-panel tl-draft-panel">',
            '<div class="tl-pane-title"><strong>● query.sql</strong><span id="tl-updated">Saglabātais SQL kods</span></div>',
            '<pre class="tl-sql-draft" id="tl-sql-draft" tabindex="0">Ielādē...</pre>',
          '</section>',
          '<section class="tl-panel tl-result-panel">',
            '<div class="tl-pane-title"><strong id="tl-result-title">▤ Tabulas ieraksti</strong><span id="tl-result-count"></span></div>',
            '<div class="tl-result-scroll" id="tl-result"><div class="tl-empty">Izvēlies tabulu kreisajā joslā, lai apskatītu ierakstus.</div></div>',
          '</section>',
        '</main>',
        '<aside class="tl-preview">',
          '<div class="tl-pane-title"><strong>▤ Available Tables</strong><span>Priekšskatījums</span></div>',
          '<div class="tl-preview-cards" id="tl-preview-cards"><div class="tl-empty">Ielādē...</div></div>',
        '</aside>',
      '</div>',
    '</div>'
  ].join('');
  document.body.append(teacherViewer);
  teacherViewer.addEventListener('click',event=>{
    if(event.target.id === 'tl-close') { closeTeacherViewer(); return; }
    if(event.target.id === 'tl-refresh') { if(teacherViewerUid) openTeacherViewer(teacherViewerUid); return; }
    const button = event.target.closest('[data-tl-table]');
    if(button) selectTeacherTable(button.dataset.tlTable);
  });
  document.addEventListener('keydown',event=>{
    if(teacherViewer?.classList.contains('hidden')) return;
    if(event.key === 'Escape'){ event.preventDefault(); closeTeacherViewer(); }
    if(event.key === 'Tab'){
      const elements = [...teacherViewer.querySelectorAll('button:not([disabled]), [tabindex="0"]')].filter(el=>el.getClientRects().length);
      if(!elements.length) return;
      const first=elements[0],last=elements.at(-1);
      if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
    }
  });
}

function teacherViewerError(message){
  teacherEl('tl-schema-list').innerHTML = '<div class="tl-empty tl-error">' + teacherEscape(message) + '</div>';
  teacherEl('tl-preview-cards').innerHTML = '<div class="tl-empty">Datus nevar ielādēt.</div>';
  teacherEl('tl-result').innerHTML = '<div class="tl-empty">Nav pieejamu datu priekšskatījumam.</div>';
}

function teacherRowsMarkup(result,limit){
  const columns = (result.columns || []).slice(0,30);
  const rows = (result.rows || []).slice(0,limit);
  if(!columns.length) return '<div class="tl-empty">Tabulai nav parādāmu kolonnu.</div>';
  const header = columns.map(c=>'<th>' + teacherEscape(c) + '</th>').join('');
  const body = rows.map(row=>'<tr>' + columns.map(c=>{
    const value = teacherCell(row[c]).slice(0,600);
    return '<td title="' + teacherEscape(value) + '">' + teacherEscape(value) + '</td>';
  }).join('') + '</tr>').join('');
  return '<div class="tl-table-scroll"><table><thead><tr>' + header +
    '</tr></thead><tbody>' + body + '</tbody></table></div>' +
    (rows.length ? '' : '<div class="tl-empty">Tabulā vēl nav ierakstu.</div>') +
    (result.rows?.length > limit ? '<div class="tl-table-note">Priekšskatījums: pirmās ' + limit + ' rindas</div>' : '');
}

async function teacherTableData(uid,table){
  const key = uid + ':' + table;
  if(!teacherViewerCache.has(key)){
    const request = teacherRuntime.api('teacher-inspect',{query:{uid,table}});
    teacherViewerCache.set(key,request);
    request.catch(()=>teacherViewerCache.delete(key));
  }
  return teacherViewerCache.get(key);
}

async function selectTeacherTable(table){
  if(!teacherViewerUid || !table) return;
  teacherViewerSelected = table;
  const uid=teacherViewerUid, turn=teacherViewerGeneration;
  teacherViewer.querySelectorAll('[data-tl-table]').forEach(button=>{
    button.classList.toggle('tl-selected',button.dataset.tlTable===table);
    button.setAttribute('aria-pressed',String(button.dataset.tlTable===table));
  });
  teacherEl('tl-result-title').textContent = '▤ ' + table + ' — tabulas dati';
  teacherEl('tl-result-count').textContent = 'Pirmie 50 ieraksti';
  teacherEl('tl-result').innerHTML = '<div class="tl-empty">Ielādē tabulas datus...</div>';
  try{
    const data=await teacherTableData(uid,table);
    if(turn!==teacherViewerGeneration || uid!==teacherViewerUid || table!==teacherViewerSelected)return;
    teacherEl('tl-result').innerHTML=teacherRowsMarkup(data,50);
    teacherEl('tl-result-count').textContent = String(data.rows?.length || 0) + ' ieraksti (maks. 50)';
    const target=[...teacherViewer.querySelectorAll('[data-tl-preview]')].find(el=>el.dataset.tlPreview===table);
    if(target) target.innerHTML=teacherRowsMarkup(data,6);
  }catch(error){
    if(turn===teacherViewerGeneration && table===teacherViewerSelected)
      teacherEl('tl-result').innerHTML='<div class="tl-empty tl-error">'+teacherEscape(error.message)+'</div>';
  }
}

async function previewTeacherTable(uid,table,turn){
  const target=[...teacherViewer.querySelectorAll('[data-tl-preview]')].find(el=>el.dataset.tlPreview===table);
  if(!target)return;
  try{
    const data=await teacherTableData(uid,table);
    if(turn!==teacherViewerGeneration || uid!==teacherViewerUid)return;
    target.innerHTML=teacherRowsMarkup(data,6);
  }catch(error){
    if(turn===teacherViewerGeneration && uid===teacherViewerUid)
      target.innerHTML='<div class="tl-empty tl-error">'+teacherEscape(error.message)+'</div>';
  }
}

async function openTeacherViewer(uid){
  if(!teacherRuntime || teacherRuntime.state.role!=='teacher')return;
  setupTeacherViewer();
  if(teacherViewer.classList.contains('hidden')) teacherViewerOpener=document.activeElement;
  teacherViewer.classList.remove('hidden');
  document.body.classList.add('tl-viewer-open');
  teacherEl('tl-close').focus();
  teacherViewerUid=uid;
  teacherViewerSelected='';
  teacherViewerCache.clear();
  const turn=++teacherViewerGeneration;
  teacherEl('tl-student-name').textContent='Ielādē skolēnu...';
  teacherEl('tl-student-subtitle').textContent='PostgreSQL · tikai lasīšanas režīms';
  teacherEl('tl-count').textContent='0';
  teacherEl('tl-sql-draft').textContent='Ielādē...';
  teacherEl('tl-updated').textContent='Saglabātais SQL kods';
  teacherEl('tl-schema-list').innerHTML='<div class="tl-empty">Ielādē shēmu...</div>';
  teacherEl('tl-preview-cards').innerHTML='<div class="tl-empty">Ielādē tabulas...</div>';
  teacherEl('tl-result-title').textContent='▤ Tabulas ieraksti';
  teacherEl('tl-result-count').textContent='';
  teacherEl('tl-result').innerHTML='<div class="tl-empty">Ielādē...</div>';
  try{
    const [detail,inspected] = await Promise.all([
      teacherRuntime.api('teacher-student',{query:{uid}}),
      teacherRuntime.api('teacher-inspect',{query:{uid}})
    ]);
    if(turn!==teacherViewerGeneration || uid!==teacherViewerUid)return;
    const user=detail.student;
    const workspace=(detail.workspaces||[]).find(w=>w.engine==='postgres');
    teacherEl('tl-student-name').textContent=user.display_name + ' · @' + user.username;
    teacherEl('tl-student-subtitle').textContent=(user.class_group||'Bez grupas') + ' · PostgreSQL · tikai lasīšanai';
    teacherEl('tl-sql-draft').textContent=workspace?.draft_sql || '-- Skolēnam vēl nav saglabāta SQL koda.';
    teacherEl('tl-updated').textContent=workspace?.updated_at ? 'Saglabāts: ' + new Date(workspace.updated_at).toLocaleString('lv-LV') : 'Saglabātais SQL kods';
    const group=new Map();
    for(const column of inspected.schema||[]){
      if(!group.has(column.table_name))group.set(column.table_name,[]);
      group.get(column.table_name).push(column);
    }
    const tables=[...group.keys()];
    teacherEl('tl-count').textContent=String(tables.length);
    teacherEl('tl-schema-list').innerHTML=tables.length ? tables.map(table=>{
      const columns=group.get(table);
      return '<div class="tl-schema-table"><button type="button" data-tl-table="'+teacherEscape(table)+'" aria-pressed="false">▦ <span>'+teacherEscape(table)+'</span></button>'+
        '<ul>'+columns.map(c=>'<li><span class="tl-pk">'+(c.is_primary?'◆':'└')+'</span><span class="tl-col-name" title="'+teacherEscape(c.name)+'">'+teacherEscape(c.name)+'</span><small>'+teacherEscape(c.type)+
        (c.is_nullable==='NO'?' · NN':'')+'</small></li>').join('')+'</ul></div>';
    }).join('') : '<div class="tl-empty">Skolēnam vēl nav tabulu.</div>';
    teacherEl('tl-preview-cards').innerHTML=tables.length ? tables.map(table=>
      '<section class="tl-preview-card"><div class="tl-card-top"><strong>▦ '+teacherEscape(table)+'</strong><button type="button" data-tl-table="'+teacherEscape(table)+'">Apskatīt</button></div>'+
      '<div class="tl-card-body" data-tl-preview="'+teacherEscape(table)+'"><div class="tl-empty">Nospied “Apskatīt”, lai skatītu datus.</div></div></section>'
    ).join('') : '<div class="tl-empty">Šeit parādīsies tabulu dati.</div>';
    teacherEl('tl-result').innerHTML='<div class="tl-empty">Izvēlies tabulu, lai apskatītu tās datus.</div>';
    if(tables.length){
      await Promise.all(tables.slice(0,2).map(table=>previewTeacherTable(uid,table,turn)));
      if(turn===teacherViewerGeneration && uid===teacherViewerUid)await selectTeacherTable(tables[0]);
    }
  }catch(error){
    if(turn===teacherViewerGeneration && uid===teacherViewerUid)teacherViewerError(error.message);
  }
}

function closeTeacherViewer(){
  if(!teacherViewer)return;
  ++teacherViewerGeneration;
  teacherViewerUid='';
  teacherViewer.classList.add('hidden');
  document.body.classList.remove('tl-viewer-open');
  teacherViewerOpener?.focus();
}

window.SQLLabTeacherViewer={open:openTeacherViewer,close:closeTeacherViewer};
