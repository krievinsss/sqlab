/* SQL Lab Workbench: non-destructive light UI over existing SQL Lab state. */
const runtime=window.SQLLabRuntime;
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const ident=(name,engine)=>engine==='mysql'?'\`'+String(name).replaceAll('\`','\`\`')+'\`':'"'+String(name).replaceAll('"','""')+'"';
const clampCell=value=>value===null?'NULL':typeof value==='object'?JSON.stringify(value):String(value??'');
const schemaCache=new Map();
let currentSignature='',generation=0,selectedTable='',syncScheduled=false,layoutDone=false;
function applyLayout(){
  if(layoutDone)return true;
  const grid=document.querySelector('#student-view .ide-grid');
  const editor=grid?.querySelector('.ide-main');
  const side=grid?.querySelector('.ide-side');
  const explorer=side?.querySelector('.explorer-panel');
  const history=side?.querySelector('.history-panel');
  if(!grid||!editor||!side||!explorer||!history)return false;
  const schema=document.createElement('aside');
  schema.className='wb-schema';
  schema.innerHTML='<div class="wb-pane-title"><span class="wb-heading-group">▦ &nbsp;Schema Explorer</span><span id="wb-table-count" class="wb-count">0</span></div>';
  schema.append(explorer);
  const preview=document.createElement('aside');
  preview.className='wb-preview';
  preview.innerHTML='<div class="wb-pane-title"><span class="wb-heading-group">▤ &nbsp;Available Tables</span><button type="button" id="wb-reload" class="icon-button" title="Atjaunot priekšskatījumu">↻</button></div><div class="wb-preview-content" id="wb-preview-content"><div class="wb-preview-status">Izveido pirmo tabulu, lai redzētu datus.</div></div><div class="wb-help">Klikšķini uz tabulas, lai apskatītu ierakstus. Dubultklikšķis ieliek SELECT redaktorā. Tabulas un dati netiek mainīti.</div>';
  preview.append(history);
  grid.insertBefore(schema,editor);
  grid.append(preview);
  side.classList.add('wb-hidden-ide-side');
  grid.classList.add('wb-enabled');
  layoutDone=true;
  $('wb-reload').addEventListener('click',()=>scheduleSync(true));
  $('tables-list')?.addEventListener('click',event=>{
    const btn=event.target.closest('[data-table]');
    if(!btn)return;
    selectedTable=btn.dataset.table;
    highlightSelected();
    loadPreview(selectedTable,true).catch(()=>{});
  });
  $('tables-list')?.addEventListener('dblclick',event=>{
    const btn=event.target.closest('[data-table]');
    if(!btn)return;
    const name=ident(btn.dataset.table,runtime.state.engine);
    $('sql-editor').value='SELECT * FROM '+name+' LIMIT 50;';
    runtime.editChanged();
    $('sql-editor').focus();
  });
  $('wb-preview-content')?.addEventListener('click',event=>{
    const btn=event.target.closest('[data-preview-table]');
    if(!btn)return;
    selectedTable=btn.dataset.previewTable;
    highlightSelected();
    loadPreview(selectedTable,true).catch(()=>{});
  });
  const el=$('tables-list');
  const observer=new MutationObserver(()=>scheduleSync(false));
  observer.observe(el,{childList:true,subtree:false});
  document.querySelector('#engine-nav')?.addEventListener('click',()=>{currentSignature='';selectedTable='';schemaCache.clear();scheduleSync(false);});
  document.querySelector('#run-sql')?.addEventListener('click',()=>{setTimeout(()=>scheduleSync(true),600);});
  return true;
}
function highlightSelected(){
  document.querySelectorAll('#tables-list [data-table]').forEach(b=>b.classList.toggle('wb-active',b.dataset.table===selectedTable));
}
function scheduleSync(force=false){
  if(!applyLayout())return;
  if(syncScheduled&&!force)return;
  syncScheduled=true;
  setTimeout(()=>{syncScheduled=false;syncTables(force).catch(console.warn);},force?120:280);
}
function sqliteSchema(name){
  const db=runtime.state.sqliteDb;
  if(!db)return [];
  // SQL.js API supports prepared statements for PRAGMA table_info.
  const cmd=db.prepare('PRAGMA table_info('+ident(name,'sqlite')+')');
  const out=[];
  try{while(cmd.step()){const row=cmd.getAsObject();out.push({name:row.name,type:row.type||'TEXT',pk:Boolean(row.pk),notnull:Boolean(row.notnull)});}}
  finally{cmd.free();}
  return out;
}
async function serverSchema(tables,engine){
  if(!tables.length)return new Map();
  // Read-only introspection through the preexisting student SQL endpoint.
  // The query runs as the pupil's restricted database user, never as admin.
  const query=engine==='postgres'
  ? "SELECT table_name,column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema=current_schema() ORDER BY table_name,ordinal_position"
  : "SELECT table_name,column_name,column_type AS data_type,is_nullable,column_key FROM information_schema.columns WHERE table_schema=DATABASE() ORDER BY table_name,ordinal_position";
  const result=await runtime.api('run',{method:'POST',data:{engine,sql:query}});
  const map=new Map(tables.map(t=>[t,[]]));
  for(const row of result.rows||[]){
    if(map.has(row.table_name))map.get(row.table_name).push({name:row.column_name,type:row.data_type,pk:row.column_key==='PRI',notnull:row.is_nullable==='NO'});
  }
  return map;
}
function columnsMarkup(cols){
  return cols.map(c=>'<li class="wb-column"><span class="wb-key">'+(c.pk?'◆':'└')+'</span><span class="wb-col-name" title="'+esc(c.name)+'">'+esc(c.name)+'</span><span class="wb-type">'+esc(c.type||'')+'</span></li>').join('');
}
async function syncTables(force=false){
  if(!layoutDone||runtime.state.role!=='student')return;
  const engine=runtime.state.engine;
  const nodes=[...document.querySelectorAll('#tables-list [data-table]')];
  const tables=nodes.map(n=>n.dataset.table);
  const signature=engine+'|'+tables.join('|');
  if(!force&&signature===currentSignature)return;
  currentSignature=signature;const turn=++generation;
  $('wb-table-count').textContent=String(tables.length);
  schemaCache.clear();
  try{
    let meta;
    if(engine==='sqlite')meta=new Map(tables.map(t=>[t,sqliteSchema(t)]));
    else meta=await serverSchema(tables,engine);
    if(turn!==generation||engine!==runtime.state.engine)return;
    for(const btn of nodes){
      const name=btn.dataset.table;
      const cols=meta.get(name)||[];
      schemaCache.set(name,cols);
      btn.querySelector('.wb-column-list')?.remove();
      const existing=btn.querySelector('span');
      if(existing)existing.innerHTML='<span class="wb-table-name">▦ <span>'+esc(name)+'</span></span>';
      btn.dataset.title='SELECT * FROM '+name;
      btn.title='Atvērt '+name;
      const parent=btn.parentElement;
      const list=document.createElement('ul');
      list.className='wb-column-list';list.innerHTML=columnsMarkup(cols);
      parent.insertBefore(list,btn.nextSibling);
    }
  }catch(error){
    console.warn('SQL Lab schema metadata:',error.message);
  }
  if(turn!==generation)return;
  const previews=$('wb-preview-content');
  previews.innerHTML=tables.length?tables.map(t=>previewSkeleton(t)).join(''):'<div class="wb-preview-status">Pagaidām nav tabulu. Sāc ar CREATE TABLE, lai šeit redzētu struktūru un datus.</div>';
  if(!selectedTable||!tables.includes(selectedTable))selectedTable=tables[0]||'';
  highlightSelected();
  // Default previews are limited to two to keep server queries and student logs reasonable.
  for(const table of tables.slice(0,2)){
    if(turn!==generation)return;
    await loadPreview(table,false,turn);
  }
}
function previewSkeleton(table){
  const safe=esc(table);
  return '<section class="wb-table-preview" data-preview-card="'+safe+'"><div class="wb-table-preview-head"><strong>▦ '+safe+'</strong><button type="button" data-preview-table="'+safe+'">Apskatīt</button></div><div class="wb-table-preview-scroll"><div class="wb-preview-card-note">Nospied “Apskatīt”, lai ielādētu datus.</div></div></section>';
}
function sqlitePreview(table){
  const db=runtime.state.sqliteDb;
  if(!db)return {columns:[],rows:[]};
  const result=db.exec('SELECT * FROM '+ident(table,'sqlite')+' LIMIT 8');
  const last=result.at(-1);
  return {columns:last?.columns||schemaCache.get(table)?.map(x=>x.name)||[],rows:last?.values?.map(values=>Object.fromEntries(last.columns.map((key,i)=>[key,values[i]])))||[]};
}
async function loadPreview(table,scroll=false,turn=generation){
  const engine=runtime.state.engine;
  const exists=[...document.querySelectorAll('#tables-list [data-table]')].some(b=>b.dataset.table===table);
  if(!exists)return;
  const card=[...document.querySelectorAll('[data-preview-card]')].find(el=>el.dataset.previewCard===table);
  if(!card)return;
  const content=card.querySelector('.wb-table-preview-scroll');
  content.innerHTML='<div class="wb-preview-card-note">Ielādē…</div>';
  try{
    const r=engine==='sqlite'?sqlitePreview(table):await runtime.api('run',{method:'POST',data:{engine,sql:'SELECT * FROM '+ident(table,engine)+' LIMIT 8'}});
    if(turn!==generation||engine!==runtime.state.engine)return;
    const cols=(r.columns||[]).slice(0,20);
    const rows=(r.rows||[]).slice(0,8);
    if(!cols.length){content.innerHTML='<div class="wb-preview-card-note">Tabula ir tukša vai bez kolonnām.</div>';return;}
    content.innerHTML='<table><thead><tr>'+cols.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+cols.map(c=>'<td title="'+esc(clampCell(row[c]))+'">'+esc(clampCell(row[c]))+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(rows.length?'':'<div class="wb-preview-card-note">Tabulā vēl nav ierakstu.</div>');
    if(scroll)card.scrollIntoView({behavior:'smooth',block:'nearest'});
  }catch(error){
    if(turn===generation)content.innerHTML='<div class="wb-preview-card-note">Neizdevās ielādēt: '+esc(error.message)+'</div>';
  }
}
function init(){
  if(!runtime)return;
  if(!applyLayout()){setTimeout(init,150);return;}
  scheduleSync(true);
  document.querySelector('#refresh-tables')?.addEventListener('click',()=>setTimeout(()=>scheduleSync(true),250));
  // refreshTables() updates the schema tree after every successful SQL execution.
  document.querySelector('#sql-editor')?.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&(event.ctrlKey||event.metaKey))setTimeout(()=>scheduleSync(true),550);
  });
}
init();
