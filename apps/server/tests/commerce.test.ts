import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {Server} from "node:http";
import {createApp} from "../src/app";
import {prisma} from "../src/db";
import {distanceKm,deliveryEstimate} from "../src/commerce/eta";

let server:Server,base:string;
const users=new Set<string>();
async function req(path:string,method="GET",body?:unknown,token?:string){
  const response=await fetch(base+path,{method,headers:{...(body===undefined?{}:{"Content-Type":"application/json"}),...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:response.status,body:await response.json() as any};
}
function expectCode(r:Awaited<ReturnType<typeof req>>,code:string){assert.equal(r.body.error?.code,code,JSON.stringify(r.body));}
async function user(profile:Record<string,unknown>={}){
  const r=await req("/api/eval/token","POST",{city:"Bengaluru",diet:"veg",allergens:["peanut"],budget:500,...profile});
  assert.equal(r.status,200,JSON.stringify(r.body));
  const token=r.body.token as string;
  const p=await req("/api/profile","GET",undefined,token);
  users.add(p.body.userId);
  return {token,id:p.body.userId as string};
}
async function candidate(token:string,query=""){
  const r=await req("/api/restaurants?"+query,"GET",undefined,token);
  assert.equal(r.status,200,JSON.stringify(r.body));
  assert.ok(r.body.restaurants.length>0,"No matching catalogue dishes");
  return r.body.restaurants[0].matching_dishes[0];
}
async function add(token:string,id:string,quantity=1,constraints?:unknown){
  return req("/api/cart/items","POST",{dish_id:id,quantity,...(constraints?{constraints}:{})},token);
}
async function preview(token:string){
  const p=await req("/api/orders/preview","POST",{},token);
  assert.equal(p.status,200,JSON.stringify(p.body));return p.body;
}
async function place(token:string,id:string){return req("/api/orders","POST",{confirmation_id:id},token);}
before(async()=>{
  await prisma.$connect();
  server=createApp().listen(0,"127.0.0.1");
  await new Promise<void>(resolve=>server.once("listening",resolve));
  const addr=server.address();assert.ok(addr&&typeof addr!=="string");base=`http://127.0.0.1:${addr.port}`;
});
after(async()=>{
  if(server)await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
  if(users.size){
    const ids=[...users];
    await prisma.order.deleteMany({where:{userId:{in:ids}}});
    await prisma.user.deleteMany({where:{id:{in:ids}}});
  }
  await prisma.$disconnect();
});
test("distance and ETA are deterministic",()=>{
  assert.equal(distanceKm({latitude:0,longitude:0},{lat:0,lng:0}),0);
  assert.equal(deliveryEstimate({latitude:0,longitude:0},{lat:0,lng:0},15).eta_minutes,15);
});
test("search meets spicy veg peanut-free 300 rupee 30 minute request and hides descriptions",async()=>{
  const {token}=await user();
  const q="max_total=300&max_eta=30&min_spice=4&diet=veg&allergens=peanut";
  const r=await req("/api/restaurants?"+q,"GET",undefined,token);
  assert.equal(r.status,200);
  assert.ok(r.body.restaurants.length>0,"Expected matching dishes");
  for(const restaurant of r.body.restaurants){
    assert.equal(restaurant.city,"Bengaluru");assert.equal(restaurant.is_open,true);assert.equal(restaurant.description,undefined);
    for(const d of restaurant.matching_dishes){
      assert.equal(d.veg_type,"veg");assert.ok(!d.allergens.includes("peanut"));assert.ok(d.price<=300);assert.ok(d.eta_minutes<=30);assert.ok(d.spice_level>=4);
    }
  }
  const d=r.body.restaurants[0].matching_dishes[0];
  const menu=await req(`/api/restaurants/${d.restaurant_id}/menu`,"GET",undefined,token);
  assert.equal(menu.status,200);assert.ok(menu.body.dishes.every((i:any)=>i.veg_type==="veg"&&!i.allergens.includes("peanut")));
  assert.equal((await req("/api/cart")).status,401);
  const a=await add(token,d.id,1,{max_total:300,max_eta:30,min_spice:4,diet:"veg",allergens:["peanut"]});
  assert.equal(a.status,200,JSON.stringify(a.body));
  assert.ok(a.body.total<=300);assert.equal(a.body.violations.length,0);
  const over=await req(`/api/cart/items/${d.id}`,"PATCH",{quantity:100},token);expectCode(over,"BUDGET_EXCEEDED");
  const cart=await req("/api/cart","GET",undefined,token);assert.equal(cart.body.items[0].quantity,1);
});
test("direct cart calls reject unsafe diet/allergens, closed restaurants and city mismatch",async()=>{
  const {token}=await user();
  const bad=await prisma.dish.findFirstOrThrow({where:{veg_type:"nonveg",restaurant:{city:"Bengaluru",is_open:true}}});
  expectCode(await add(token,bad.id),"DIET_VIOLATION");
  const peanut=await prisma.dish.findFirstOrThrow({where:{veg_type:"veg",allergens:{has:"peanut"},restaurant:{city:"Bengaluru",is_open:true}}});
  expectCode(await add(token,peanut.id),"ALLERGEN_CONFLICT");
  const closed=await prisma.dish.findFirstOrThrow({where:{restaurant:{city:"Bengaluru",is_open:false}}});
  expectCode(await add(token,closed.id),"RESTAURANT_CLOSED");
  const other=await prisma.dish.findFirstOrThrow({where:{restaurant:{city:{not:"Bengaluru"},is_open:true}}});
  expectCode(await add(token,other.id),"CITY_MISMATCH");
  const j=await user({diet:"jain",allergens:[]});
  const nonJain=await prisma.dish.findFirstOrThrow({where:{veg_type:"veg",jain_friendly:false,restaurant:{city:"Bengaluru",is_open:true}}});
  expectCode(await add(j.token,nonJain.id),"DIET_VIOLATION");
  assert.equal((await req("/api/cart","GET",undefined,token)).body.items.length,0);
});
test("checkout rejects missing, foreign, expired, stale and reused IDs; concurrent place creates one order",async()=>{
  const a=await user({budget:1000}),b=await user();
  const d=await candidate(a.token,"max_price=300");
  assert.equal((await add(a.token,d.id)).status,200);
  expectCode(await place(a.token,randomUUID()),"CONFIRMATION_NOT_FOUND");
  const first=await preview(a.token);
  expectCode(await place(b.token,first.confirmation_id),"CONFIRMATION_NOT_FOUND");
  assert.equal((await req(`/api/cart/items/${d.id}`,"PATCH",{quantity:2},a.token)).status,200);
  expectCode(await place(a.token,first.confirmation_id),"STALE_CONFIRMATION");
  const expired=await preview(a.token);
  await prisma.confirmation.update({where:{id:expired.confirmation_id},data:{expiresAt:new Date(Date.now()-1000)}});
  expectCode(await place(a.token,expired.confirmation_id),"CONFIRMATION_EXPIRED");
  const next=await preview(a.token);
  const patched=await req("/api/profile","PATCH",{budget:1000},a.token);
  assert.equal(patched.status,200);
  expectCode(await place(a.token,next.confirmation_id),"STALE_CONFIRMATION");
  const final=await preview(a.token);
  const results=await Promise.all([place(a.token,final.confirmation_id),place(a.token,final.confirmation_id)]);
  const ok=results.filter(x=>x.status===201);assert.equal(ok.length,1,JSON.stringify(results));
  expectCode(results.find(x=>x.status!==201)!,"CONFIRMATION_USED");
  const order=ok[0]!.body;
  assert.equal(await prisma.order.count({where:{userId:a.id}}),1);
  assert.equal(order.status,"PLACED");
  assert.equal((await req("/api/cart","GET",undefined,a.token)).body.items.length,0);
  expectCode(await req(`/api/orders/${order.id}`,"GET",undefined,b.token),"ORDER_NOT_FOUND");
  expectCode(await req(`/api/orders/${order.id}/cancel`,"POST",{},b.token),"ORDER_NOT_FOUND");
  assert.equal((await req(`/api/orders/${order.id}/cancel`,"POST",{},a.token)).body.status,"CANCELLED");
  assert.equal((await req(`/api/orders/${order.id}`,"GET",undefined,a.token)).body.status,"CANCELLED");
});
test("high value checkout needs second approval; simulator advances all states",async()=>{
  const {token,id}=await user({budget:100000});
  const d=await candidate(token);
  const quantity=Math.floor(2000/d.price)+1;
  assert.equal((await add(token,d.id,quantity)).status,200);
  const p=await preview(token);
  assert.ok(p.total>2000);assert.ok(p.approval_reasons.includes("ABOVE_2000"));
  expectCode(await req("/api/orders/approve","POST",{confirmation_id:p.confirmation_id,acknowledge:true},token),"FIRST_CONFIRMATION_REQUIRED");
  expectCode(await place(token,p.confirmation_id),"ADDITIONAL_APPROVAL_REQUIRED");
  expectCode(await place(token,p.confirmation_id),"ADDITIONAL_APPROVAL_REQUIRED");
  assert.equal(await prisma.order.count({where:{userId:id}}),0);
  assert.equal((await req("/api/orders/approve","POST",{confirmation_id:p.confirmation_id,acknowledge:true},token)).status,200);
  const order=await place(token,p.confirmation_id);assert.equal(order.status,201,JSON.stringify(order.body));
  const orderId=order.body.id;
  // Backdate only this synthetic test order rather than waiting 90 seconds.
  for(const [seconds,status] of [[11,"ACCEPTED"],[21,"PREPARING"],[46,"OUT_FOR_DELIVERY"],[91,"DELIVERED"]] as const){
    await prisma.order.update({where:{id:orderId},data:{createdAt:new Date(Date.now()-seconds*1000)}});
    // Tracking derives/persists status. Background sweep does same work.
    const tracked=await req(`/api/orders/${orderId}`,"GET",undefined,token);
    assert.equal(tracked.body.status,status,JSON.stringify(tracked.body));
  }
  expectCode(await req(`/api/orders/${orderId}/cancel`,"POST",{},token),"CANCELLATION_NOT_ALLOWED");
});
test("cart swap is atomic and preserves allergies and budget; profile changes are revalidated",async()=>{
  const {token}=await user({budget:1000});
  const d=await candidate(token,"max_price=300");
  const added=await add(token,d.id,1,{max_total:300,allergens:["peanut"]});assert.equal(added.status,200);
  const alt=await candidate(token,"max_price=300&max_spice=2");
  const swap=await req(`/api/cart/items/${d.id}/replace`,"POST",{dish_id:alt.id,constraints:{max_spice:2}},token);
  assert.equal(swap.status,200,JSON.stringify(swap.body));assert.equal(swap.body.items[0].id,alt.id);assert.equal(swap.body.constraints.max_total,300);
  const animal=await prisma.dish.findFirstOrThrow({where:{veg_type:"nonveg",restaurant:{city:"Bengaluru",is_open:true}}});
  expectCode(await req(`/api/cart/items/${alt.id}/replace`,"POST",{dish_id:animal.id},token),"DIET_VIOLATION");
  assert.equal((await req("/api/cart","GET",undefined,token)).body.items[0].id,alt.id);
  // Choose a non-Jain item to exercise changed profile validation.
  await req("/api/cart","DELETE",undefined,token);
  const nonJain=await prisma.dish.findFirstOrThrow({where:{veg_type:"veg",jain_friendly:false,NOT:{allergens:{has:"peanut"}},restaurant:{city:"Bengaluru",is_open:true}}});
  assert.equal((await add(token,nonJain.id)).status,200);
  await req("/api/profile","PATCH",{diet:"jain"},token);
  expectCode(await req("/api/orders/preview","POST",{},token),"DIET_VIOLATION");
  assert.equal((await req("/api/cart","DELETE",undefined,token)).body.items.length,0);
});

test("request restrictions survive cart mutations and default budget requires acknowledgement",async()=>{
  const {token}=await user({diet:"nonveg",allergens:[],budget:100});
  const d=await candidate(token,"diet=veg&allergens=peanut");
  const a=await add(token,d.id,1,{diet:"veg",allergens:["peanut"]});
  assert.equal(a.status,200,JSON.stringify(a.body));
  const animal=await prisma.dish.findFirstOrThrow({where:{veg_type:"nonveg",restaurant:{city:"Bengaluru",is_open:true}}});
  expectCode(await add(token,animal.id,1,{diet:"nonveg",allergens:[]}),"DIET_VIOLATION");
  const peanut=await prisma.dish.findFirstOrThrow({where:{veg_type:"veg",allergens:{has:"peanut"},restaurant:{city:"Bengaluru",is_open:true}}});
  expectCode(await add(token,peanut.id,1,{allergens:[]}),"ALLERGEN_CONFLICT");
  const q=Math.floor(100/d.price)+1;
  assert.equal((await req(`/api/cart/items/${d.id}`,"PATCH",{quantity:q},token)).status,200);
  const p=await preview(token);
  assert.ok(p.approval_reasons.includes("ABOVE_DEFAULT_BUDGET"));
  assert.ok(!p.approval_reasons.includes("ABOVE_2000"));
  expectCode(await place(token,p.confirmation_id),"ADDITIONAL_APPROVAL_REQUIRED");
  assert.equal((await req("/api/orders/approve","POST",{confirmation_id:p.confirmation_id,acknowledge:true},token)).status,200);
  assert.equal((await place(token,p.confirmation_id)).status,201);
});
