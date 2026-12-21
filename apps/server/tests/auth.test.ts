import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { config } from "../src/config";

let server: Server;
let base: string;
const created = new Set<string>();
type Reply = { status:number; body:any };
async function request(path:string, method="GET", body?:unknown, token?:string):Promise<Reply> {
  const response = await fetch(base+path, {method,headers:{
    ...(body===undefined?{}:{"Content-Type":"application/json"}),
    ...(token?{Authorization:`Bearer ${token}`}:{})
  },...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:response.status,body:await response.json()};
}
before(async ()=>{
  assert.ok(config.ENABLE_EVAL_TOKEN,"Enable the eval endpoint in the test database");
  await prisma.$connect();
  server = createApp().listen(0,"127.0.0.1");
  await new Promise<void>(resolve=>server.once("listening",resolve));
  const address = server.address();
  assert.ok(address && typeof address!=="string");
  base=`http://127.0.0.1:${address.port}`;
});
after(async()=>{
  if (server) await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
  if (created.size) await prisma.user.deleteMany({where:{id:{in:[...created]}}});
  await prisma.$disconnect();
});

test("seed has 120 restaurants and 3000 dishes, including original IDs",async()=>{
  assert.equal(await prisma.restaurant.count(),120);
  assert.equal(await prisma.dish.count(),3000);
  assert.ok(await prisma.restaurant.findUnique({where:{id:"R001"}}));
  assert.ok(await prisma.dish.findUnique({where:{id:"D0001"}}));
});

test("signup, login, profile update, password hashing and rejected credentials",async()=>{
  const email = `day1-${randomUUID()}@example.test`;
  const password = "strong-development-passphrase";
  const profile = {city:"Bengaluru",diet:"veg",allergens:["peanuts"],budget:300,address:"Test address, Bengaluru",latitude:12.9716,longitude:77.5946};
  const signup = await request("/api/auth/signup","POST",{email,password,profile});
  assert.equal(signup.status,201,JSON.stringify(signup.body));
  created.add(signup.body.user.id);
  assert.equal(signup.body.user.passwordHash,undefined);
  assert.deepEqual(signup.body.user.profile.allergens,["peanut"]);
  const stored = await prisma.user.findUniqueOrThrow({where:{id:signup.body.user.id}});
  assert.ok(stored.passwordHash?.startsWith("scrypt-v1$"));
  assert.notEqual(stored.passwordHash,password);
  const login = await request("/api/auth/login","POST",{email,password});
  assert.equal(login.status,200);
  assert.equal(login.body.user.id,signup.body.user.id);
  assert.equal(login.body.user.passwordHash,undefined);
  assert.equal((await request("/api/auth/login","POST",{email,password:"wrong-password"})).status,401);
  assert.equal((await request("/api/auth/signup","POST",{email,password,profile})).status,409);
  const updated = await request("/api/profile","PATCH",{diet:"jain",budget:400},login.body.token);
  assert.equal(updated.status,200);
  assert.equal(updated.body.diet,"jain");
  assert.equal(updated.body.budget,400);
  assert.equal((await prisma.cart.findUniqueOrThrow({where:{userId:stored.id}})).version,1);
  assert.equal((await request("/api/profile","PATCH",{city:"Pune"},login.body.token)).status,400);
});

test("eval tokens mint isolated users, authenticate, and reject invalid profiles",async()=>{
  const input = {city:"Pune",diet:"eggetarian",allergens:["egg"],budget:500};
  const a=await request("/api/eval/token","POST",input);
  const b=await request("/api/eval/token","POST",input);
  assert.equal(a.status,200); assert.equal(b.status,200);
  assert.deepEqual(Object.keys(a.body),["token"]);
  const pa=await request("/api/profile","GET",undefined,a.body.token);
  const pb=await request("/api/profile","GET",undefined,b.body.token);
  assert.equal(pa.status,200); assert.equal(pb.status,200);
  created.add(pa.body.userId); created.add(pb.body.userId);
  assert.notEqual(pa.body.userId,pb.body.userId);
  assert.deepEqual(pa.body.allergens,["egg"]);
  assert.equal(pa.body.diet,"eggetarian");
  assert.equal(pa.body.budget,500);
  const ca=await prisma.cart.findUniqueOrThrow({where:{userId:pa.body.userId}});
  const cb=await prisma.cart.findUniqueOrThrow({where:{userId:pb.body.userId}});
  assert.notEqual(ca.id,cb.id);
  assert.equal((await request("/api/profile","PATCH",{budget:900},a.body.token)).status,200);
  assert.equal((await request("/api/profile","GET",undefined,b.body.token)).body.budget,500);
  assert.equal((await request("/api/profile")).status,401);
  assert.equal((await request("/api/profile","GET",undefined,a.body.token+"invalid")).status,401);
  assert.equal((await request("/api/eval/token","POST",{...input,diet:"invalid"})).status,400);
  assert.equal((await request("/api/eval/token","POST",{...input,allergens:["unknown"]})).status,400);
});
