import type { AddressInfo } from "node:net";
import { createSyncServer } from "./app";
import { Store } from "./store";
import { Migration } from "../src/migrations";

/** Runs the sync server the environment describes, its store migrated to the end of `migrations`. */
export function serve(migrations: readonly Migration[]): void {
  const token = process.env.OUTLINE_TOKEN;
  if (!token || token.length < 16) {
    console.error("OUTLINE_TOKEN must be set to a secret of at least 16 characters");
    process.exit(1);
  }

  const store = openStore(process.env.OUTLINE_DB ?? "outline.db", migrations);
  const port = Number(process.env.PORT ?? 8791);
  const host = process.env.HOST ?? "0.0.0.0";
  const origins = (process.env.OUTLINE_ORIGINS ?? "*").split(",").map((origin) => origin.trim());

  const server = createSyncServer({ store, token, origins, appDir: process.env.OUTLINE_APP_DIR || undefined });
  server.listen(port, host, () => {
    const { port: listeningPort } = server.address() as AddressInfo;
    console.log(`outline sync server on ${host}:${listeningPort}, seq ${store.latestSeq()}`);
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      server.close(() => store.close());
      server.closeAllConnections();
    });
  }
}

function openStore(path: string, migrations: readonly Migration[]): Store {
  try {
    return new Store(path, migrations);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
