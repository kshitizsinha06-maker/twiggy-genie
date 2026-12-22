import type {Order,OrderStatus} from "@prisma/client";
import {prisma} from "../db";
import type {Tx} from "./database";

const timeline=[{status:"ACCEPTED",seconds:10},{status:"PREPARING",seconds:20},{status:"OUT_FOR_DELIVERY",seconds:45},{status:"DELIVERED",seconds:90}] as const;
const active:OrderStatus[]=["PLACED","ACCEPTED","PREPARING","OUT_FOR_DELIVERY"];
function target(createdAt:Date,now:Date):OrderStatus{
  const seconds=(now.getTime()-createdAt.getTime())/1000;
  return [...timeline].reverse().find(t=>seconds>=t.seconds)?.status??"PLACED";
}
const rank:Record<OrderStatus,number>={PLACED:0,ACCEPTED:1,PREPARING:2,OUT_FOR_DELIVERY:3,DELIVERED:4,CANCELLED:5};
export async function advanceOrder(db:Tx,order:Pick<Order,"id"|"status"|"createdAt">,now=new Date()){
  if(!active.includes(order.status))return;
  const next=target(order.createdAt,now);
  if(rank[next]<=rank[order.status])return;
  await db.order.updateMany({where:{id:order.id,status:{in:active.filter(s=>rank[s]<rank[next])}},data:{status:next}});
}
export async function sweepOrders(){
  const now=new Date();
  // Monotonic updates; cancelled orders are excluded. DB timestamps make
  // the simulation recover after a restart.
  for(const phase of [...timeline].reverse()){
    await prisma.order.updateMany({where:{
      status:{in:active.filter(s=>rank[s]<rank[phase.status])},
      createdAt:{lte:new Date(now.getTime()-phase.seconds*1000)}
    },data:{status:phase.status}});
  }
}
export function startSimulator(){
  let running=false;
  const tick=async()=>{
    if(running)return;
    running=true;
    try{await sweepOrders();}catch{console.error("Order simulator tick failed");}
    finally{running=false;}
  };
  const timer=setInterval(()=>void tick(),3000);
  timer.unref();
  void tick();
  return ()=>clearInterval(timer);
}
