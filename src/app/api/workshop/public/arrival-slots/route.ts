import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { ArrivalBookingError, getArrivalSlots } from "@/lib/workshop/arrival-booking";
export async function GET(request: Request) {
  const limit=await checkRateLimit(`wolf-arrival-slots:${clientIp(request)??"unknown"}`,{limit:60,windowMs:60000});
  if(!limit.allowed)return NextResponse.json({error:"rate_limited"},{status:429,headers:{"Retry-After":"60"}});
  const day=new URL(request.url).searchParams.get("date")??undefined;
  try{return NextResponse.json(await getArrivalSlots(day),{headers:{"Cache-Control":"no-store"}});}
  catch(error){if(error instanceof ArrivalBookingError)return NextResponse.json({error:error.code},{status:error.code==="date_invalid"?422:404});console.error("[wolf/arrival-slots] failed");return NextResponse.json({error:"server"},{status:500});}
}
