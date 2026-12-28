import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { normalizeWhatsapp } from "@/lib/public-api";
import { phoneKey } from "@/lib/phone";
import { recordSiteFailure } from "@/lib/workshop/bell";
import { ArrivalBookingError, arrivalBookingSchema, bookArrival } from "@/lib/workshop/arrival-booking";
async function smallBody(request: Request) {
  const reader=request.body?.getReader();if(!reader)throw Error("empty");let size=0;const chunks:Uint8Array[]=[];
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();throw Error("large");}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return JSON.parse(new TextDecoder().decode(bytes));
}
export async function POST(request: Request) {
  const origins=[new URL(request.url).origin];try{if(process.env.WORKSHOP_WOLF_SITE_ORIGIN)origins.push(new URL(process.env.WORKSHOP_WOLF_SITE_ORIGIN).origin);}catch{return NextResponse.json({error:"unavailable"},{status:404});}
  if(!origins.includes(request.headers.get("origin")??""))return NextResponse.json({error:"origin"},{status:403});
  const ip=await checkRateLimit(`wolf-arrival-post:${clientIp(request)??"unknown"}`,{limit:6,windowMs:3600000});
  if(!ip.allowed)return NextResponse.json({error:"rate_limited"},{status:429,headers:{"Retry-After":"3600"}});
  let body:unknown;try{body=await smallBody(request);}catch{return NextResponse.json({error:"invalid"},{status:400});}
  const parsed=arrivalBookingSchema.safeParse(body);if(!parsed.success)return NextResponse.json({error:"invalid"},{status:400});
  if(parsed.data.website)return NextResponse.json({success:true,startsAt:parsed.data.startsAt});
  const key=phoneKey(normalizeWhatsapp(parsed.data.phone));if(!key)return NextResponse.json({error:"invalid"},{status:400});
  const phone=await checkRateLimit(`wolf-arrival-phone:${key}`,{limit:5,windowMs:86400000});
  const total=await checkRateLimit("wolf-arrival-total",{limit:120,windowMs:86400000});
  if(!phone.allowed||!total.allowed)return NextResponse.json({error:"rate_limited"},{status:429,headers:{"Retry-After":"3600"}});
  try{return NextResponse.json(await bookArrival(parsed.data),{headers:{"Cache-Control":"no-store"}});}
  catch(error){if(error instanceof ArrivalBookingError)return NextResponse.json({error:error.code},{status:["slot_unavailable","request_conflict"].includes(error.code)?409:error.code==="unavailable"||error.code==="not_configured"?404:422});await recordSiteFailure(process.env.WORKSHOP_WOLF_ORG_ID,"agendar");console.error("[wolf/arrival-booking] failed");return NextResponse.json({error:"server"},{status:500});}
}
