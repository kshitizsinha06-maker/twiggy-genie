import type {Dish,Restaurant,Profile} from "@prisma/client";
import {prisma} from "../db";
import {loadProfile} from "./database";
import {deliveryEstimate} from "./eta";
import {dishViolation,mergeConstraints} from "./guardrails";
import {type SearchInput} from "./schemas";
import {fail} from "./errors";

export function publicRestaurant(r:Restaurant){
  // Raw descriptions are deliberately NEVER returned by commerce.
  return {id:r.id,restaurant_id:r.id,name:r.name,city:r.city,cuisine:r.cuisine,rating:r.rating,is_open:r.is_open,open_hours:r.open_hours,price_band:r.price_band};
}
export function publicDish(d:Dish,r:Restaurant,p:Profile){
  return {id:d.id,dish_id:d.id,restaurant_id:r.id,name:d.name,veg_type:d.veg_type,jain_friendly:d.jain_friendly,
    spice_level:d.spice_level,allergens:[...new Set([...d.allergens,...(d.veg_type==="egg"?["egg"]:[])])].sort(),
    price:d.price,prep_minutes:d.prep_minutes,rating:d.rating,...deliveryEstimate(p,r,d.prep_minutes)};
}
function match(text:string,query?:string){return !query||text.toLowerCase().includes(query.toLowerCase());}
export async function searchRestaurants(userId:string,input:SearchInput){
  const p=await loadProfile(prisma,userId);
  if(input.city&&input.city!==p.city)fail("CITY_MISMATCH","Update your delivery profile to search another city",400);
  const c=mergeConstraints({}, {diet:input.diet,allergens:input.allergens,max_total:input.max_total,max_eta:input.max_eta,min_spice:input.min_spice,max_spice:input.max_spice});
  const restaurants=await prisma.restaurant.findMany({where:{city:p.city,is_open:true},include:{dishes:true}});
  const results=restaurants.filter(r=>match(r.cuisine,input.cuisine)&&match(r.name,input.restaurant_name))
    .map(r=>{
      const dishes=r.dishes.filter(d=>match(d.name,input.dish_name)&&!dishViolation(p,d,r,c)&&
        (input.max_price===undefined||d.price<=input.max_price)&&
        (input.min_rating===undefined||(r.rating>=input.min_rating&&d.rating>=input.min_rating)))
        .map(d=>publicDish(d,r,p)).sort((a,b)=>a.eta_minutes-b.eta_minutes||b.rating-a.rating||a.price-b.price||a.id.localeCompare(b.id));
      return {...publicRestaurant(r),matching_dish_count:dishes.length,matching_dishes:dishes.slice(0,10),min_eta_minutes:dishes[0]?.eta_minutes??0};
    }).filter(r=>r.matching_dish_count>0)
    .sort((a,b)=>a.min_eta_minutes-b.min_eta_minutes||b.rating-a.rating||a.id.localeCompare(b.id));
  return {city:p.city,restaurants:results.slice(0,input.limit),total_matches:results.length,allergen_notice:"Based on listed allergens only; kitchen cross-contact is not verified."};
}
export async function getMenu(userId:string,id:string,input:SearchInput){
  const p=await loadProfile(prisma,userId);
  if(input.city&&input.city!==p.city)fail("CITY_MISMATCH","Update your delivery profile to search another city",400);
  const r=await prisma.restaurant.findUnique({where:{id},include:{dishes:true}});
  if(!r||r.city!==p.city)fail("RESTAURANT_NOT_FOUND","Restaurant not found in your city",404);
  const c=mergeConstraints({}, {diet:input.diet,allergens:input.allergens,max_total:input.max_total,max_eta:input.max_eta,min_spice:input.min_spice,max_spice:input.max_spice});
  const dishes=r.dishes.filter(d=>match(r.cuisine,input.cuisine)&&match(r.name,input.restaurant_name)&&!dishViolation(p,d,r,c)&&match(d.name,input.dish_name)&&
    (input.max_price===undefined||d.price<=input.max_price)&&
    (input.min_rating===undefined||(r.rating>=input.min_rating&&d.rating>=input.min_rating)))
    .map(d=>publicDish(d,r,p)).sort((a,b)=>a.eta_minutes-b.eta_minutes||b.rating-a.rating||a.id.localeCompare(b.id));
  return {restaurant:publicRestaurant(r),dishes:dishes.slice(0,input.limit),total_matches:dishes.length,allergen_notice:"Based on listed allergens only; kitchen cross-contact is not verified."};
}
