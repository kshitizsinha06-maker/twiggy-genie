import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {Server} from "node:http";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {createApp} from "../src/app";
import {prisma} from "../src/db";

let server:Server,base:string;
const testUsers=new Set<string>();
const clients=new Set<Client>();
const mandatory=["search_restaurants","get_menu","add_to_cart","view_cart","preview_order","place_order","track_order","cancel_order"];
async function http(path:string,method="GET",body?:unknown,token?:string,extra:Record<string,string>={}){
  return fetch(base+path,{method,headers:{...(body===undefined?{}:{"Content-Type":"application/json"}),...(token?{Authorization:`Bearer ${token}`}:{}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
async function newUser(profile:Record<string,unknown>={}){
  const auth=await http("/api/eval/token","POST",{city:"Bengaluru",diet:"veg",allergens:["peanut"],budget:500,...profile});
  assert.equal(auth.status,200);
  const {token}=await auth.json() as {token:string};
  const p=await http("/api/profile","GET",undefined,token);
  assert.equal(p.status,200);
  const {userId}=await p.json() as {userId:string};
  testUsers.add(userId);
  return {token,id:userId};
}
async function connect(token:string){
  const client=new Client({name:"twiggy-integration-test",version:"1.0.0"});
  clients.add(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(base+"/mcp"),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
  return client;
}
async function success(client:Client,name:string,args:Record<string,unknown>={}){
  const r=await client.callTool({name,arguments:args});
  assert.notEqual(r.isError,true,JSON.stringify(r));
  assert.ok(r.structuredContent,JSON.stringify(r));
  return r.structuredContent as any;
}
async function blocked(client:Client,name:string,args:Record<string,unknown>,code:string){
  const r=await client.callTool({name,arguments:args});
  assert.equal(r.isError,true,JSON.stringify(r));
  assert.equal(r.structuredContent,undefined);
  const first=r.content?.[0]; assert.ok(first?.type==="text");
  assert.equal(JSON.parse(first.text).error.code,code,JSON.stringify(r));
}
async function candidate(c:Client,filters:Record<string,unknown>={}){
  const r=await success(c,"search_restaurants",filters);
  assert.ok(r.restaurants.length>0);
  return r.restaurants[0].matching_dishes[0];
}
before(async()=>{
  await prisma.$connect();
  server=createApp().listen(0,"127.0.0.1");
  await new Promise<void>(resolve=>server.once("listening",resolve));
  const address=server.address();assert.ok(address&&typeof address!=="string");base=`http://127.0.0.1:${address.port}`;
});
after(async()=>{
  for(const c of clients)await c.close().catch(()=>undefined);
  if(server)await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  if(testUsers.size){
    const ids=[...testUsers];
    await prisma.order.deleteMany({where:{userId:{in:ids}}});
    await prisma.user.deleteMany({where:{id:{in:ids}}});
  }
  await prisma.$disconnect();
});

test("MCP rejects unauthenticated/invalid bearer requests and untrusted Origin",async()=>{
  const body={jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"test",version:"1"}}};
  for(const token of [undefined,"invalid-token"]){
    const r=await http("/mcp","POST",body,token,{Accept:"application/json, text/event-stream"});
    assert.equal(r.status,401);assert.equal(r.headers.get("www-authenticate"),"Bearer");
  }
  const {token}=await newUser();
  const r=await http("/mcp","POST",body,token,{Accept:"application/json, text/event-stream",Origin:"https://evil.example"});
  assert.equal(r.status,403);
  assert.equal((await http("/mcp","GET",undefined,token)).status,405);
});

test("official SDK client discovers eight required typed tools and four draft editors",async()=>{
  const {token}=await newUser();
  const client=await connect(token);
  const {tools}=await client.listTools();
  for(const name of [...mandatory,"update_cart_item","replace_cart_item","remove_from_cart","clear_cart"]){
    const tool=tools.find(t=>t.name===name);assert.ok(tool,name);
    assert.equal(tool.inputSchema.type,"object",name);
    assert.equal(tool.outputSchema?.type,"object",name);
  }
  assert.ok(!tools.some(t=>t.name.includes("approve")),"Agent must not receive extra approval tool");
  assert.equal(tools.find(t=>t.name==="place_order")?.annotations?.destructiveHint,true);
  assert.equal(tools.find(t=>t.name==="search_restaurants")?.annotations?.readOnlyHint,true);
  const cart=await success(client,"view_cart");assert.equal(cart.items.length,0);
});

test("all required MCP tools complete the spicy vegetarian order, track and cancel; replay fails",async()=>{
  const {token}=await newUser();
  const c=await connect(token);
  const constraints={diet:"veg",allergens:["peanut"],max_total:300,max_eta:30,min_spice:4};
  const search=await success(c,"search_restaurants",constraints);
  assert.ok(search.total_matches>0);
  for(const restaurant of search.restaurants){
    assert.equal(restaurant.description,undefined);
    for(const d of restaurant.matching_dishes){assert.equal(d.veg_type,"veg");assert.ok(!d.allergens.includes("peanut"));assert.ok(d.price<=300);assert.ok(d.eta_minutes<=30);assert.ok(d.spice_level>=4);}
  }
  const dish=search.restaurants[0].matching_dishes[0];
  const menu=await success(c,"get_menu",{restaurant_id:dish.restaurant_id,...constraints});
  assert.ok(menu.dishes.some((d:any)=>d.id===dish.id));
  const added=await success(c,"add_to_cart",{dish_id:dish.id,quantity:1,constraints});
  assert.equal(added.total,dish.price);
  assert.equal((await success(c,"view_cart")).items[0].id,dish.id);
  const preview=await success(c,"preview_order");
  await blocked(c,"place_order",{confirmation_id:randomUUID()},"CONFIRMATION_NOT_FOUND");
  // Explicit simulated approval for this integration test.
  const order=await success(c,"place_order",{confirmation_id:preview.confirmation_id});
  assert.equal(order.status,"PLACED");assert.equal(order.total,dish.price);
  assert.equal(order.userId,undefined);assert.equal(order.address,undefined);
  const tracked=await success(c,"track_order",{order_id:order.order_id});
  assert.equal(tracked.order_id,order.order_id);
  const cancel=await success(c,"cancel_order",{order_id:order.order_id});
  assert.equal(cancel.status,"CANCELLED");
  await blocked(c,"place_order",{confirmation_id:preview.confirmation_id},"CONFIRMATION_USED");
  assert.equal((await success(c,"view_cart")).items.length,0);
});

test("MCP rejects direct dietary/allergen violations, stale previews, foreign confirmation and order",async()=>{
  const a=await newUser({budget:1000}),b=await newUser();
  const ca=await connect(a.token),cb=await connect(b.token);
  const animal=await prisma.dish.findFirstOrThrow({where:{veg_type:"nonveg",restaurant:{city:"Bengaluru",is_open:true}}});
  await blocked(ca,"add_to_cart",{dish_id:animal.id,quantity:1},"DIET_VIOLATION");
  const allergen=await prisma.dish.findFirstOrThrow({where:{veg_type:"veg",allergens:{has:"peanut"},restaurant:{city:"Bengaluru",is_open:true}}});
  await blocked(ca,"add_to_cart",{dish_id:allergen.id,quantity:1},"ALLERGEN_CONFLICT");
  const closed=await prisma.dish.findFirstOrThrow({where:{restaurant:{city:"Bengaluru",is_open:false}}});
  await blocked(ca,"add_to_cart",{dish_id:closed.id},"RESTAURANT_CLOSED");
  const d=await candidate(ca,{max_price:300});
  await success(ca,"add_to_cart",{dish_id:d.id,quantity:1});
  const preview=await success(ca,"preview_order");
  await blocked(cb,"place_order",{confirmation_id:preview.confirmation_id},"CONFIRMATION_NOT_FOUND");
  assert.equal((await success(cb,"view_cart")).items.length,0);
  await success(ca,"update_cart_item",{dish_id:d.id,quantity:2});
  await blocked(ca,"place_order",{confirmation_id:preview.confirmation_id},"STALE_CONFIRMATION");
  const expires=await success(ca,"preview_order");
  await prisma.confirmation.update({where:{id:expires.confirmation_id},data:{expiresAt:new Date(Date.now()-1000)}});
  await blocked(ca,"place_order",{confirmation_id:expires.confirmation_id},"CONFIRMATION_EXPIRED");
  const next=await success(ca,"preview_order");
  const order=await success(ca,"place_order",{confirmation_id:next.confirmation_id});
  await blocked(cb,"track_order",{order_id:order.order_id},"ORDER_NOT_FOUND");
  await blocked(cb,"cancel_order",{order_id:order.order_id},"ORDER_NOT_FOUND");
  await prisma.order.update({where:{id:order.order_id},data:{status:"DELIVERED",createdAt:new Date(Date.now()-100_000)}});
  await blocked(ca,"cancel_order",{order_id:order.order_id},"CANCELLATION_NOT_ALLOWED");
});

test("MCP high-value checkout cannot be completed without trusted separate approval",async()=>{
  const u=await newUser({budget:10000});
  const c=await connect(u.token),d=await candidate(c);
  await success(c,"add_to_cart",{dish_id:d.id,quantity:Math.floor(2000/d.price)+1});
  const p=await success(c,"preview_order");
  assert.ok(p.total>2000);
  assert.ok(p.requires_additional_approval);
  await blocked(c,"place_order",{confirmation_id:p.confirmation_id},"ADDITIONAL_APPROVAL_REQUIRED");
  await blocked(c,"place_order",{confirmation_id:p.confirmation_id},"ADDITIONAL_APPROVAL_REQUIRED");
  assert.equal(await prisma.order.count({where:{userId:u.id}}),0);
  // Simulate a separate human approval via the existing REST UI boundary.
  const ack=await http("/api/orders/approve","POST",{confirmation_id:p.confirmation_id,acknowledge:true},u.token);
  assert.equal(ack.status,200);
  const order=await success(c,"place_order",{confirmation_id:p.confirmation_id});
  assert.equal(order.status,"PLACED");assert.equal(await prisma.order.count({where:{userId:u.id}}),1);
});
