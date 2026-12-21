import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// Built-in memory-hard password hashing, no native addon installation.
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, options, (err, key) => err ? reject(err) : resolve(key));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return `scrypt-v1$${salt.toString("hex")}$${hash.toString("hex")}`;
}

// A dummy hash keeps the expensive computation even for missing users.
const dummy = `scrypt-v1$${"00".repeat(16)}$${"00".repeat(64)}`;
export async function verifyPassword(password: string, encoded: string | null | undefined): Promise<boolean> {
  const [algorithm, saltHex, hashHex] = (encoded ?? dummy).split("$");
  if (algorithm !== "scrypt-v1" || !saltHex || !hashHex ||
      !/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{128}$/.test(hashHex)) return false;
  const hash = await derive(password, Buffer.from(saltHex, "hex"));
  return timingSafeEqual(hash, Buffer.from(hashHex, "hex")) && Boolean(encoded);
}
