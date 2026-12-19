/** Narrow TEST -> PROD profile transfer. No CRM, payments, credentials overwrite or membership history. */
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
const db = new PrismaClient();
const selectOrg = { id:true, slug:true, name:true, industry:true, logoUrl:true, timezone:true };
const selectUser = { id:true,email:true,name:true,image:true,role:true,isActive:true,theme:true,language:true,passwordHash:true };
try {
  const mode = process.argv[2];
  if (mode === 'export') {
    if (process.env.REYMEN_ENV !== 'test') throw Error('Export requires TEST environment');
    const org = await db.organization.findUniqueOrThrow({where:{slug:'taller-wolf'},select:selectOrg});
    const users = await db.user.findMany({where:{organizationId:org.id},select:selectUser});
    if (users.some(u=>u.role==='SUPER_ADMIN')) throw Error('Super admin transfer is forbidden');
    const modules = await db.organizationModule.findMany({where:{organizationId:org.id,status:'ACTIVE'},select:{module:true}});
    process.stdout.write(JSON.stringify({version:1,org,users,modules}));
  } else if (mode === 'preview' || mode === 'apply') {
    if (process.env.REYMEN_ENV !== 'production') throw Error('Import requires production environment');
    const snapshot = JSON.parse(readFileSync('/transfer/wolf-profile.json','utf8'));
    if (snapshot.version!==1 || snapshot.org?.slug!=='taller-wolf' || !Array.isArray(snapshot.users) || !Array.isArray(snapshot.modules)) throw Error('Invalid snapshot');
    const org = await db.organization.findUnique({where:{slug:'taller-wolf'},select:selectOrg});
    if (org && org.id !== snapshot.org.id) throw Error('Organization IDs differ; requires explicit mapping before transfer');
    for (const user of snapshot.users) {
      if (!['ADMIN','OWNER','MANAGER','AGENT','VIEWER','CLIENT'].includes(user.role)) throw Error('Unsupported account role');
      const identity = await db.user.findUnique({where:{id:user.id},select:{id:true,email:true,organizationId:true}});
      const emailOwner = await db.user.findUnique({where:{email:user.email},select:{id:true,organizationId:true}});
      if (identity && identity.organizationId!==snapshot.org.id) throw Error('Account ID belongs to another organization; no data changed');
      if (emailOwner && (emailOwner.id!==user.id || emailOwner.organizationId!==snapshot.org.id)) throw Error('Account email belongs to another identity; no data changed');
      if (!identity && !emailOwner && !user.passwordHash) throw Error('New account requires password setup before transfer');
    }
    const result = {organization:org?'update':'create',users:snapshot.users.length,activeModules:snapshot.modules.map(m=>m.module),credentials:'Existing passwords, MFA and sessions preserved'};
    if (mode === 'apply') {
      await db.$transaction(async tx=>{
        const {id,slug,name,industry,logoUrl,timezone}=snapshot.org;
        await tx.organization.upsert({where:{slug},create:{id,slug,name,industry,logoUrl,timezone,n8nWebhookSecret:randomUUID()},update:{name,industry,logoUrl,timezone}});
        for(const user of snapshot.users){
          const {id,email,name,image,role,isActive,theme,language,passwordHash}=user;
          await tx.user.upsert({where:{id},create:{id,email,name,image,role,isActive,theme,language,passwordHash,organizationId:snapshot.org.id},update:{email,name,image,role,isActive,theme,language}});
        }
        for(const {module} of snapshot.modules){
          await tx.organizationModule.upsert({where:{organizationId_module:{organizationId:id,module}},create:{organizationId:id,module,status:'ACTIVE',source:'ADMIN_GRANTED',notes:'Authorized TEST profile promotion'},update:{status:'ACTIVE',suspendedAt:null,cancelledAt:null}});
        }
        await tx.auditLog.create({data:{organizationId:id,action:'organization.wolf_profile_promoted',resource:'Organization',resourceId:id,metadata:{users:snapshot.users.length,modules:result.activeModules}}});
      });
    }
    console.log(JSON.stringify({mode,...result}));
  } else throw Error('Use export, preview or apply');
} catch(error) {
  // Never print SQL parameters, password hashes or the snapshot on failure.
  const fields = Array.isArray(error?.meta?.target) ? error.meta.target.filter(field => /^[A-Za-z_]+$/.test(field)).join(',') : '';
  console.error(error?.code ? `Profile transfer failed (${error.code}${fields ? `; unique fields: ${fields}` : ''})` : error.message);
  process.exitCode=1;
} finally { await db.$disconnect(); }
