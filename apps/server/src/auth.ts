import jwt from "jsonwebtoken";
import type { RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { config } from "./config";
import { prisma } from "./db";

const issuer = "twiggy";
const audience = "twiggy-commerce";

export function issueToken(userId: string, isEval = false): string {
  return jwt.sign({}, config.JWT_SECRET, {
    algorithm: "HS256", issuer, audience, subject: userId,
    expiresIn: isEval ? "24h" : "1h", jwtid: randomUUID()
  });
}

export const requireAuth: RequestHandler = async (req, res, next) => {
  const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? "");
  if (!match?.[1]) {
    res.setHeader("WWW-Authenticate","Bearer");
    res.status(401).json({error: {code:"UNAUTHORIZED", message:"Bearer token required"}});
    return;
  }
  let userId: string;
  try {
    const claims = jwt.verify(match[1], config.JWT_SECRET, { algorithms: ["HS256"], issuer, audience });
    if (typeof claims === "string" || typeof claims.sub !== "string" || typeof claims.exp !== "number") throw new Error("Invalid claims");
    userId = claims.sub;
  } catch {
    res.setHeader("WWW-Authenticate","Bearer");
    res.status(401).json({error: {code:"UNAUTHORIZED", message:"Invalid or expired token"}});
    return;
  }
  const user = await prisma.user.findUnique({where:{id:userId},select:{id:true,isEval:true}});
  if (!user) {
    res.setHeader("WWW-Authenticate","Bearer");
    res.status(401).json({error:{code:"UNAUTHORIZED",message:"User not found"}});
    return;
  }
  res.locals.auth = user;
  next();
};
