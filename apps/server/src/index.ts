import { config } from "./config";
import { createApp } from "./app";
import {startSimulator} from "./commerce/simulator";
import { prisma } from "./db";

async function main() {
  await prisma.$connect();
  const server = createApp().listen(config.PORT, () => console.log(`Twiggy API listening on http://localhost:${config.PORT}`));
  const stopSimulator = startSimulator();
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    stopSimulator();
    server.close(() => { void prisma.$disconnect().finally(() => process.exit(0)); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGINT",shutdown);
  process.on("SIGTERM",shutdown);
}
main().catch(async err => {
  console.error("Server startup failed:",err?.code ?? err?.name ?? "UnknownError");
  await prisma.$disconnect();
  process.exit(1);
});
