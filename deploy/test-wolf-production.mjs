import{execFileSync as exec}from'node:child_process';
import{mkdtempSync,writeFileSync,chmodSync}from'node:fs';
import{tmpdir}from'node:os';
import{fileURLToPath}from'node:url';
import{join}from'node:path';
import assert from'node:assert/strict';
import{request}from'node:http';
const root=fileURLToPath(new URL('../',import.meta.url));const suffix=Date.now();const network=`wolf-prod-check-${suffix}`;const backend=`wolf-backend-${suffix}`;const front=`wolf-front-${suffix}`;const dir=mkdtempSync(join(tmpdir(),'wolf-production-'));
chmodSync(dir,0o755);
const docker=(...args)=>exec('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
try{
exec('python3',[`${root}/deploy/render-wolf-production.py`,root,'cmwolfproduction123','tallerwolf.com','127.0.0.1',`${dir}/overlay.json`]);
writeFileSync(`${dir}/base.json`,JSON.stringify({services:{app:{image:'nginx:alpine',environment:{EXISTING_SETTING:'preserved'},networks:['proxy-net']}},networks:{'proxy-net':{external:true,name:'proxy-net'}}}));
const compose=JSON.parse(docker('compose','-f',`${dir}/base.json`,'-f',`${dir}/overlay.json`,'config','--format','json'));
assert.equal(compose.services.app.environment.EXISTING_SETTING,'preserved');assert.equal(compose.services.app.environment.WORKSHOP_WOLF_SITE_ORIGIN,'https://tallerwolf.com');assert.deepEqual(Object.keys(compose.services).sort(),['app','wolf-public']);
try{exec('python3',[`${root}/deploy/render-wolf-production.py`,root,'cmwolfproduction123','test.tallerwolf.com','127.0.0.1',`${dir}/rejected.json`],{stdio:'pipe'});throw Error('Accepted test domain')}catch(e){assert.notEqual(e.status,undefined)}
writeFileSync(`${dir}/index.html`,'wolf-static-production-check');chmodSync(`${dir}/index.html`,0o644);
writeFileSync(`${dir}/backend.conf`,'server { listen 3000; location / { return 202 "production-upstream-check"; } }');
docker('network','create',network);
docker('run','-d','--name',backend,'--network',network,'--network-alias','reymen-ai-ops-preview','-v',`${dir}/backend.conf:/etc/nginx/conf.d/default.conf:ro`,'nginx:alpine');
// No alias named reymen-test-app exists: a test upstream would fail configuration/startup.
docker('run','-d','--name',front,'--network',network,'-p','127.0.0.1::80','-e','WOLF_TRUSTED_PROXY_IPV4=127.0.0.1','-v',`${root}/docker/nginx.wolf-production.conf:/etc/nginx/templates/default.conf.template:ro`,'-v',`${dir}:/usr/share/nginx/html:ro`,'nginx:alpine');
const address=docker('port',front,'80/tcp');const url=`http://${address}`;
let response;for(let attempt=0;attempt<30;attempt++){try{response=await fetch(url);break}catch{await new Promise(r=>setTimeout(r,100))}}
assert.equal(response.status,200);assert.equal(await response.text(),'wolf-static-production-check');assert.equal(response.headers.get('x-robots-tag'),null);assert.equal(response.headers.get('x-content-type-options'),'nosniff');
response=await fetch(`${url}/robots.txt`);assert.equal(response.status,200);{const robots=await response.text();assert.match(robots,/Allow: \/\n/);assert.doesNotMatch(robots,/^Disallow: \/$/m);assert.match(robots,/Sitemap: https:\/\/tallerwolf\.com\/sitemap\.xml/)}
response=await fetch(`${url}/api/workshop/public/inquiries`,{method:'POST',headers:{Origin:'https://tallerwolf.com','Content-Type':'application/json'},body:'{}'});assert.equal(response.status,202);assert.equal(await response.text(),'production-upstream-check');
response=await fetch(`${url}/api/workshop/public/inquiries`);assert.equal(response.status,403);
response=await fetch(`${url}/api/workshop/public/inquiries`,{method:'POST',body:'x'.repeat(9000)});assert.equal(response.status,413);
response=await fetch(`${url}/api/workshop/public/arrival-slots?date=2026-12-07`);assert.equal(response.status,202);
response=await fetch(`${url}/api/workshop/public/arrival-slots`,{method:'POST'});assert.equal(response.status,403);
response=await fetch(`${url}/api/workshop/public/business`);assert.equal(response.status,202);
response=await fetch(`${url}/api/workshop/public/business`,{method:'POST'});assert.equal(response.status,403);
response=await fetch(`${url}/api/workshop/public/appointments`,{method:'POST',body:'{}'});assert.equal(response.status,202);
response=await fetch(`${url}/api/workshop/public/appointments`);assert.equal(response.status,403);
const redirect=await new Promise((resolve,reject)=>{const req=request(`${url}/path?value=1`,{headers:{host:'www.tallerwolf.com'}},res=>{res.resume();resolve({status:res.statusCode,location:res.headers.location})});req.on('error',reject);req.end()});assert.equal(redirect.status,308);assert.equal(redirect.location,'https://tallerwolf.com/path?value=1');
docker('exec',front,'nginx','-t');console.log('PASS production Compose preserves existing settings; production-only upstream; static 200, POST 202, GET 403, body 413, www 308; public indexing and headers retained');
}finally{for(const name of[front,backend]){try{docker('rm','-f',name)}catch{}}try{docker('network','rm',network)}catch{}}
