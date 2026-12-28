import {Prisma, type PrismaClient} from "@prisma/client";
import {readDraft} from "./mechanic-draft";

export const DRAFTS_PAGE_SIZE=20;

/** Borradores sin cotizar ni descartar. Con authorId solo salen los de esa persona. */
export async function listPendingDrafts(db:PrismaClient, organizationId:string, authorId:string|null, requested:number) {
  const where=Prisma.sql`"organizationId"=${organizationId} AND "quoteId" IS NULL AND content->'discarded' IS NULL
    ${authorId ? Prisma.sql`AND "authorId"=${authorId}` : Prisma.empty}`;
  const [{total}]=await db.$queryRaw<{total:number}[]>`SELECT count(*)::int AS total FROM "WorkshopMechanicDraft" WHERE ${where}`;
  const pages=Math.max(1,Math.ceil(total/DRAFTS_PAGE_SIZE));
  const page=Number.isSafeInteger(requested) && requested>0 ? Math.min(requested,pages) : 1;
  const ids=await db.$queryRaw<{id:string}[]>`SELECT id FROM "WorkshopMechanicDraft" WHERE ${where}
    ORDER BY "createdAt", id LIMIT ${DRAFTS_PAGE_SIZE} OFFSET ${(page-1)*DRAFTS_PAGE_SIZE}`;
  const rows=await db.workshopMechanicDraft.findMany({where:{organizationId,id:{in:ids.map(r=>r.id)}},
    select:{id:true,content:true,createdAt:true,author:{select:{name:true}}},orderBy:[{createdAt:"asc"},{id:"asc"}]});
  return {total,page,pages,drafts:rows.map(row=>({...row,content:readDraft(row.content)}))};
}
