import {Router,json} from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import {StreamableHTTPServerTransport} from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {requireAuth} from "../auth";
import {config} from "../config";
import {createTwiggyMcpServer} from "./tools";

export function mcpRouter(){
  const router=Router();
  const allowed=new Set([new URL(config.WEB_ORIGIN).origin,
    "http://localhost:6274","http://127.0.0.1:6274",
    ...config.MCP_ALLOWED_ORIGINS.split(",").map(s=>s.trim()).filter(Boolean)]);
  router.use((req,res,next)=>{
    // Server-to-server clients often omit Origin. Browser origins must be
    // explicitly trusted (DNS-rebinding mitigation).
    const origin=req.get("Origin");
    if(origin&&!allowed.has(origin)){
      res.status(403).json({jsonrpc:"2.0",id:null,error:{code:-32001,message:"Origin not allowed"}});return;
    }
    next();
  });
  router.use(cors({origin:(origin,cb)=>cb(null,origin?allowed.has(origin):false),
    methods:["POST","GET","DELETE","OPTIONS"],
    allowedHeaders:["Authorization","Content-Type","Accept","MCP-Protocol-Version","Mcp-Session-Id","Last-Event-ID"],
    exposedHeaders:["WWW-Authenticate","MCP-Protocol-Version","Mcp-Session-Id"]}));
  router.use(rateLimit({windowMs:60_000,limit:240,standardHeaders:"draft-7",legacyHeaders:false}));
  router.use(requireAuth);
  router.post("/",json({limit:"32kb"}),async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    const server=createTwiggyMcpServer(res.locals.auth.id as string);
    // Stateless mode: one fresh SDK transport and server per HTTP request.
    const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    let closed=false;
    const cleanup=async()=>{
      if(closed)return;closed=true;
      await server.close().catch(()=>undefined);
      await transport.close().catch(()=>undefined);
    };
    res.once("close",()=>void cleanup());
    try{
      await server.connect(transport);
      await transport.handleRequest(req,res,req.body);
    }catch{
      if(!res.headersSent)res.status(500).json({jsonrpc:"2.0",id:null,error:{code:-32603,message:"MCP request failed"}});
    }finally{
      await cleanup();
    }
  });
  router.all("/",(_req,res)=>{
    res.setHeader("Allow","POST, OPTIONS");
    res.status(405).json({jsonrpc:"2.0",id:null,error:{code:-32000,message:"Stateless MCP supports POST; no standalone SSE stream or session termination."}});
  });
  return router;
}
