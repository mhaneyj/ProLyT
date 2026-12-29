// Connections to production Postgres. Kept apart from db.ts so it can be tested against a real server.
import type { Pool, PoolClient } from "pg";

/**
 * The database closes connections that sit idle (and servers get frozen between requests). The driver reports that as an
 * 'error' event, and Node stops the whole process when nobody listens for one. The pool already replaces a dead
 * connection by itself, so all that's needed is to listen, both while a connection is idle and while it's in use.
 */
export function surviveDroppedConnections(p: Pool): Pool {
  p.on("connect", (client) => { client.on("error", () => undefined); });
  p.on("error", (e) => console.warn("[db] A connection was dropped and will be replaced:", e.message));
  return p;
}

/** The connection itself failed, as opposed to Postgres rejecting the SQL (those errors carry a SQLSTATE `severity`). */
export function isConnectionLoss(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const { code, severity } = e as Error & { code?: string; severity?: string };
  if (severity) return code === "57P01"; // the server closed this connection on purpose
  return code === "ECONNRESET" || code === "EPIPE" || /Connection terminated|not queryable|connection error/i.test(e.message);
}

/**
 * Takes a connection and runs the opening statement of a transaction on it. If the pooled connection turns out to be dead,
 * drops it and tries another. Safe to repeat: nothing has been read or written yet.
 */
export async function openTransaction(p: Pool, opening: string): Promise<PoolClient> {
  for (let left = p.options.max ?? 5; ; left--) {
    const client = await p.connect();
    try {
      await client.query(opening);
      return client;
    } catch (e) {
      client.release(e instanceof Error ? e : true);
      if (left <= 0 || !isConnectionLoss(e)) throw e;
    }
  }
}
