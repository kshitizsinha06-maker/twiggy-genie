import {Router} from "express";
import rateLimit from "express-rate-limit";
import {z} from "zod";
import {requireAuth} from "../auth";
import {prisma} from "../db";
import {approveExtra} from "../commerce/orders";
import {connectCommerce,lazyCommerce} from "./mcp-client";
import {geminiModel,type Model} from "./model";
import {newSession,runTurn,type Session} from "./agent";
import {uuid} from "../commerce/schemas";

const input=z.object({conversation_id:uuid,message:z.string().trim().min(1).max(2000),approval_id:uuid.optional()}).strict();
export function genieRouter(model:Model=geminiModel){
  const router=Router(),sessions=new Map<string,Session>();
  const busyUsers=new Set<string>();
  const MAX_CONCURRENT_TURNS=5;
  router.use(requireAuth);
  router.use((_req,res,next)=>{res.setHeader("Cache-Control","no-store");next();});
  const limiter=rateLimit({windowMs:60_000,limit:30,standardHeaders:"draft-7",legacyHeaders:false,keyGenerator:(_req,res)=>res.locals.auth.id});
  const orderLimiter=rateLimit({windowMs:60_000,limit:60,standardHeaders:"draft-7",legacyHeaders:false,keyGenerator:(_req,res)=>res.locals.auth.id});
  router.use("/orders",orderLimiter);
  router.post("/chat",limiter,async(req,res)=>{
    const requestStarted = performance.now();
    const body=input.parse(req.body),userId=res.locals.auth.id as string;
    const key=userId+":"+body.conversation_id;
    for(const [id,s] of sessions)if(!s.busy&&Date.now()-s.updated>60*60_000)sessions.delete(id);
    if(busyUsers.has(userId)){res.status(409).json({error:{code:"BUSY",message:"Wait for the current Genie response."}});return;}
    if(busyUsers.size>=MAX_CONCURRENT_TURNS){res.status(503).json({error:{code:"CAPACITY",message:"Genie is currently busy. Please try again shortly."}});return;}
    if(!sessions.has(key)&&sessions.size>=500){res.status(503).json({error:{code:"CAPACITY",message:"Try again later."}});return;}
    const session=sessions.get(key)??newSession();sessions.set(key,session);session.busy=true;busyUsers.add(userId);
    const controller=new AbortController();res.on("close",()=>controller.abort());
    res.status(200);res.set({"Content-Type":"application/x-ndjson; charset=utf-8","X-Accel-Buffering":"no","Cache-Control":"no-cache, no-transform"});res.flushHeaders();
    const emit=(type:string,data:unknown)=>{if(!res.destroyed&&!res.writableEnded)res.write(JSON.stringify({type,data})+"\n");};
    let client:Awaited<ReturnType<typeof connectCommerce>>|undefined;
    try{
      
const dbStarted = performance.now();

const [profile, recent] = await Promise.all([
  prisma.profile.findUniqueOrThrow({
    where: { userId },
    select: {
      city: true,
      diet: true,
      allergens: true,
      budget: true
    }
  }),

  prisma.order.findMany({
    where: {
      userId,
      status: "DELIVERED"
    },
    orderBy: {
      createdAt: "desc"
    },
    take: 5,
    select: {
      items: {
        select: {
          name: true,
          quantity: true
        }
      },
      restaurant: {
        select: {
          name: true
        }
      }
    }
  })
]);

console.log(
  `[Perf] Context database reads: ${Math.round(
    performance.now() - dbStarted
  )}ms`
);

client = lazyCommerce(
  req.socket.localPort!,
  req.get("Authorization")!
);

await runTurn({
  session,
  message: body.message,
  approvalId: body.approval_id,
  client,
  model,
  emit,
  context: {
    profile,
    recent_delivered_orders: recent
  },
  approveExtra: id => approveExtra(userId, id),
  signal: controller.signal
});

emit("done", null);

    }
    catch(e){
      // Do not expose arbitrary provider payloads, credentials or DB exceptions.
      session.pending=undefined;emit("preview_clear",null);
      const msg=e instanceof Error&&/^(Set GEMINI_API_KEY|Invalid GEMINI_MODEL|Gemini request failed|Gemini response did not finish|Gemini stream returned)/.test(e.message)?e.message:"Genie could not finish this request. Check the cart or orders before retrying.";
      emit("error",msg);
    }finally{
  try{
    await client?.close();
  }catch{
    console.warn("Genie MCP client cleanup failed");
  }finally{
    session.busy=false;
    session.updated=Date.now();
    busyUsers.delete(userId);
    console.log(`[Perf] Total chat request: ${Math.round(performance.now() - requestStarted)}ms`);

    if(!res.destroyed&&!res.writableEnded){
      res.end();
    }
  }
}
  });
  router.get("/orders",async(_req,res)=>{
    const records=await prisma.order.findMany({where:{userId:res.locals.auth.id},orderBy:{createdAt:"desc"},take:20,select:{id:true,status:true,total:true,etaMinutes:true,createdAt:true,restaurant:{select:{name:true}},items:{select:{name:true,quantity:true}}}});
    res.json(records);
  });
  router.get("/orders/:id",async(req,res)=>{
    const id=uuid.parse(req.params.id),c=await connectCommerce(req.socket.localPort!,req.get("Authorization")!);
    try{const r=await c.call("track_order",{order_id:id});res.status(r.ok?200:404).json(r.data);}finally{await c.close();}
  });
  router.post("/orders/:id/cancel",async(req,res)=>{
    const id=uuid.parse(req.params.id);z.object({acknowledge:z.literal(true)}).strict().parse(req.body);
    const c=await connectCommerce(req.socket.localPort!,req.get("Authorization")!);
    try{const r=await c.call("cancel_order",{order_id:id});res.status(r.ok?200:409).json(r.data);}finally{await c.close();}
  });
  return router;
}
