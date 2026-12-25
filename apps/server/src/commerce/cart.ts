import {Prisma,type Profile} from "@prisma/client";
import {loadProfile,withUserLock,type Tx} from "./database";
import {assertDish,dishViolation,mergeConstraints} from "./guardrails";
import {fail} from "./errors";
import {deliveryEstimate} from "./eta";
import {publicDish,publicRestaurant} from "./restaurants";
import type {Constraints} from "./schemas";


const cartInclude = {
  items: {
    include: {
      dish: {
        include: {
          restaurant: true
        }
      }
    },
    orderBy: {
      dishId: "asc"
    }
  }
} satisfies Prisma.CartInclude;

export async function loadCart(
  db: Tx,
  userId: string
) {
  const cart = await db.cart.findUnique({
    where: { userId },
    include: cartInclude
  });

  if (!cart) {
    fail("CART_NOT_FOUND", "Cart not found", 404);
  }

  return cart;
}

export type FullCart=Awaited<ReturnType<typeof loadCart>>;
export function cartSummary(profile:Profile,cart:FullCart,c:Constraints=mergeConstraints(cart.constraints)){
  const items=cart.items.map(i=>({cart_item_id:i.id,...publicDish(i.dish,i.dish.restaurant,profile),quantity:i.quantity,line_total:i.dish.price*i.quantity}));
  const total=items.reduce((sum,i)=>sum+i.line_total,0);
  const restaurant=cart.items[0]?.dish.restaurant;
  const eta=restaurant?deliveryEstimate(profile,restaurant,Math.max(...items.map(i=>i.prep_minutes))).eta_minutes:0;
  const violations=cart.items.flatMap(i=>{
    const problem=dishViolation(profile,i.dish,i.dish.restaurant,c);
    return problem?[{dish_id:i.dishId,...problem}]:[];
  });
  if(cart.items.some(i=>i.dish.restaurant_id!==cart.restaurantId))violations.push({dish_id:"cart",code:"MIXED_RESTAURANTS",message:"Cart must contain items from one restaurant"});
  if(c.max_total!==undefined&&total>c.max_total)violations.push({dish_id:"cart",code:"BUDGET_EXCEEDED",message:"Cart exceeds your explicit spending limit"});
  if(c.max_eta!==undefined&&eta>c.max_eta)violations.push({dish_id:"cart",code:"ETA_EXCEEDED",message:"Cart exceeds your requested delivery estimate"});
  const approval_reasons=[...(total>2000?["ABOVE_2000"]:[]),...(total>profile.budget?["ABOVE_DEFAULT_BUDGET"]:[])];
  return {cart_id:cart.id,version:cart.version,restaurant:restaurant?publicRestaurant(restaurant):null,
    items,subtotal:total,delivery_fee:0,total,eta_minutes:eta,currency:"INR",constraints:c,
    default_budget:profile.budget,approval_reasons,requires_additional_approval:approval_reasons.length>0,
    violations,allergen_notice:"Based on listed allergens only; kitchen cross-contact is not verified."};
}
export function assertCart(profile:Profile,cart:FullCart,c:Constraints){
  if(!cart.items.length)fail("EMPTY_CART","Your cart is empty");
  const result=cartSummary(profile,cart,c);
  const problem=result.violations[0];
  if(problem)fail(problem.code,problem.message,409,{violations:result.violations});
  return result;
}
async function getDish(tx:Tx,id:string){
  const d=await tx.dish.findUnique({where:{id},include:{restaurant:true}});
  if(!d)fail("DISH_NOT_FOUND","Dish not found",404);
  return d;
}

async function bump(
  tx: Tx,
  cart: FullCart,
  c: Constraints,
  restaurantId: string | null
): Promise<FullCart> {
  return tx.cart.update({
    where: {
      id: cart.id
    },
    data: {
      version: {
        increment: 1
      },
      restaurantId,
      constraints: c as Prisma.InputJsonObject
    },
    include: cartInclude
  });
}

