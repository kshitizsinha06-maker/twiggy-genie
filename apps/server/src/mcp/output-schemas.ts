import {z} from "zod";

// Explicit JSON schemas prevent accidental exposure of internal DB fields.
const diet=z.enum(["veg","jain","eggetarian","nonveg"]);
const vegType=z.enum(["veg","egg","nonveg"]);
const status=z.enum(["PLACED","ACCEPTED","PREPARING","OUT_FOR_DELIVERY","DELIVERED","CANCELLED"]);
const money=z.number().int().nonnegative();
const uuid=z.string().uuid();
const timestamp=z.string().datetime();
export const dishOutput=z.object({
  id:z.string(),dish_id:z.string(),restaurant_id:z.string(),name:z.string(),
  veg_type:vegType,jain_friendly:z.boolean(),spice_level:z.number().int().min(0).max(5),
  allergens:z.array(z.string()),price:money,prep_minutes:z.number().int(),
  rating:z.number(),distance_km:z.number(),travel_minutes:z.number().int(),eta_minutes:z.number().int()
}).strict();
export const restaurantOutput=z.object({
  id:z.string(),restaurant_id:z.string(),name:z.string(),city:z.string(),
  cuisine:z.string(),rating:z.number(),is_open:z.boolean(),open_hours:z.string(),price_band:z.number().int()
}).strict();
export const searchOutput=z.object({
  city:z.string(),
  restaurants:z.array(restaurantOutput.extend({
    matching_dish_count:z.number().int(),matching_dishes:z.array(dishOutput),min_eta_minutes:z.number().int()
  })),
  total_matches:z.number().int(),allergen_notice:z.string()
}).strict();
export const menuOutput=z.object({
  restaurant:restaurantOutput,dishes:z.array(dishOutput),total_matches:z.number().int(),allergen_notice:z.string()
}).strict();
const constraintsOutput=z.object({
  diet:diet.optional(),allergens:z.array(z.string()).optional(),max_total:money.optional(),
  max_eta:z.number().int().optional(),min_spice:z.number().int().optional(),max_spice:z.number().int().optional()
}).strict();
const violationOutput=z.object({dish_id:z.string(),code:z.string(),message:z.string(),
  details:z.object({allergens:z.array(z.string())}).optional()}).strict();
export const cartOutput=z.object({
  cart_id:uuid,version:z.number().int(),restaurant:restaurantOutput.nullable(),
  items:z.array(dishOutput.extend({cart_item_id:uuid,quantity:z.number().int(),line_total:money})),
  subtotal:money,delivery_fee:money,total:money,eta_minutes:z.number().int(),currency:z.literal("INR"),
  constraints:constraintsOutput,default_budget:money,approval_reasons:z.array(z.string()),
  requires_additional_approval:z.boolean(),violations:z.array(violationOutput),allergen_notice:z.string()
}).strict();
export const previewOutput=cartOutput.extend({
  confirmation_id:uuid,expires_at:timestamp,confirmation_required:z.literal(true)
}).strict();
export const orderOutput=z.object({
  id:uuid,order_id:uuid,restaurant_id:z.string(),restaurantId:z.string(),status,total:money,
  eta_minutes:z.number().int(),etaMinutes:z.number().int(),currency:z.literal("INR"),
  created_at:timestamp,updated_at:timestamp,cancelled_at:timestamp.nullable(),
  items:z.array(z.object({dish_id:z.string(),name:z.string(),unit_price:money,quantity:z.number().int(),
    diet:vegType,allergens:z.array(z.string()),jain_friendly:z.boolean()}).strict())
}).strict();
