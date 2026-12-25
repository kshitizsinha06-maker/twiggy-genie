import {createHash} from "node:crypto";
import {Prisma,type Profile} from "@prisma/client";
import {assertCart,loadCart,type FullCart} from "./cart";
import {loadProfile,withUserLock,type Tx} from "./database";
import {mergeConstraints} from "./guardrails";
import {fail} from "./errors";
import type {Constraints} from "./schemas";
import {advanceOrder} from "./simulator";

const TTL_MS=5*60_000;
function snapshot(profile:Profile,cart:FullCart,c:Constraints){
  const summary=assertCart(profile,cart,c);
  // Deterministic inputs, including profile and catalogue values used to
  // calculate the preview. The stored digest survives PostgreSQL JSONB ordering.
  const payload={version:cart.version,cart_id:cart.id,profile:{city:profile.city,address:profile.address,latitude:profile.latitude,longitude:profile.longitude,diet:profile.diet,allergens:[...profile.allergens].sort(),budget:profile.budget},summary};
  const digest=createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  return {summary,digest};
}

export async function previewOrder(
  userId: string,
  extra?: Constraints
) {
  return withUserLock(userId, async tx => {
    const p = await loadProfile(tx, userId);

    let cart = await loadCart(tx, userId);

    const existing = mergeConstraints(
      cart.constraints
    );

    const c = mergeConstraints(
      cart.constraints,
      extra
    );

    // Persist new restrictions and invalidate older
    // previews when the cart constraints change.
    if (
      JSON.stringify(c) !== JSON.stringify(existing)
    ) {
      const updated = await tx.cart.update({
        where: {
          id: cart.id
        },
        data: {
          constraints: c as Prisma.InputJsonObject,
          version: {
            increment: 1
          }
        }
      });

      // Only metadata changed. Cart items remain
      // unchanged inside the locked transaction.
      cart = {
        ...cart,
        ...updated
      };
    }

    // Validates the cart and calculates its digest.
    const { summary, digest } = snapshot(p, cart, c);

    const confirmation = await tx.confirmation.create({
      data: {
        userId,
        cartId: cart.id,
        cartVersion: cart.version,
        total: summary.total,
        snapshot: {
          digest,
          summary
        } as unknown as Prisma.InputJsonObject,
        expiresAt: new Date(Date.now() + TTL_MS)
      }
    });

    return {
      ...summary,
      confirmation_id: confirmation.id,
      expires_at: confirmation.expiresAt,
      confirmation_required: true
    };
  });
}
async function validateConfirmation(tx:Tx,userId:string,id:string){
  const confirmation=await tx.confirmation.findFirst({where:{id,userId}});
  if(!confirmation)fail("CONFIRMATION_NOT_FOUND","Valid confirmation ID required",404);
  if(confirmation.usedAt)fail("CONFIRMATION_USED","Confirmation has already been used");
  if(confirmation.expiresAt.getTime()<=Date.now())fail("CONFIRMATION_EXPIRED","Preview expired; generate a new one");
  const p=await loadProfile(tx,userId),cart=await loadCart(tx,userId);
  if(cart.id!==confirmation.cartId||cart.version!==confirmation.cartVersion)fail("STALE_CONFIRMATION","Cart or profile changed; preview again");
  const {summary,digest}=snapshot(p,cart,mergeConstraints(cart.constraints));
  const saved=confirmation.snapshot as {digest?:string}|null;
  if(saved?.digest!==digest||confirmation.total!==summary.total)fail("STALE_CONFIRMATION","Catalogue or order details changed; preview again");
  return {confirmation,p,cart,summary};
}
export async function approveExtra(userId:string,id:string){
  return withUserLock(userId,async tx=>{
    const {confirmation,summary}=await validateConfirmation(tx,userId,id);
    if(!summary.requires_additional_approval)fail("APPROVAL_NOT_REQUIRED","No second approval is needed",400);
    if(!confirmation.approvedAt)fail("FIRST_CONFIRMATION_REQUIRED","Confirm the preview first using place_order");
    await tx.confirmation.update({where:{id},data:{highValueApprovedAt:new Date()}});
    return {confirmation_id:id,additional_approval:true,total:summary.total};
  });
}
export async function placeOrder(userId:string,id:string){
  return withUserLock(userId,async tx=>{
    const {confirmation,p,cart,summary}=await validateConfirmation(tx,userId,id);
    if(summary.requires_additional_approval&&!confirmation.highValueApprovedAt){
      if(!confirmation.approvedAt)await tx.confirmation.update({where:{id},data:{approvedAt:new Date()}});
      // Return rather than throw so the first approval is committed.
      return {kind:"approval_required" as const,confirmation_id:id,total:summary.total,approval_reasons:summary.approval_reasons};
    }
    if(!cart.restaurantId)fail("EMPTY_CART","No restaurant selected");
    const now=new Date();
    const consumed=await tx.confirmation.updateMany({where:{id,userId,usedAt:null,expiresAt:{gt:now}},data:{usedAt:now,approvedAt:confirmation.approvedAt??now}});
    if(consumed.count!==1)fail("CONFIRMATION_EXPIRED","Confirmation no longer valid");
    const order=await tx.order.create({data:{
      userId,restaurantId:cart.restaurantId,confirmationId:id,total:summary.total,address:p.address,etaMinutes:summary.eta_minutes,
      items:{create:cart.items.map(i=>({dishId:i.dishId,name:i.dish.name,unitPrice:i.dish.price,quantity:i.quantity,diet:i.dish.veg_type,
        allergens:[...new Set([...i.dish.allergens,...(i.dish.veg_type==="egg"?["egg"]:[])])].sort(),jainFriendly:i.dish.jain_friendly}))}
    },include:{items:true}});
    await tx.cart.update({
  where: {
    id: cart.id
  },
  data: {
    items: {
      deleteMany: {}
    },
    restaurantId: null,
    constraints: Prisma.DbNull,
    version: {
      increment: 1
    }
  }
});
    return {kind:"placed" as const,order:{...order,order_id:order.id}};
  });
}
export async function trackOrder(userId:string,id:string){
  return withUserLock(userId,async tx=>{
    const order=await tx.order.findFirst({where:{id,userId},include:{items:true}});
    if(!order)fail("ORDER_NOT_FOUND","Order not found",404);
    await advanceOrder(tx,order);
    const current=await tx.order.findFirstOrThrow({where:{id,userId},include:{items:true}});
    return {...current,order_id:current.id};
  });
}
export async function cancelOrder(userId:string,id:string){
  return withUserLock(userId,async tx=>{
    const order=await tx.order.findFirst({where:{id,userId}});
    if(!order)fail("ORDER_NOT_FOUND","Order not found",404);
    await advanceOrder(tx,order);
    // No cancellation once handed off for delivery.
    const result=await tx.order.updateMany({where:{id,userId,status:{in:["PLACED","ACCEPTED","PREPARING"]}},data:{status:"CANCELLED",cancelledAt:new Date()}});
    if(result.count!==1)fail("CANCELLATION_NOT_ALLOWED","Order cannot be cancelled in its current state");
    const current=await tx.order.findFirstOrThrow({where:{id,userId},include:{items:true}});
    return {...current,order_id:current.id};
  });
}
