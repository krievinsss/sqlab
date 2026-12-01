import { Pool, Client } from 'pg';
import { randomUUID, randomBytes, scryptSync, createHmac, timingSafeEqual } from 'node:crypto';

const metaPool = process.env.DATABASE_URL ? new Pool({connectionString: process.env.DATABASE_URL, max: 2, idleTimeoutMillis: 7000, connectionTimeoutMillis: 6000}) : null;
const MAX_SQL = 18000;
const ENGINE_SET = new Set(['postgres']);

function json(res,status,body) { res.status(status).setHeader('Content-Type','application/json; charset=utf-8').end(JSON.stringify(body)); }
function ensure(value,message,status=400) {if(!value){const e=new Error(message);e.httpStatus=status;throw e;}}
function secret() {ensure((process.env.SESSION_SECRET||'').length >= 32,'SESSION_SECRET nav konfigurēts.',503);return process.env.SESSION_SECRET;}
function sign(payload) {const value=Buffer.from(JSON.stringify(payload)).toString('base64url');return value+'.'+createHmac('sha256',secret()).update(value).digest('base64url');}
function verify(value) {
  if(!value || typeof value!=='string') return null;
  const [payload,signature]=value.split('.'); if(!payload||!signature) return null;
  const correct=createHmac('sha256',secret()).update(payload).digest('base64url');
  if(!secureEquals(signature,correct)) return null;
  try {const obj=JSON.parse(Buffer.from(payload,'base64url').toString());return obj.exp>Date.now()?obj:null;} catch {return null;}
}
function secureEquals(a,b) {const aa=Buffer.from(String(a));const bb=Buffer.from(String(b));return aa.length===bb.length&&timingSafeEqual(aa,bb);}
function passwordHash(password,salt=randomBytes(16).toString('hex')) {return salt+':'+scryptSync(password,salt,64).toString('hex');}
function checkPassword(password,hash) {const [salt,expected]=String(hash||'').split(':');if(!salt||!expected||!(/^[a-f0-9]{128}$/.test(expected)))return false;return secureEquals(scryptSync(password,salt,64).toString('hex'),expected);}
function cookie(req) {const raw=req.headers.cookie||''; const m=raw.match(/(?:^|;\s*)sql_lab_session=([^;]+)/);return verify(m?.[1]);}
function setCookie(req,res,value,maxAge=86400*7) {
  const secure = req.headers['x-forwarded-proto']==='https' || (req.headers.host||'').includes('vercel.app');
  res.setHeader('Set-Cookie',`sql_lab_session=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure?'; Secure':''}`);
}
function clearCookie(req,res){setCookie(req,res,'',0);}
function fail(message,status=400){const e=new Error(message);e.httpStatus=status;throw e;}
const db = async (query,args=[])=> {ensure(metaPool,'DATABASE_URL nav konfigurēts.',503);return metaPool.query(query,args);};
function bodyOf(req){const b=req.body;if(typeof b==='object'&&b!==null)return b; if(typeof b==='string'){ensure(b.length<1800000,'Pārāk liels pieprasījums.',413);try{return JSON.parse(b);}catch{return {};}}return {};}
function clientIp(req){return String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0].trim();}
async function checkThrottle(req) {
  const hash=createHmac('sha256',secret()).update('ip:'+clientIp(req)).digest('hex');
  const {rows}=await db("SELECT count(*)::int AS n FROM lab_login_attempts WHERE ip_hash=$1 AND created_at > NOW()-INTERVAL '15 minutes' AND NOT success",[hash]);
  ensure(rows[0].n < 12,'Pārāk daudz mēģinājumu. Pamēģini vēlāk.',429);
  return hash;
}
async function logLogin(hash,success){await db('INSERT INTO lab_login_attempts(ip_hash,success) VALUES ($1,$2)',[hash,success]);}
async function auth(req,teacher=false){
  const session=cookie(req); ensure(session, 'Lūdzu, pieslēdzies.',401);
  if(teacher) {ensure(session.role==='teacher','Nepietiek tiesību.',403);return session;}
  ensure(session.role==='student' && /^[0-9a-f-]{36}$/.test(session.uid||''),'Nepietiek tiesību.',403);
  const {rows}=await db('SELECT id,username,display_name,class_group FROM lab_users WHERE id=$1',[session.uid]);
  ensure(rows.length===1,'Konts nav atrasts.',401);return rows[0];
}
function verifyEngine(engine){ensure(ENGINE_SET.has(engine),'Nepareiza DBVS izvēle.');}
// Neon/Vercel integration names are prefixed automatically. Prefer the explicitly
// configured variable, otherwise use the integration's non-pooled (direct) URL.
function pgLabAdminUrl(){
  return process.env.PG_LAB_ADMIN_URL
    || process.env.PG_LAB_ADMIN_DATABASE_URL_UNPOOLED
    || process.env.PG_LAB_ADMIN_POSTGRES_URL_NON_POOLING
    || '';
}
function configured(engine){return engine==='postgres' && Boolean(pgLabAdminUrl());}
function roleName(uid){return 'lab_'+String(uid).replace(/-/g,'').slice(0,22);}
function personalPwd(uid,engine){return createHmac('sha256',secret()).update(`workspace:${engine}:${uid}`).digest('hex');}
function pgPersonalUrl(uid) {const u=new URL(pgLabAdminUrl());u.username=roleName(uid);u.password=personalPwd(uid,'postgres');return u.toString();}
async function provisionPg(uid) {
  ensure(configured('postgres'),'PostgreSQL laboratorija nav pieslēgta.',503);
  const role=roleName(uid),pwd=personalPwd(uid,'postgres');
  let phase='savienojums';
  const client=new Client({connectionString:pgLabAdminUrl(),connectionTimeoutMillis:6500});
  try {
    await client.connect();
    phase='lomas izveide';
    const found=await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role]);
    if(!found.rowCount) {
      // Created via SQL so it does NOT inherit Neon's neon_superuser privileges.
      await client.query(`CREATE ROLE "${role}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '${pwd}'`);
    }
    // An admin might not be permitted to CREATE SCHEMA AUTHORIZATION another
    // role. Keep the schema admin-owned and grant the student only USAGE/CREATE.
    phase='shēmas izveide';
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${role}"`);
    phase='shēmas tiesības';
    await client.query(`REVOKE ALL ON SCHEMA "${role}" FROM PUBLIC`);
    await client.query(`GRANT USAGE, CREATE ON SCHEMA "${role}" TO "${role}"`);
    phase='lomas iestatījumi';
    await client.query(`ALTER ROLE "${role}" SET search_path TO "${role}"`);
    await client.query(`ALTER ROLE "${role}" SET statement_timeout TO '5000ms'`);
    await client.query(`ALTER ROLE "${role}" SET idle_in_transaction_session_timeout TO '5000ms'`);
  } catch(e) {
    // Never send SQL statements, passwords or connection strings to the browser.
    const code=typeof e.code==='string' && /^[A-Z0-9]{5}$/.test(e.code)?e.code:'';
    console.error('[SQL Lab provisioning]',{phase,code});
    const error=new Error(
      'PostgreSQL darba vides izveide neizdevās ('+phase+(code?', '+code:'')+'). '+
      (code==='42501'?'Neon administratora lomai nepietiek tiesību. Skolotājam jāpārbauda lomu un shēmu izveides tiesības.':'Skolotājam jāpārbauda Neon laboratorijas konfigurācija un Vercel servera žurnāli.')
    );
    error.httpStatus=503;
    throw error;
  } finally {await client.end().catch(()=>{});}
  // Test the same restricted login that will execute the student's SQL queries.
  // Do not mark the workspace provisioned until this succeeds.
  let check;
  try {
    check=new Client({connectionString:pgPersonalUrl(uid),connectionTimeoutMillis:6500,query_timeout:6500});
    await check.connect();
    const ready=await check.query('SELECT current_schema() AS schema_name');
    if(ready.rows[0]?.schema_name!==role)throw new Error('schema_search_path_mismatch');
  } catch(e) {
    const code=typeof e.code==='string' && /^[A-Z0-9]{5}$/.test(e.code)?e.code:'';
    console.error('[SQL Lab provisioning login test]',{code});
    const error=new Error('PostgreSQL skolēna pieslēguma pārbaude neizdevās'+(code?' ('+code+')':'')+'. Skolotājam jāpārbauda Neon lomu un shēmu tiesības.');
    error.httpStatus=503;
    throw error;
  } finally {await check?.end().catch(()=>{});}
}
async function userWorkspace(uid,engine,create=false) {
  verifyEngine(engine);
  if(create) await db('INSERT INTO lab_workspaces(id,user_id,engine) VALUES($1,$2,$3) ON CONFLICT(user_id,engine) DO NOTHING',[randomUUID(),uid,engine]);
  const result=await db('SELECT engine,provisioned,draft_sql,updated_at FROM lab_workspaces WHERE user_id=$1 AND engine=$2',[uid,engine]);
  return result.rows[0]||null;
}
async function runPg(uid,query) {
  const c=new Client({connectionString:pgPersonalUrl(uid),connectionTimeoutMillis:5500,query_timeout:7500,statement_timeout:5000});
  await c.connect();
  try {
    const result=await c.query(query);
    const last=Array.isArray(result)?result.at(-1):result;
    const rows=last?.rows||[];
    return {command:last?.command||'',rowCount:last?.rowCount??rows.length,columns:(last?.fields||[]).map(f=>f.name),rows:rows.slice(0,150),truncated:rows.length>150,statements:Array.isArray(result)?result.length:1};
  } finally {await c.end();}
}
// Inspection always runs inside a read-only transaction as the student's
// restricted PostgreSQL role. Teachers never receive SQL execution privileges.
async function inspectPgQuery(uid,query){
  const c=new Client({connectionString:pgPersonalUrl(uid),connectionTimeoutMillis:5500,query_timeout:7500,statement_timeout:5000});
  await c.connect();
  try{
    await c.query('BEGIN TRANSACTION READ ONLY');
    const result=await c.query(query);
    return {columns:(result.fields||[]).map(f=>f.name),rows:result.rows||[]};
  }finally{
    await c.query('ROLLBACK').catch(()=>{});
    await c.end().catch(()=>{});
  }
}
async function explorePg(uid){
  return (await inspectPgQuery(uid, "SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE' ORDER BY table_name LIMIT 100")).rows.map(row=>row.table_name);
}
// Shared, tightly scoped table introspection for students and teachers.
// No arbitrary SQL is accepted here; table names are checked against the
// student's schema and identifiers are quoted before querying.
async function inspectPg(uid,table='',limit=8){
  if(table){
    ensure(table.length<=128,'Nederīgs tabulas nosaukums.');
    const available=await explorePg(uid);
    ensure(available.includes(table),'Tabula neeksistē šajā darba vidē.',404);
    const safeName='"'+table.replaceAll('"','""')+'"';
    return inspectPgQuery(uid,'SELECT * FROM '+safeName+' LIMIT '+(limit===50?50:8));
  }
  const query=`SELECT c.table_name, c.column_name AS name, c.data_type AS type, c.is_nullable,
        EXISTS (
          SELECT 1 FROM pg_catalog.pg_constraint pk
          JOIN pg_catalog.pg_class tbl ON tbl.oid=pk.conrelid
          JOIN pg_catalog.pg_namespace ns ON ns.oid=tbl.relnamespace
          JOIN pg_catalog.pg_attribute att ON att.attrelid=tbl.oid
          WHERE pk.contype='p'
            AND ns.nspname=c.table_schema
            AND tbl.relname=c.table_name
            AND att.attname=c.column_name
            AND att.attnum=ANY(pk.conkey)
        ) AS is_primary
        FROM information_schema.columns c
        WHERE c.table_schema=current_schema()
        ORDER BY c.table_name,c.ordinal_position LIMIT 150`;
  const result=await inspectPgQuery(uid,query);
  return {schema:result.rows};
}
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store, max-age=0');res.setHeader('X-Content-Type-Options','nosniff');
  try {
    const origin=req.headers.origin;
    if(req.method!=='GET'&&origin) {const url=new URL(origin);const host=String(req.headers['x-forwarded-host']||req.headers.host||'');ensure(url.host===host,'Nederīgs pieprasījuma avots.',403);}
    const action=String(req.query?.action||new URL(req.url,'https://example.test').searchParams.get('action')||'health');
    if(action==='health')return json(res,200,{ok:true,app:'SQL Lab',storage:Boolean(metaPool),postgres:configured('postgres')});
    if(action==='pg-check'&&req.method==='GET'){
      // Tikai skolotājam: īsts tīkla savienojuma tests, nevis tikai env esamības pārbaude.
      await auth(req,true);
      ensure(configured('postgres'),'PostgreSQL laboratorijas tiešais savienojums nav konfigurēts.',503);
      const client=new Client({connectionString:pgLabAdminUrl(),connectionTimeoutMillis:6500,query_timeout:6500});
      try{
        await client.connect();
        const capabilities=await client.query(`SELECT current_user AS role_name,
          (rolcreaterole OR rolsuper) AS can_create_roles,
          has_database_privilege(current_user,current_database(),'CREATE') AS can_create_schemas
          FROM pg_roles WHERE rolname=current_user`);
        const c=capabilities.rows[0];
        return json(res,200,{ok:true,connected:true,roleCanCreateRoles:Boolean(c?.can_create_roles),
          roleCanCreateSchemas:Boolean(c?.can_create_schemas),
          note:'Savienojums darbojas. Lomu tiesības ir pārbaudītas; pēc tam izveido testa skolēna darba vidi.'});
      } finally {await client.end().catch(()=>{});}
    }
    if(action==='signup'&&req.method==='POST') {
      const b=bodyOf(req);const ip=await checkThrottle(req);
      const username=String(b.username||'').trim().toLowerCase();const display=String(b.displayName||'').trim();const group=String(b.classGroup||'').trim();const pass=String(b.password||'');
      ensure(/^[a-z0-9._-]{3,30}$/.test(username),'Lietotājvārds: 3–30 simboli (a-z, 0-9, ., _, -).');
      ensure(username!==String(process.env.ADMIN_USERNAME||'skolotajs').toLowerCase(),'Šis lietotājvārds ir rezervēts.');
      ensure(display.length>=2&&display.length<=90,'Ievadi savu vārdu (2–90 rakstzīmes).');
      ensure(group.length<=40,'Grupas nosaukums pārāk garš.');
      ensure(pass.length>=10&&pass.length<=100,'Parolei jābūt 10–100 simboliem.');
      ensure((process.env.CLASS_CODE||'').length>=6,'CLASS_CODE nav konfigurēts vai ir pārāk īss.',503);
      if(!secureEquals(String(b.classCode||''),process.env.CLASS_CODE)){await logLogin(ip,false);fail('Nepareizs klases kods.',403);}
      const uid=randomUUID();
      try {await db('INSERT INTO lab_users(id,username,display_name,class_group,password_hash) VALUES($1,$2,$3,$4,$5)',[uid,username,display,group,passwordHash(pass)]);}catch(e){if(e.code==='23505')fail('Šis lietotājvārds jau aizņemts.',409);throw e;}
      await logLogin(ip,true);
      setCookie(req,res,sign({role:'student',uid,exp:Date.now()+86400*7*1000}));return json(res,201,{ok:true});
    }
    if(action==='login'&&req.method==='POST') {
      const b=bodyOf(req),ip=await checkThrottle(req);
      const username=String(b.username||'').trim().toLowerCase(),pass=String(b.password||'');
      if(username===String(process.env.ADMIN_USERNAME||'skolotajs').toLowerCase()&&secureEquals(pass,process.env.ADMIN_PASSWORD||'UNCONFIGURED')) {
        ensure((process.env.ADMIN_PASSWORD||'').length>=12,'ADMIN_PASSWORD jābūt vismaz 12 simboliem.',503);
        await logLogin(ip,true);setCookie(req,res,sign({role:'teacher',exp:Date.now()+86400*1000}));return json(res,200,{ok:true,role:'teacher'});
      }
      const {rows}=await db('SELECT id,password_hash FROM lab_users WHERE username=$1',[username]);
      const good=rows.length&&checkPassword(pass,rows[0].password_hash);await logLogin(ip,Boolean(good));
      ensure(good,'Nepareizs lietotājvārds vai parole.',401);
      setCookie(req,res,sign({role:'student',uid:rows[0].id,exp:Date.now()+86400*7*1000}));return json(res,200,{ok:true,role:'student'});
    }
    if(action==='logout'&&req.method==='POST'){clearCookie(req,res);return json(res,200,{ok:true});}
    if(action==='me'&&req.method==='GET'){
      const session=cookie(req);if(!session)return json(res,200,{role:'guest',engines:{postgres:configured('postgres')}});
      if(session.role==='teacher')return json(res,200,{role:'teacher',engines:{postgres:configured('postgres')}});
      const u=await auth(req);await db('UPDATE lab_users SET last_seen_at=NOW() WHERE id=$1',[u.id]);
      const {rows}=await db('SELECT engine,provisioned,updated_at FROM lab_workspaces WHERE user_id=$1',[u.id]);
      return json(res,200,{role:'student',user:u,workspaces:rows,engines:{postgres:configured('postgres')}});
    }
    if(action==='workspace'&&req.method==='GET'){
      const u=await auth(req),engine=String(req.query.engine||'');verifyEngine(engine);
      const workspace=await userWorkspace(u.id,engine,true);
      const {rows:history}=await db('SELECT statement_preview,success,error_summary,created_at FROM lab_queries WHERE user_id=$1 AND engine=$2 ORDER BY created_at DESC LIMIT 12',[u.id,engine]);
      return json(res,200,{workspace,history,configured:configured(engine)});
    }
    if(action==='provision'&&req.method==='POST'){
      const u=await auth(req),engine=String(bodyOf(req).engine||'');verifyEngine(engine);
      ensure(configured(engine),'Šai DBVS vēl nav konfigurēts ārējais serveris.',503);
      const current=await userWorkspace(u.id,engine,true);
      if(!current.provisioned) {
        await provisionPg(u.id);
        await db('UPDATE lab_workspaces SET provisioned=true,updated_at=NOW() WHERE user_id=$1 AND engine=$2',[u.id,engine]);
      }
      return json(res,200,{ok:true,engine});
    }
    if(action==='save'&&req.method==='POST'){
      const u=await auth(req),b=bodyOf(req),engine=String(b.engine||'');verifyEngine(engine);
      ensure(typeof b.draftSql==='string'&&b.draftSql.length<=MAX_SQL,'SQL teksts pārāk garš.');
      await userWorkspace(u.id,engine,true);
      await db('UPDATE lab_workspaces SET draft_sql=$1,updated_at=NOW() WHERE user_id=$2 AND engine=$3',[b.draftSql,u.id,engine]);
      return json(res,200,{ok:true});
    }
    if(action==='run'&&req.method==='POST'){
      const u=await auth(req),b=bodyOf(req),engine=String(b.engine||'');verifyEngine(engine);
      ensure(configured(engine),'Šai DBVS nav norādīts serveris.',503);
      const q=String(b.sql||'');ensure(q.trim().length>0&&q.length<=MAX_SQL,'Ievadi SQL vaicājumu (līdz 18 000 rakstzīmēm).');
      const ws=await userWorkspace(u.id,engine,true);ensure(ws.provisioned,'Vispirms izveido savu personīgo datubāzi.',409);
      const {rows:counts}=await db("SELECT count(*)::int AS n FROM lab_queries WHERE user_id=$1 AND created_at>NOW()-INTERVAL '10 minutes'",[u.id]);
      ensure(counts[0].n<150,'Sasniegts drošības limits (150 vaicājumi / 10 min).',429);
      const start=Date.now();let result=null,err=null;
      try{result=await runPg(u.id,q);}
      catch(e){err=e;}
      await db('INSERT INTO lab_queries(user_id,engine,statement_preview,success,duration_ms,error_summary) VALUES($1,$2,$3,$4,$5,$6)',[u.id,engine,q.slice(0,1200),!err,Date.now()-start,String(err?.message||'').slice(0,320)]);
      if(err)fail(`SQL kļūda: ${String(err.message||'Vaicājums neizdevās.').slice(0,250)}`,422);
      return json(res,200,{ok:true,...result,elapsedMs:Date.now()-start});
    }
    if(action==='inspect'&&req.method==='GET'){
      const u=await auth(req),engine=String(req.query.engine||'');verifyEngine(engine);
      ensure(configured(engine),'Šai DBVS nav pieslēgts serveris.',503);
      const ws=await userWorkspace(u.id,engine);
      ensure(ws?.provisioned,'Vispirms izveido savu personīgo datubāzi.',409);
      const result=await inspectPg(u.id,String(req.query.table||''),8);
      return json(res,200,result);
    }
    if(action==='explore'&&req.method==='GET'){
      const u=await auth(req),engine=String(req.query.engine||'');verifyEngine(engine);
      const ws=await userWorkspace(u.id,engine);ensure(ws?.provisioned,'Vispirms izveido personīgo datubāzi.',409);
      const tables=await explorePg(u.id);
      return json(res,200,{tables});
    }
    if(action==='teacher'&&req.method==='GET'){
      await auth(req,true);
      const {rows}=await db(`SELECT u.id,u.username,u.display_name,u.class_group,u.created_at,u.last_seen_at,
        (SELECT count(*)::int FROM lab_queries q WHERE q.user_id=u.id AND q.engine='postgres') AS query_count,
        (SELECT count(*)::int FROM lab_workspaces w WHERE w.user_id=u.id AND w.engine='postgres') AS workspace_count
        FROM lab_users u ORDER BY u.last_seen_at DESC NULLS LAST, u.created_at DESC LIMIT 250`);
      return json(res,200,{students:rows});
    }
    if(action==='teacher-student'&&req.method==='GET'){
      await auth(req,true);const uid=String(req.query.uid||'');ensure(/^[0-9a-f-]{36}$/.test(uid),'Nederīgs skolēns.');
      const {rows:students}=await db('SELECT id,username,display_name,class_group,created_at FROM lab_users WHERE id=$1',[uid]);ensure(students.length,'Skolēns nav atrasts.',404);
      const {rows:workspaces}=await db('SELECT engine,provisioned,draft_sql,updated_at FROM lab_workspaces WHERE user_id=$1 ORDER BY engine',[uid]);
      const {rows:logs}=await db('SELECT engine,statement_preview,success,duration_ms,error_summary,created_at FROM lab_queries WHERE user_id=$1 ORDER BY created_at DESC LIMIT 80',[uid]);
      return json(res,200,{student:students[0],workspaces,logs});
    }
    if(action==='teacher-inspect'&&req.method==='GET'){
      await auth(req,true);
      const uid=String(req.query.uid||'');
      ensure(/^[0-9a-f-]{36}$/.test(uid),'Nederīgs skolēns.');
      ensure(configured('postgres'),'PostgreSQL laboratorija nav pieslēgta.',503);
      const {rows:students}=await db('SELECT id FROM lab_users WHERE id=$1',[uid]);
      ensure(students.length===1,'Skolēns nav atrasts.',404);
      const ws=await userWorkspace(uid,'postgres');
      ensure(ws?.provisioned,'Skolēna PostgreSQL darba vide vēl nav izveidota.',409);
      const result=await inspectPg(uid,String(req.query.table||''),50);
      return json(res,200,result);
    }
    return json(res,404,{error:'Darbība nav atrasta.'});
  } catch(err){
    if(!err.httpStatus)console.error('[SQLLab API]',err);
    return json(res,err.httpStatus||500,{error:err.httpStatus?err.message:'Servera kļūda. Pārbaudi datubāzes konfigurāciju un servera žurnālus.'});
  }
}
