import { z } from "zod";

// Approximate city centres for synthetic eval profiles only.
export const CITY_CENTRES = {
  Bengaluru: { latitude: 12.9716, longitude: 77.5946 },
  Mumbai: { latitude: 19.076, longitude: 72.8777 },
  Delhi: { latitude: 28.6139, longitude: 77.209 },
  Hyderabad: { latitude: 17.385, longitude: 78.4867 },
  Chennai: { latitude: 13.0827, longitude: 80.2707 },
  Pune: { latitude: 18.5204, longitude: 73.8567 },
} as const;
export const cities = Object.keys(CITY_CENTRES) as (keyof typeof CITY_CENTRES)[];
export const citySchema = z.string().trim().transform((value, ctx) => {
  const city = cities.find(c => c.toLowerCase() === value.toLowerCase());
  if (!city) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Unsupported city" });
    return z.NEVER;
  }
  return city;
});
export const dietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const allergenLabels = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
const synonyms: Record<string, typeof allergenLabels[number]> = {
  peanuts: "peanut", groundnut: "peanut", groundnuts: "peanut",
  eggs: "egg", milk: "dairy", "tree nut": "tree_nut", "tree nuts": "tree_nut",
  tree_nuts: "tree_nut", soybean: "soy", soybeans: "soy", "soya": "soy"
};
export const allergenSchema = z.string().trim().toLowerCase().transform((value, ctx) => {
  const normalized = Object.hasOwn(synonyms, value) ? synonyms[value]! : value;
  const parsed = z.enum(allergenLabels).safeParse(normalized);
  if (!parsed.success) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Unsupported allergen; choose a listed allergen." });
    return z.NEVER;
  }
  return parsed.data;
});
const allergensSchema = z.array(allergenSchema).max(30).transform(a => [...new Set(a)]);
const budgetSchema = z.number().int().min(1).max(100000);
const locationFields = {
  address: z.string().trim().min(5).max(300),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
};
export const profileSchema = z.object({
  city: citySchema, diet: dietSchema,
  allergens: allergensSchema.default([]), budget: budgetSchema.default(500),
  ...locationFields
}).strict();
export const profilePatchSchema = z.object({
  city: citySchema, diet: dietSchema, allergens: allergensSchema, budget: budgetSchema,
  ...locationFields
}).strict().partial().refine(p => Object.keys(p).length > 0, { message: "Provide at least one field" })
  .refine(p => {
    const locationChange = p.city !== undefined || p.latitude !== undefined ||
      p.longitude !== undefined || p.address !== undefined;
    return !locationChange || (p.city !== undefined && p.latitude !== undefined &&
      p.longitude !== undefined && p.address !== undefined);
  }, {message: "When changing location, provide city, address, latitude and longitude together"});
export const evalProfileSchema = z.object({
  city: citySchema, diet: dietSchema,
  allergens: allergensSchema.default([]), budget: budgetSchema.default(500)
}).strict();
export type EvalProfile = z.infer<typeof evalProfileSchema>;
export function makeEvalProfile(p: EvalProfile) {
  return {...p, ...CITY_CENTRES[p.city], address: `Synthetic evaluation address, ${p.city}`};
}
