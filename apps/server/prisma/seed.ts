import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { cities, allergenLabels } from "../src/profile";

const prisma = new PrismaClient();
const restaurantSchema = z.object({
  id:z.string().regex(/^R\d{3}$/),name:z.string().min(1),
  city:z.string().refine(v => (cities as string[]).includes(v)),cuisine:z.string(),
  description:z.string(),lat:z.number().finite().min(-90).max(90),lng:z.number().finite().min(-180).max(180),
  rating:z.number().min(0).max(5),open_hours:z.string(),is_open:z.boolean(),price_band:z.number().int().min(1).max(4)
}).strict();
const dishSchema = z.object({
  id:z.string().regex(/^D\d{4}$/),restaurant_id:z.string(),name:z.string().min(1),
  veg_type:z.enum(["veg","egg","nonveg"]),jain_friendly:z.boolean(),
  spice_level:z.number().int().min(0).max(5),allergens:z.array(z.enum(allergenLabels)),
  price:z.number().int().min(0),prep_minutes:z.number().int().positive(),rating:z.number().min(0).max(5)
}).strict();

async function main() {
  const dataDir = resolve(__dirname,"../../../data");
  const restaurants = z.array(restaurantSchema).length(120).parse(JSON.parse(await readFile(resolve(dataDir,"restaurants.json"),"utf8")));
  const dishes = z.array(dishSchema).length(3000).parse(JSON.parse(await readFile(resolve(dataDir,"dishes.json"),"utf8")));
  const restaurantIds = new Set(restaurants.map(r=>r.id));
  const dishIds = new Set(dishes.map(d=>d.id));
  if (restaurantIds.size !== 120 || dishIds.size !== 3000) throw new Error("Duplicate dataset IDs");
  if (dishes.some(d=>!restaurantIds.has(d.restaurant_id))) throw new Error("Orphan menu item");
  for (const r of restaurants) {
    if (dishes.filter(d=>d.restaurant_id===r.id).length!==25) throw new Error(`Unexpected item count for ${r.id}`);
  }
  const counts = await prisma.$transaction(async tx => {
    // Idempotent: preserve original IDs and avoid overwriting operational state.
    await tx.restaurant.createMany({data:restaurants,skipDuplicates:true});
    for (let i=0;i<dishes.length;i+=500) await tx.dish.createMany({data:dishes.slice(i,i+500),skipDuplicates:true});
    return {
      restaurants:await tx.restaurant.count({where:{id:{in:[...restaurantIds]}}}),
      dishes:await tx.dish.count({where:{id:{in:[...dishIds]}}}),
    };
  },{timeout:30_000});
  console.log(`Seed complete: ${counts.restaurants} restaurants, ${counts.dishes} dishes.`);
}
main().catch(err=>{console.error("Seeding failed:",err);process.exitCode=1;}).finally(()=>prisma.$disconnect());
