/**
 * Twyne's own Convex functions for Atlas, in memory, with the stand-in for
 * World Labs behind them on a port of its own. A browser test puts `call` in
 * the place of the page's Convex client, so everything between the room and
 * World Labs' documented contract is the real thing.
 */
import { readdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { makeFunctionReference, type FunctionReference } from "convex/server";
import { convexToJson, jsonToConvex, type JSONValue } from "convex/values";
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { Works } from "./works";

export type Kind = "query" | "mutation" | "action";

export interface OpenWorks {
  works: Works;
  call(kind: Kind, name: string, args: JSONValue): Promise<JSONValue>;
  close(): Promise<void>;
}

const CONVEX = join(process.cwd(), "convex");

function modules(): Record<string, () => Promise<unknown>> {
  const found: Record<string, () => Promise<unknown>> = {};
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/(?<!\.d|\.test)\.(ts|js)$/.test(entry.name))
        found[path] = () => import(path);
    }
  };
  walk(CONVEX);
  return found;
}

export async function openWorks(): Promise<OpenWorks> {
  const works = new Works();
  const server = createServer((from, to) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of from) chunks.push(chunk as Buffer);
      const answer = await works.fetch(`${works.origin}${from.url}`, {
        method: from.method,
        headers: Object.entries(from.headers).flatMap(
          ([name, value]): [string, string][] =>
            typeof value === "string" ? [[name, value]] : [],
        ),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      to.writeHead(answer.status, Object.fromEntries(answer.headers));
      to.end(Buffer.from(await answer.arrayBuffer()));
    })();
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  works.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.WORLDLABS_API_URL = `${works.origin}/api/v2`;
  process.env.KEY_SEALING_SECRET ??= "a-made-up-secret-that-seals-only-tests";
  const writer = convexTest(schema, modules()).withIdentity({
    subject: "atlas-writer",
    issuer: "https://twyne.test",
    tokenIdentifier: "https://twyne.test|atlas-writer",
  });
  const run = async (kind: Kind, name: string, args: JSONValue) => {
    const [ref, given] = [
      makeFunctionReference<Kind>(name),
      jsonToConvex(args) as Record<string, never>,
    ];
    if (kind === "query")
      return writer.query(ref as FunctionReference<"query">, given);
    if (kind === "mutation")
      return writer.mutation(ref as FunctionReference<"mutation">, given);
    return writer.action(ref as FunctionReference<"action">, given);
  };
  return {
    works,
    call: async (kind, name, args) =>
      convexToJson((await run(kind, name, args)) ?? null),
    close: () => new Promise((done) => server.close(() => done())),
  };
}
