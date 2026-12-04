import { PrismaClient } from "@prisma/client";
async function main() {
  const url=new URL(process.env.DATABASE_URL??"");
  if(process.env.REYMEN_ENV!=="test"||url.pathname!=="/reymen_test"||!["reymen-test-postgres","127.0.0.1","localhost"].includes(url.hostname))throw Error("Solo se permite TEST.");
  const db=new PrismaClient();
  try {
    const serviceId=await db.$transaction(async tx=>{
      const org=await tx.organization.findUnique({where:{slug:"taller-wolf"},select:{id:true,isActive:true}});
      if(!org?.isActive)throw Error("Falta Wolf activo en TEST.");
      if(await tx.organizationModule.count({where:{organizationId:org.id,module:{in:["CRM","WORKSHOP"]},status:"ACTIVE"}})!==2)throw Error("Activa CRM y Workshop en TEST.");
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${org.id} FOR UPDATE`;
      const existing=await tx.service.findMany({where:{organizationId:org.id,name:"Visita al taller · recepción"}});
      if(existing.length>1)throw Error("Hay servicios de recepción duplicados; revisa Citas → Configuración.");
      if(existing[0]&&(!existing[0].isActive||existing[0].durationMinutes!==30||existing[0].bufferMinutes!==0))throw Error("El servicio de recepción tiene otra configuración; revísala en Citas.");
      const service=existing[0]??await tx.service.create({data:{organizationId:org.id,name:"Visita al taller · recepción",description:"Ventana de llegada cada 30 minutos. No garantiza atención inmediata ni inicio de reparación.",durationMinutes:30,bufferMinutes:0,price:null}});
      if(await tx.availabilityRule.count({where:{organizationId:org.id}})===0)await tx.availabilityRule.createMany({data:[1,2,3,4,5,6].map(dayOfWeek=>({organizationId:org.id,dayOfWeek,startMinute:540,endMinute:dayOfWeek===6?900:1140}))});
      if(await tx.availabilityRule.count({where:{organizationId:org.id,isActive:true}})===0)throw Error("No hay disponibilidad activa. Configúrala en Citas.");
      return service.id;
    });
    process.stdout.write(serviceId);
  }finally{await db.$disconnect();}
}
main().catch(error=>{console.error(error?.code?`No se configuró (${error.code})`:error.message);process.exitCode=1;});
