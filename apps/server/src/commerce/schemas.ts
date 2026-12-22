import {z} from "zod";
import {allergenSchema,citySchema,dietSchema} from "../profile";

const money = z.number().int().min(1).max(100000);
const spice = z.number().int().min(0).max(5);
const extraAllergens = z.array(allergenSchema).max(30).transform(a=>[...new Set(a)].sort());
export const constraintsSchema = z.object({
  diet:dietSchema.optional(), allergens:extraAllergens.optional(),
  max_total:money.optional(), max_eta:z.number().int().min(1).max(300).optional(),
  min_spice:spice.optional(), max_spice:spice.optional()
}).strict();
export type Constraints=z.infer<typeof constraintsSchema>;
export const searchSchema=constraintsSchema.extend({
  city:citySchema.optional(), cuisine:z.string().trim().min(1).max(80).optional(),
  restaurant_name:z.string().trim().min(1).max(100).optional(),
  dish_name:z.string().trim().min(1).max(100).optional(),
  max_price:money.optional(), min_rating:z.number().min(0).max(5).optional(),
  limit:z.number().int().min(1).max(50).default(20)
}).strict();
export type SearchInput=z.infer<typeof searchSchema>;
export const restaurantId=z.string().regex(/^R\d{3}$/);
export const dishId=z.string().regex(/^D\d{4}$/);
export const uuid=z.string().uuid();
export const addSchema=z.object({
  dish_id:dishId, quantity:z.number().int().min(1).max(100).default(1),
  constraints:constraintsSchema.optional()
}).strict();
export const quantitySchema=z.object({
  quantity:z.number().int().min(1).max(100),constraints:constraintsSchema.optional()
}).strict();
export const replaceSchema=z.object({
  dish_id:dishId,quantity:z.number().int().min(1).max(100).optional(),
  constraints:constraintsSchema.optional()
}).strict();
export const previewSchema=z.object({constraints:constraintsSchema.optional()}).strict();
export const placeSchema=z.object({confirmation_id:uuid}).strict();
export const approveSchema=placeSchema.extend({acknowledge:z.literal(true)}).strict();
export const querySearchSchema=searchSchema.extend({
  max_total:z.coerce.number().int().min(1).max(100000).optional(),
  max_price:z.coerce.number().int().min(1).max(100000).optional(),
  max_eta:z.coerce.number().int().min(1).max(300).optional(),
  min_spice:z.coerce.number().int().min(0).max(5).optional(),
  max_spice:z.coerce.number().int().min(0).max(5).optional(),
  min_rating:z.coerce.number().min(0).max(5).optional(),
  limit:z.coerce.number().int().min(1).max(50).default(20),
  allergens:z.preprocess(v=>typeof v==="string"?v.split(",").filter(Boolean):v,extraAllergens.optional())
}).strict();
