
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { fail } from "./errors";

export type Tx = Prisma.TransactionClient;

// All cart/profile/checkout mutations take the same
// per-user row lock, including across processes.
export async function withUserLock<T>(
  userId: string,
  fn: (tx: Tx) => Promise<T>
): Promise<T> {
  const started = performance.now();

  try {
    return await prisma.$transaction(
      async tx => {
        const entered = performance.now();

        console.log(
          `[Perf DB] Transaction acquisition: ${
            Math.round(entered - started)
          }ms`
        );

        const lockStarted = performance.now();

        const user = await tx.$queryRaw<
          { id: string }[]
        >`
          SELECT id FROM "User"
          WHERE id = ${userId}
          FOR UPDATE
        `;

        console.log(
          `[Perf DB] User lock query: ${
            Math.round(
              performance.now() - lockStarted
            )
          }ms`
        );

        if (!user.length) {
          fail(
            "UNAUTHORIZED",
            "User not found",
            401
          );
        }

        const operationStarted = performance.now();

        try {
          return await fn(tx);
        } finally {
          console.log(
            `[Perf DB] Transaction operation: ${
              Math.round(
                performance.now() - operationStarted
              )
            }ms`
          );
        }
      },
      {
        maxWait: 10000,
        timeout: 45000
      }
    );
  } finally {
    console.log(
      `[Perf DB] Total transaction: ${
        Math.round(performance.now() - started)
      }ms`
    );
  }
}

export async function loadProfile(
  db: Tx,
  userId: string
) {
  const p = await db.profile.findUnique({
    where: { userId }
  });

  if (!p) {
    fail(
      "PROFILE_REQUIRED",
      "Complete your profile first",
      409
    );
  }

  return p;
}