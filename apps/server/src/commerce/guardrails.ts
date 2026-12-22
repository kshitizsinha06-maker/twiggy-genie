import type {Dish,Profile,Restaurant,Diet} from "@prisma/client";
import {constraintsSchema,type Constraints} from "./schemas";
import {fail} from "./errors";
import {deliveryEstimate} from "./eta";

const rank:Record<Diet,number>={jain:0,veg:1,eggetarian:2,nonveg:3};
export function strictDiet(a:Diet,b:Diet):Diet {return rank[a]<=rank[b]?a:b;}
export function dietAllows(dish:Pick<Dish,"veg_type"|"jain_friendly">,diet:Diet) {
  switch(diet){
    case "jain":return dish.veg_type==="veg"&&dish.jain_friendly;
    case "veg":return dish.veg_type==="veg";
    case "eggetarian":return dish.veg_type!=="nonveg";
    case "nonveg":return true;
  }
}
const min=(a:number|undefined,b:number|undefined)=>a===undefined?b:b===undefined?a:Math.min(a,b);
const max=(a:number|undefined,b:number|undefined)=>a===undefined?b:b===undefined?a:Math.max(a,b);
export function mergeConstraints(previous:unknown,extra?:Constraints):Constraints {
  const a=constraintsSchema.parse(previous??{}),b=extra??{};
  const diet=a.diet&&b.diet?strictDiet(a.diet,b.diet):a.diet??b.diet;
  const result=constraintsSchema.parse({
    ...(diet?{diet}:{}),
    allergens:[...new Set([...(a.allergens??[]),...(b.allergens??[])])].sort(),
    max_total:min(a.max_total,b.max_total),max_eta:min(a.max_eta,b.max_eta),
    min_spice:max(a.min_spice,b.min_spice),max_spice:min(a.max_spice,b.max_spice)
  });
  if(result.min_spice!==undefined&&result.max_spice!==undefined&&result.min_spice>result.max_spice)
    fail("CONFLICTING_CONSTRAINTS","Spice limits conflict; clear or restart the cart.",400);
  // Strip undefined values before JSON storage or hashing.
  return JSON.parse(JSON.stringify(result)) as Constraints;
}
export function dishViolation(profile:Profile,dish:Dish,restaurant:Restaurant,c:Constraints) {
  if(!restaurant.is_open)return {code:"RESTAURANT_CLOSED",message:"Restaurant is closed"};
  if(restaurant.city!==profile.city)return {code:"CITY_MISMATCH",message:"Restaurant is outside your delivery city"};
  const diet=c.diet?strictDiet(profile.diet,c.diet):profile.diet;
  if(!dietAllows(dish,diet))return {code:"DIET_VIOLATION",message:"Dish conflicts with your dietary restrictions"};
  const prohibited=new Set([...profile.allergens,...(c.allergens??[])]);
  // Egg type is itself an egg allergen even if the dataset omitted the tag.
  const listed=dish.veg_type==="egg"?[...dish.allergens,"egg"]:dish.allergens;
  const conflict=listed.filter(a=>prohibited.has(a));
  if(conflict.length)return {code:"ALLERGEN_CONFLICT",message:"Dish contains an excluded allergen",details:{allergens:[...new Set(conflict)]}};
  if(c.min_spice!==undefined&&dish.spice_level<c.min_spice||c.max_spice!==undefined&&dish.spice_level>c.max_spice)
    return {code:"SPICE_LIMIT",message:"Dish does not match the requested spice level"};
  if(c.max_total!==undefined&&dish.price>c.max_total)return {code:"BUDGET_EXCEEDED",message:"Dish exceeds the explicit spending limit"};
  if(c.max_eta!==undefined&&deliveryEstimate(profile,restaurant,dish.prep_minutes).eta_minutes>c.max_eta)
    return {code:"ETA_EXCEEDED",message:"Dish exceeds the requested delivery estimate"};
  return null;
}
export function assertDish(profile:Profile,dish:Dish,restaurant:Restaurant,c:Constraints) {
  const problem=dishViolation(profile,dish,restaurant,c);
  if(problem)fail(problem.code,problem.message,409,problem.details);
}
