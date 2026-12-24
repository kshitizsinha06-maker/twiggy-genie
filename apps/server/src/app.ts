import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { z, ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { config } from "./config";
import { prisma } from "./db";
import { issueToken, requireAuth } from "./auth";
import { hashPassword, verifyPassword } from "./password";
import { evalProfileSchema, makeEvalProfile, profilePatchSchema, profileSchema } from "./profile";

import {genieRouter} from "./genie/routes";
import type {Model} from "./genie/model";
import {mcpRouter} from "./mcp/routes";
import {commerceRouter} from "./commerce/routes";
import {CommerceError} from "./commerce/errors";
import {withUserLock} from "./commerce/database";

const emailSchema = z.string().trim().email().max(254).toLowerCase();
const passwordSchema = z.string().min(8).max(128);
const registerSchema = z.object({email:emailSchema,password:passwordSchema,profile:profileSchema}).strict();
const loginSchema = z.object({email:emailSchema,password:z.string().min(1).max(128)}).strict();

const userSelect = {
  id:true, email:true, isEval:true, createdAt:true, profile:true
} satisfies Prisma.UserSelect;

export function createApp(model?:Model) {
  const app = express();
  app.disable("x-powered-by");
  if (config.TRUST_PROXY_HOPS > 0) app.set("trust proxy", config.TRUST_PROXY_HOPS);
  app.use(helmet());
  app.use("/mcp", mcpRouter());
  app.use(cors({origin:config.WEB_ORIGIN,allowedHeaders:["Content-Type","Authorization"]}));
  app.use(express.json({limit:"32kb"}));

  // Separate limits: evaluator can run 40 intents and retries.
  const authLimiter = rateLimit({windowMs:15*60_000,limit:25,standardHeaders:"draft-7",legacyHeaders:false});
  const evalLimiter = rateLimit({windowMs:15*60_000,limit:120,standardHeaders:"draft-7",legacyHeaders:false});

  app.get("/health", async (_req,res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({status:"ok"});
  });

  app.post("/api/auth/signup", authLimiter, async (req,res) => {
    const input = registerSchema.parse(req.body);
    // Nested writes are atomic: the user, profile and empty cart are created together.
    const user = await prisma.user.create({
      data:{email:input.email,passwordHash:await hashPassword(input.password),
        profile:{create:input.profile},cart:{create:{}}},
      select:userSelect
    });
    res.status(201).json({token:issueToken(user.id),user});
  });

  app.post("/api/auth/login", authLimiter, async (req,res) => {
    const input = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({where:{email:input.email},include:{profile:true}});
    if (!(await verifyPassword(input.password,user?.passwordHash)) || !user || user.isEval) {
      res.status(401).json({error:{code:"INVALID_CREDENTIALS",message:"Invalid email or password"}});
      return;
    }
    const { passwordHash: _secret, ...safeUser } = user;
    res.json({token:issueToken(user.id),user:safeUser});
  });

  app.get("/api/profile", requireAuth, async (_req,res) => {
    const profile = await prisma.profile.findUniqueOrThrow({where:{userId:res.locals.auth.id}});
    res.json(profile);
  });

  app.patch("/api/profile", requireAuth, async (req,res) => {
    const patch = profilePatchSchema.parse(req.body);
    const userId: string = res.locals.auth.id;
    // Invalidate outstanding previews when profile changes.
    const profile = await withUserLock(userId, async tx => {
      const result = await tx.profile.update({where:{userId},data:patch});
      await tx.cart.updateMany({where:{userId},data:{version:{increment:1}}});
      return result;
    });
    // Commerce validates the updated profile again on cart writes and checkout.
    res.json(profile);
  });

  app.post("/api/eval/token", evalLimiter, async (req,res) => {
    if (!config.ENABLE_EVAL_TOKEN) {
      res.status(404).json({error:{code:"NOT_FOUND",message:"Endpoint disabled"}});
      return;
    }
    const input = evalProfileSchema.parse(req.body);
    const user = await prisma.user.create({
      data:{isEval:true,profile:{create:makeEvalProfile(input)},cart:{create:{}}},
      select:{id:true}
    });
    res.json({token:issueToken(user.id,true)});
  });

  app.use("/api/genie", genieRouter(model));
  app.use("/api", commerceRouter());
  app.use((_req,res) => {res.status(404).json({error:{code:"NOT_FOUND",message:"Route not found"}})});
  const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof CommerceError) {
      res.status(err.status).json({error:{code:err.code,message:err.message,details:err.details}});
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({error:{code:"VALIDATION_ERROR",message:"Invalid request",details:err.issues.map(i=>({path:i.path,message:i.message}))}});
      return;
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      res.status(409).json({error:{code:"CONFLICT",message:"Account already exists"}});
      return;
    }
    if (err?.status === 400 || err?.status === 413) {
      res.status(err.status).json({error:{code:"BAD_REQUEST",message:"Invalid or oversized request body"}});
      return;
    }
    // Avoid logging request bodies, tokens or database connection strings.
    console.error("Request failed:",err?.code ?? err?.name ?? "UnknownError");
    res.status(500).json({error:{code:"INTERNAL_ERROR",message:"Something went wrong"}});
  };
  app.use(handleError);
  return app;
}
