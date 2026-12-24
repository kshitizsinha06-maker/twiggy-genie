import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {Tool} from "@modelcontextprotocol/sdk/types.js";

export type Data=Record<string,unknown>;
export interface CommerceClient {
  tools():Promise<Tool[]>;
  call(name:string,args?:Data):Promise<{ok:boolean;data:Data}>;
  close():Promise<void>;
}
export async function connectCommerce(port:number,authorization:string):Promise<CommerceClient>{
  const client=new Client({name:"twiggy-genie",version:"1.0.0"});
  const transport=new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`),{requestInit:{headers:{Authorization:authorization}}});
  try{await client.connect(transport);}catch(e){await transport.close().catch(()=>{});throw e;}
  return {
    tools:async()=> (await client.listTools()).tools,
    async call(name,args={}){
      const r=await client.callTool({name,arguments:args},undefined,{timeout:30_000});
      if(r.structuredContent && typeof r.structuredContent==="object")return {ok:!r.isError,data:r.structuredContent as Data};
      const content=Array.isArray(r.content)?r.content.find(c=>c.type==="text"):undefined;
      if(content?.type==="text"){
        try{return {ok:!r.isError,data:JSON.parse(content.text) as Data};}catch{}
      }
      return {ok:false,data:{error:{code:"MCP_ERROR",message:"Tool did not return readable data"}}};
    },
    close:async()=>{await client.close().catch(()=>{});}
  };
}
