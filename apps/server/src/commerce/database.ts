import {Prisma} from "@prisma/client";
import {prisma} from "../db";
import {fail} from "./errors";

export type Tx=Prisma.TransactionClient;
// All cart/profile/checkout mutations take the same per-user row lock. This
// also works across processes and prevents duplicate confirmation consumption.
export async function withUserLock<T>(userId:string,fn:(tx:Tx)=>Promise<T>):Promise<T>{
  return prisma.$transaction(async tx=>{
    const user=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    if(!user.length)fail("UNAUTHORIZED","User not found",401);
    return fn(tx);
  },{maxWait:10000,timeout:45000});
}
export async function loadProfile(db:Tx,userId:string){
  const p=await db.profile.findUnique({where:{userId}});
  if(!p)fail("PROFILE_REQUIRED","Complete your profile first",409);
  return p;
}
