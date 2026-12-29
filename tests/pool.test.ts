// A dropped database connection used to stop the whole server. This runs the real driver against a tiny stand-in server
// that speaks just enough of the Postgres protocol to sign in, answer, and hang up.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { isConnectionLoss, openTransaction, surviveDroppedConnections } from "@/lib/pool";

const msg = (type: string, body: Buffer) => { const h = Buffer.alloc(5); h.write(type); h.writeInt32BE(body.length + 4, 1); return Buffer.concat([h, body]); };
const READY = msg("Z", Buffer.from("I"));
const DONE = Buffer.concat([msg("C", Buffer.from("BEGIN\0")), READY]);

let server: Server | undefined, pool: pg.Pool | undefined;
async function start(answer: (socket: Socket, connection: number) => void) {
  const sockets: Socket[] = [];
  server = createServer((s) => {
    const n = sockets.push(s);
    let started = false;
    s.on("error", () => undefined);
    s.on("data", (d) => {
      if (!started) { started = true; s.write(Buffer.concat([msg("R", Buffer.alloc(4)), READY])); return; }
      if (d[0] === 0x51) answer(s, n); // 'Q': a query
    });
  });
  await new Promise<void>((ok) => server!.listen(0, "127.0.0.1", ok));
  pool = new pg.Pool({ host: "127.0.0.1", port: (server!.address() as AddressInfo).port, user: "t", database: "t", ssl: false, max: 5 });
  surviveDroppedConnections(pool);
  return sockets;
}
const settle = () => new Promise((ok) => setTimeout(ok, 50));

afterEach(async () => { await pool?.end().catch(() => undefined); server?.close(); vi.restoreAllMocks(); });

describe("dropped database connections", () => {
  it("losing an idle connection is survived and the next query works", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sockets = await start((s) => s.write(DONE));
    (await openTransaction(pool!, "begin")).release();
    sockets[0].destroy();
    await settle(); // without a listener, the uncaught error fails the run here
    (await openTransaction(pool!, "begin")).release();
    expect(sockets.length).toBe(2);
  });

  it("losing a connection while it's in use is survived", async () => {
    const sockets = await start((s) => s.write(DONE));
    const c = await openTransaction(pool!, "begin");
    sockets[0].destroy();
    await settle();
    await expect(c.query("select 1")).rejects.toThrow();
    c.release();
    (await openTransaction(pool!, "begin")).release();
  });

  it("a dead connection found while opening is swapped for a fresh one", async () => {
    const sockets = await start((s, n) => (n === 1 ? s.destroy() : s.write(DONE)));
    (await openTransaction(pool!, "begin")).release();
    expect(sockets.length).toBe(2);
  });

  it("gives up when the database stays unreachable", async () => {
    await start((s) => s.destroy());
    await expect(openTransaction(pool!, "begin")).rejects.toThrow(/terminated/i);
  });

  it("only retries lost connections, never a rejected query", () => {
    expect(isConnectionLoss(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isConnectionLoss(Object.assign(new Error("That plan is full"), { code: "P0001", severity: "ERROR" }))).toBe(false);
    expect(isConnectionLoss("nope")).toBe(false);
  });
});
