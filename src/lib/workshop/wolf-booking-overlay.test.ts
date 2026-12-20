// @vitest-environment node
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe,it,expect} from 'vitest';
const renderer=join(process.cwd(),'deploy/render-wolf-production.py');
describe('production booking configuration survives future site updates',()=>{
 it('preserves only validated booking fields, with the same production organization',()=>{
  const root=mkdtempSync(join(tmpdir(),'wolf-booking-overlay-'));try{
   mkdirSync(join(root,'docker'));writeFileSync(join(root,'docker/docker-compose.wolf-production.yml'),JSON.stringify({services:{app:{environment:{WORKSHOP_WOLF_ORG_ID:'cmwolfproduction123',WORKSHOP_WOLF_BOOKING_ENABLED:'true',WORKSHOP_WOLF_ARRIVAL_SERVICE_ID:'cmarrivalservice123',UNRELATED_SECRET:'never-copy'}}}}));
   const output=join(root,'output.json');execFileSync('python3',[renderer,root,'cmwolfproduction123','tallerwolf.com','127.0.0.1',output]);const config=JSON.parse(readFileSync(output,'utf8'));expect(config.services.app.environment.WORKSHOP_WOLF_ARRIVAL_SERVICE_ID).toBe('cmarrivalservice123');expect(config.services.app.environment.WORKSHOP_WOLF_BOOKING_ENABLED).toBe('true');expect(config.services.app.environment.UNRELATED_SECRET).toBeUndefined();
   expect(()=>execFileSync('python3',[renderer,root,'cmotherproduction12','tallerwolf.com','127.0.0.1',output],{stdio:'pipe'})).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
 });
 const render=(environment:Record<string,unknown>)=>{
  const root=mkdtempSync(join(tmpdir(),'wolf-overlay-'));try{
   mkdirSync(join(root,'docker'));writeFileSync(join(root,'docker/docker-compose.wolf-production.yml'),JSON.stringify({services:{app:{environment:{WORKSHOP_WOLF_ORG_ID:'cmwolfproduction123',...environment}}}}));
   const output=join(root,'output.json');execFileSync('python3',[renderer,root,'cmwolfproduction123','tallerwolf.com','127.0.0.1',output],{stdio:'pipe'});
   return JSON.parse(readFileSync(output,'utf8')).services.app.environment as Record<string,string>;
  }finally{rmSync(root,{recursive:true,force:true});}
 };
 const chat={WORKSHOP_WOLF_CHAT_BOOKING_ENABLED:'true',WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS:'2',WORKSHOP_WOLF_WHATSAPP_OWNER_ENABLED:'true',WORKSHOP_WOLF_WHATSAPP_DECISIONS_ENABLED:'false',WORKSHOP_WOLF_WHATSAPP_CUSTOMER_ENABLED:'true',WORKSHOP_WOLF_OWNER_WHATSAPP:'+528110000001',WORKSHOP_WOLF_OWNER_USER_ID:'cmwolfowner123456'};
 it('conserva las citas del chat y los avisos de WhatsApp, y nada más',()=>{
  expect(render({...chat,N8N_WEBHOOK_SECRET:'never-copy',WORKSHOP_WOLF_OTHER:'x'})).toEqual({WORKSHOP_WOLF_LANDING_ENABLED:'true',WORKSHOP_WOLF_ORG_ID:'cmwolfproduction123',WORKSHOP_WOLF_SITE_ORIGIN:'https://tallerwolf.com',...chat});
  expect(Object.keys(render({WORKSHOP_WOLF_OWNER_WHATSAPP:''}))).toHaveLength(3);
 });
 it('un valor inválido o de otra organización lo detiene en vez de perderlo en silencio',()=>{
  for(const bad of [{WORKSHOP_WOLF_WHATSAPP_OWNER_ENABLED:'si'},{WORKSHOP_WOLF_OWNER_WHATSAPP:'$(id)'},{WORKSHOP_WOLF_APPOINTMENT_REVIEW_HOURS:'2\nX'},{WORKSHOP_WOLF_CHAT_BOOKING_ENABLED:true},{...chat,WORKSHOP_WOLF_ORG_ID:'cmotherproduction12'}])expect(()=>render(bad)).toThrow();
 });
});
