import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=mkdtempSync(join(tmpdir(),'wolf-booking-shell-'));
try{
 for(const dir of ['deploy','docker','bin'])mkdirSync(join(root,dir));
 copyFileSync(resolve('deploy/activate-wolf-booking-production.sh'),join(root,'deploy/activate.sh'));
 writeFileSync(join(root,'docker/docker-compose.preview.yml'),'services: {}\n');
 writeFileSync(join(root,'docker/docker-compose.wolf-production.yml'),JSON.stringify({services:{app:{environment:{WORKSHOP_WOLF_ORG_ID:'cmwolfproduction123',WORKSHOP_WOLF_SITE_ORIGIN:'https://tallerwolf.com'}}}}));
 writeFileSync(join(root,'bin/id'),'#!/bin/sh\necho 0\n',{mode:0o755});
 writeFileSync(join(root,'bin/git'),'#!/bin/sh\necho main\n',{mode:0o755});
 writeFileSync(join(root,'deploy/configure-wolf-production.sh'),'#!/bin/sh\nprintf "configure\\n" >> "$MOCK_TRACE"\n',{mode:0o755});
 writeFileSync(join(root,'bin/docker'),`#!/usr/bin/env node
const fs=require('node:fs');const a=process.argv.slice(2),root=process.env.MOCK_ROOT;fs.appendFileSync(process.env.MOCK_TRACE,a.join(' ')+'\\n');
if(a[0]==='image')process.exit(0);
if(a[0]==='inspect'){
 if(a.includes('--format'))console.log(a.some(v=>v.includes('ExitCode'))?'0':'prod-net');
 else console.log(JSON.stringify([{Config:{Env:['DATABASE_URL=postgresql://user:dummy@prod-db/prod','SUPABASE_URL=https://example.invalid','SUPABASE_SERVICE_ROLE_KEY=dummy-service-key','STRIPE_SECRET_KEY=never-copy']}}]));
}else if(a[0]==='create'){
 const env=fs.readFileSync(a[a.indexOf('--env-file')+1],'utf8');if(env.includes('STRIPE'))throw Error('Copied unrelated secrets');if(!env.includes('SUPABASE_SERVICE_ROLE_KEY='))throw Error('Missing runtime config');
 fs.writeFileSync(root+'/mode',a.at(-1));console.log('release-fixture');
}else if(a[0]==='start'){
 const mode=fs.readFileSync(root+'/mode','utf8');if(mode==='prepare')console.log(JSON.stringify({organizationId:'cmwolfproduction123',serviceId:'cmarrivalservice123'}));else console.log(JSON.stringify({mode,status:'ok'}));
}else if(a[0]==='exec')console.log('nonempty-database-backup');
`,{mode:0o755});
 const trace=join(root,'trace');
 const output=execFileSync('bash',[join(root,'deploy/activate.sh')],{encoding:'utf8',env:{...process.env,PATH:join(root,'bin')+':'+process.env.PATH,MOCK_ROOT:root,MOCK_TRACE:trace}});
 const config=JSON.parse(readFileSync(join(root,'docker/docker-compose.wolf-production.yml'),'utf8'));assert.equal(config.services.app.environment.WORKSHOP_WOLF_BOOKING_ENABLED,'true');assert.equal(config.services.app.environment.WORKSHOP_WOLF_ARRIVAL_SERVICE_ID,'cmarrivalservice123');
 const calls=readFileSync(trace,'utf8').split('\n');const index=term=>calls.findIndex(line=>line.includes(term));
 assert(index('pg_dump')<index('production.ts prepare'));assert(index('production.ts prepare')<index('configure'));assert(index('configure')<index('production.ts connect'));
 const backups=readdirSync(join(root,'backups'));assert(backups.some(name=>name.endsWith('.dump')));assert(!backups.some(name=>name.startsWith('.wolf-booking-')));assert(output.includes('Citas Wolf y SmartCard conectadas'));
 console.log('PASS production shell orchestration: backup before prepare, enable before connect, only required credentials, temporary credentials/config removed');
}finally{rmSync(root,{recursive:true,force:true});}
