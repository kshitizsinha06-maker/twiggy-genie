import {Router} from "express";
import {requireAuth} from "../auth";
import {querySearchSchema,restaurantId,dishId,uuid,addSchema,quantitySchema,replaceSchema,previewSchema,placeSchema,approveSchema} from "./schemas";
import {searchRestaurants,getMenu} from "./restaurants";
import {addToCart,viewCart,changeQuantity,removeItem,clearCart,replaceItem} from "./cart";
import {previewOrder,placeOrder,approveExtra,trackOrder,cancelOrder} from "./orders";

export function commerceRouter(){
  const r=Router();
  r.get("/restaurants",requireAuth,async(req,res)=>{res.json(await searchRestaurants(res.locals.auth.id,querySearchSchema.parse(req.query)));});
  r.get("/restaurants/:id/menu",requireAuth,async(req,res)=>{res.json(await getMenu(res.locals.auth.id,restaurantId.parse(req.params.id),querySearchSchema.parse({limit:50,...req.query})));});
  r.get("/cart",requireAuth,async(_req,res)=>{res.json(await viewCart(res.locals.auth.id));});
  r.post("/cart/items",requireAuth,async(req,res)=>{const x=addSchema.parse(req.body);res.json(await addToCart(res.locals.auth.id,x.dish_id,x.quantity,x.constraints));});
  r.patch("/cart/items/:id",requireAuth,async(req,res)=>{const x=quantitySchema.parse(req.body);res.json(await changeQuantity(res.locals.auth.id,dishId.parse(req.params.id),x.quantity,x.constraints));});
  r.post("/cart/items/:id/replace",requireAuth,async(req,res)=>{const x=replaceSchema.parse(req.body);res.json(await replaceItem(res.locals.auth.id,dishId.parse(req.params.id),x.dish_id,x.quantity,x.constraints));});
  r.delete("/cart/items/:id",requireAuth,async(req,res)=>{res.json(await removeItem(res.locals.auth.id,dishId.parse(req.params.id)));});
  r.delete("/cart",requireAuth,async(_req,res)=>{res.json(await clearCart(res.locals.auth.id));});
  r.post("/orders/preview",requireAuth,async(req,res)=>{const x=previewSchema.parse(req.body??{});res.json(await previewOrder(res.locals.auth.id,x.constraints));});
  r.post("/orders/approve",requireAuth,async(req,res)=>{const x=approveSchema.parse(req.body);res.json(await approveExtra(res.locals.auth.id,x.confirmation_id));});
  r.post("/orders",requireAuth,async(req,res)=>{
    const x=placeSchema.parse(req.body),result=await placeOrder(res.locals.auth.id,x.confirmation_id);
    if(result.kind==="approval_required"){
      res.status(409).json({error:{code:"ADDITIONAL_APPROVAL_REQUIRED",message:"Please explicitly approve this total again before ordering",details:result}});return;
    }
    res.status(201).json(result.order);
  });
  r.get("/orders/:id",requireAuth,async(req,res)=>{res.json(await trackOrder(res.locals.auth.id,uuid.parse(req.params.id)));});
  r.post("/orders/:id/cancel",requireAuth,async(req,res)=>{res.json(await cancelOrder(res.locals.auth.id,uuid.parse(req.params.id)));});
  return r;
}
