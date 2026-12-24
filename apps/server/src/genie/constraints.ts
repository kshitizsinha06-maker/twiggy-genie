import {type Constraints,constraintsSchema} from "../commerce/schemas";
import {mergeConstraints} from "../commerce/guardrails";
import type {Data} from "./mcp-client";

// Conservative extraction from actual user text, independent of model tool arguments.
// This covers common English phrases; arbitrary language still needs model interpretation.
export function explicitConstraints(message:string):Constraints{
  const s=message.toLowerCase(), c:Constraints={};
  const budget=s.match(/(?:under|below|within|at most|up to|max(?:imum)?(?: of)?|budget(?: of| is)?)[ \t]*(?:₹|rs\.?|inr)?\s*(\d{1,6})(?!\d)(?!\s*(?:min|hour))/i);
  if(budget){const n=Number(budget[1]);if(n>0&&n<=100000)c.max_total=n;}
  const eta=s.match(/(?:within|under|in|arriv\w* in|at most|up to)\s*(\d{1,3})\s*(?:minutes?|mins?)/);
  if(eta&&Number(eta[1])>=1&&Number(eta[1])<=300)c.max_eta=Number(eta[1]);
  if(/\bjain\b/.test(s))c.diet="jain";
  else if(/\beggetarian\b/.test(s))c.diet="eggetarian";
  else if(!/\bnon[- ]?veg(?:etarian)?\b/.test(s)&&/\b(?:veg|vegetarian)\b/.test(s))c.diet="veg";
  const allergens:Record<string,NonNullable<Constraints["allergens"]>[number]>={peanuts:"peanut",peanut:"peanut",groundnuts:"peanut",groundnut:"peanut",dairy:"dairy",milk:"dairy",eggs:"egg",egg:"egg",gluten:"gluten",shellfish:"shellfish",soy:"soy","tree nuts":"tree_nut","tree nut":"tree_nut"};
  const found=new Set<NonNullable<Constraints["allergens"]>[number]>();
  for(const [label,normalized] of Object.entries(allergens)){
    if(new RegExp(`\\b(?:no|without|avoid|allergic to|allergy to)\\s+(?:any\\s+)?${label}\\b|\\b${label}[- ]free\\b`).test(s))found.add(normalized);
  }
  if(found.size)c.allergens=[...found];
  if(/\b(?:less spicy|not spicy|mild|no spice)\b/.test(s))c.max_spice=2;
  else if(/\b(?:very spicy|spicy|extra spicy)\b/.test(s))c.min_spice=4;
  return c;
}
export function mergeUserConstraints(previous:Constraints,next:Constraints):Constraints{
  // A user can explicitly change spice preference in a later turn.
  const base={...previous};
  if(next.min_spice!==undefined||next.max_spice!==undefined){delete base.min_spice;delete base.max_spice;}
  return mergeConstraints(base,next);
}
export function constrainArgs(name:string,args:Data,required:Constraints):Data{
  if(name==="search_restaurants"||name==="get_menu"){
    const fields=Object.keys(constraintsSchema.shape);
    const candidate=Object.fromEntries(Object.entries(args).filter(([k])=>fields.includes(k)));
    return {...args,...mergeConstraints(candidate,required),limit:Math.min(typeof args.limit==="number"?args.limit:5,5)};
  }
  if(["add_to_cart","update_cart_item","replace_cart_item","preview_order"].includes(name)){
    return {...args,constraints:mergeConstraints(args.constraints,required)};
  }
  return args;
}
