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
});
