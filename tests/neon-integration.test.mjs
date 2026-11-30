import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const api=readFileSync(new URL('../api/index.js',import.meta.url),'utf8');
const start=api.indexOf('function pgLabAdminUrl(){');
const end=api.indexOf('function configured(engine)',start);
assert.ok(start>=0 && end>start,'PG lab URL selector is present');

const pick=(env)=>{
  const ctx={process:{env}};
  vm.runInNewContext(api.slice(start,end)+'; globalThis.pick=pgLabAdminUrl;',ctx);
  return ctx.pick();
};
test('uses non-pooled Neon Vercel integration URL automatically',()=>{
  assert.equal(pick({PG_LAB_ADMIN_DATABASE_URL_UNPOOLED:'postgresql://direct.test/db'}),'postgresql://direct.test/db');
});
test('uses alternate integration non-pooling URL when primary alias is absent',()=>{
  assert.equal(pick({PG_LAB_ADMIN_POSTGRES_URL_NON_POOLING:'postgresql://alternate.test/db'}),'postgresql://alternate.test/db');
});
test('prefers explicitly configured PG_LAB_ADMIN_URL',()=>{
  assert.equal(pick({PG_LAB_ADMIN_URL:'postgresql://preferred.test/db',PG_LAB_ADMIN_DATABASE_URL_UNPOOLED:'postgresql://direct.test/db'}),'postgresql://preferred.test/db');
});
test('never silently falls back to the potentially pooled DATABASE_URL',()=>{
  assert.equal(pick({DATABASE_URL:'postgresql://meta.test/db',PG_LAB_ADMIN_DATABASE_URL:'postgresql://pooler.test/db'}),'');
});
