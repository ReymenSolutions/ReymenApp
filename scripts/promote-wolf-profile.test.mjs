import { afterEach, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ snapshot: null, org: null, user: null, emailUser: null, orgUpsert:vi.fn(),userUpsert:vi.fn(), moduleUpsert:vi.fn(),audit:vi.fn() }));
vi.mock('node:fs', () => ({readFileSync:()=>JSON.stringify(mock.snapshot)}));
vi.mock('@prisma/client', () => ({PrismaClient: class {
  organization={findUnique:async()=>mock.org,upsert:mock.orgUpsert};
  user={findUnique:async({where})=>where.id?mock.user:mock.emailUser,upsert:mock.userUpsert};
  organizationModule={upsert:mock.moduleUpsert}; auditLog={create:mock.audit};
  async $transaction(fn){return fn(this)} async $disconnect(){}
}}));
const argv=process.argv.slice(); const env=process.env.REYMEN_ENV;
afterEach(()=>{process.argv=argv.slice();process.env.REYMEN_ENV=env;process.exitCode=0;vi.restoreAllMocks();vi.clearAllMocks();vi.resetModules()});
async function run(mode){
  process.env.REYMEN_ENV='production'; process.argv=['node','script',mode];
  vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});
  await import('./promote-wolf-profile.mjs');
}
function setup(){
  mock.snapshot={version:1,org:{id:'wolf',slug:'taller-wolf',name:'Wolf',timezone:'America/Mexico_City'},users:[{id:'u',email:'owner@example.invalid',name:'Actualizado',role:'OWNER',passwordHash:'test-hash'}],modules:[{module:'WORKSHOP'}]};
  mock.org={id:'wolf'};mock.user={id:'u',email:'owner@example.invalid',organizationId:'wolf'};mock.emailUser=mock.user;
}
it('preview never changes accounts or organizations',async()=>{setup();await run('preview');expect(mock.orgUpsert).not.toHaveBeenCalled();expect(mock.userUpsert).not.toHaveBeenCalled()});
it('apply preserves existing password/MFA/session fields and billing',async()=>{setup();await run('apply');const account=mock.userUpsert.mock.calls[0][0];expect(account.update).not.toHaveProperty('passwordHash');expect(account.update).not.toHaveProperty('totpSecret');expect(account.update).not.toHaveProperty('sessionVersion');expect(account.update.name).toBe('Actualizado');expect(mock.orgUpsert.mock.calls[0][0].update).not.toHaveProperty('stripeCustomerId');expect(mock.audit).toHaveBeenCalledOnce()});
it('identity mismatch stops before writing anything',async()=>{setup();mock.org={id:'different'};await run('apply');expect(process.exitCode).toBe(1);expect(mock.orgUpsert).not.toHaveBeenCalled()});

it('renames the same user by stable ID without trying to create a duplicate or replacing credentials',async()=>{
  setup();mock.user={id:'u',email:'old@example.invalid',organizationId:'wolf'};mock.emailUser=null;
  await run('apply');
  expect(process.exitCode).toBe(0);
  const account=mock.userUpsert.mock.calls[0][0];
  expect(account.where).toEqual({id:'u'});
  expect(account.update.email).toBe('owner@example.invalid');
  expect(account.update).not.toHaveProperty('passwordHash');
});
it('refuses a new email already owned by a different account before any writes',async()=>{
  setup();mock.emailUser={id:'other',organizationId:'wolf'};
  await run('apply');expect(process.exitCode).toBe(1);expect(mock.orgUpsert).not.toHaveBeenCalled();
});
it('refuses an ID attached to another organization before any writes',async()=>{
  setup();mock.user={id:'u',organizationId:'other'};
  await run('apply');expect(process.exitCode).toBe(1);expect(mock.orgUpsert).not.toHaveBeenCalled();
});