export async function viewCart(userId:string){
  return withUserLock(userId,async tx=>cartSummary(await loadProfile(tx,userId),await loadCart(tx,userId)));
}
export async function addToCart(userId:string,dishId:string,quantity:number,extra?:Constraints){
  return withUserLock(userId,async tx=>{
    const p=await loadProfile(tx,userId),cart=await loadCart(tx,userId);
    const c=mergeConstraints(cart.constraints,extra),dish=await getDish(tx,dishId);
    assertDish(p,dish,dish.restaurant,c);
    if(cart.items.length&&cart.restaurantId!==dish.restaurant_id)fail("MIXED_RESTAURANTS","Clear your current cart before ordering from another restaurant");
    const existing=cart.items.find(i=>i.dishId===dishId);
    const next=(existing?.quantity??0)+quantity;
    if(next>100)fail("QUANTITY_LIMIT","Maximum quantity per dish is 100",400);
    await tx.cartItem.upsert({where:{cartId_dishId:{cartId:cart.id,dishId}},create:{cartId:cart.id,dishId,quantity:next},update:{quantity:next}});
    const updatedCart = await bump(
  tx,
  cart,
  c,
  dish.restaurant_id
);

return assertCart(p, updatedCart, c);
  });
}
export async function changeQuantity(userId:string,dishId:string,quantity:number,extra?:Constraints){
  return withUserLock(userId,async tx=>{
    const p=await loadProfile(tx,userId),cart=await loadCart(tx,userId);
    const item=cart.items.find(i=>i.dishId===dishId);
    if(!item)fail("CART_ITEM_NOT_FOUND","Dish is not in your cart",404);
    const c=mergeConstraints(cart.constraints,extra);
    await tx.cartItem.update({where:{id:item.id},data:{quantity}});
    const updatedCart = await bump(
  tx,
  cart,
  c,
  cart.restaurantId
);

return assertCart(p, updatedCart, c);
  });
}
export async function replaceItem(userId:string,oldId:string,newId:string,quantity?:number,extra?:Constraints){
  return withUserLock(userId,async tx=>{
    const p=await loadProfile(tx,userId),cart=await loadCart(tx,userId);
    const item=cart.items.find(i=>i.dishId===oldId);
    if(!item)fail("CART_ITEM_NOT_FOUND","Dish is not in your cart",404);
    const dish=await getDish(tx,newId);
    const base=mergeConstraints(cart.constraints);
    // A swap can explicitly refine spice preference. Safety and budget
    // constraints never become weaker during a swap.
    if(extra?.min_spice!==undefined||extra?.max_spice!==undefined){delete base.min_spice;delete base.max_spice;}
    const c=mergeConstraints(base,extra);
    assertDish(p,dish,dish.restaurant,c);
    if(cart.items.length>1&&dish.restaurant_id!==cart.restaurantId)fail("MIXED_RESTAURANTS","Cannot swap across restaurants in a multi-item cart");
    const other=cart.items.find(i=>i.dishId===newId&&i.id!==item.id);
    const next=(other?.quantity??0)+(quantity??item.quantity);
    if(next>100)fail("QUANTITY_LIMIT","Maximum quantity per dish is 100",400);
    await tx.cartItem.delete({where:{id:item.id}});
    await tx.cartItem.upsert({where:{cartId_dishId:{cartId:cart.id,dishId:newId}},create:{cartId:cart.id,dishId:newId,quantity:next},update:{quantity:next}});
    const updatedCart = await bump(
  tx,
  cart,
  c,
  dish.restaurant_id
);

return assertCart(p, updatedCart, c);
  });
}
export async function removeItem(userId:string,dishId:string){
  return withUserLock(userId,async tx=>{
    const p=await loadProfile(tx,userId),cart=await loadCart(tx,userId);
    const item=cart.items.find(i=>i.dishId===dishId);
    if(!item)fail("CART_ITEM_NOT_FOUND","Dish is not in your cart",404);
    await tx.cartItem.delete({where:{id:item.id}});
    const updatedCart = await bump(
  tx,
  cart,
  cart.items.length === 1
    ? {}
    : mergeConstraints(cart.constraints),
  cart.items.length === 1
    ? null
    : cart.restaurantId
);

return cartSummary(p, updatedCart);
  });
}

export async function clearCart(userId: string) {
  return withUserLock(userId, async tx => {
    const p = await loadProfile(tx, userId);
    const cart = await loadCart(tx, userId);

    const updatedCart = await tx.cart.update({
      where: {
        id: cart.id
      },
      data: {
        items: {
          deleteMany: {}
        },
        restaurantId: null,
        constraints: {} as Prisma.InputJsonObject,
        version: {
          increment: 1
        }
      },
      include: cartInclude
    });

    return cartSummary(p, updatedCart);
  });
}