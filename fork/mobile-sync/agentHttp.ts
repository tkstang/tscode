// oxlint-disable effecttsgo/node-builtin-import -- The standalone service uses node:http.
import type * as NodeHttp from "node:http";
import { createMcpHandler, Server } from "@modelcontextprotocol/server";
import { definitions, dispatch, kept, type AgentDocuments } from "./arrangement.ts";

const instructions = `Only arrange threads when the user asks. One service covers all computers. The environmentId in environmentId:threadId selects the computer. Read saved choices here and verify live facts with T3's thread tools. Never infer visibility from a saved choice. Retry an unanswered write with identical arguments, including requestKey. Receipts last for the latest ${kept} agent writes per document. If unsure, inspect the arrangement before acting.`;

export function agentHttp(documents: AgentDocuments, tokens: readonly string[]) {
  const unsafe = (value: unknown) => {
    const text = JSON.stringify(value);
    return (
      tokens.some((token) => text.includes(token)) || /Bearer |\bsk-[a-zA-Z0-9_-]{20,}/i.test(text)
    );
  };
  const handler = createMcpHandler(
    () => {
      const server = new Server(
        { name: "tscode-arrangement", version: "1.0.0" },
        { capabilities: { tools: {} }, instructions },
      );
      server.setRequestHandler("tools/list", () => ({ tools: definitions }));
      server.setRequestHandler("tools/call", ({ params }) =>
        server.projectCallToolResult(
          dispatch(
            documents,
            params.name,
            params.arguments ?? {},
            params._meta?.["tscode.app/caller"],
            unsafe,
          ),
          undefined,
        ),
      );
      return server;
    },
    { legacy: "stateless", maxRequestBodySize: 16384, maxSubscriptions: 0 },
  );
  let active = 0;
  return async (
    req: NodeHttp.IncomingMessage,
    res: NodeHttp.ServerResponse,
    authorized: () => boolean,
  ) => {
    const end = (code: number) => {
      res.writeHead(code);
      res.end();
    };
    res.setHeader("Referrer-Policy", "no-referrer");
    const host = req.headers.host;
    if (
      host !== "127.0.0.1:" + req.socket.localPort &&
      host !== "localhost:" + req.socket.localPort
    )
      return end(400);
    if (req.headers.origin !== undefined) return end(403);
    if (req.method !== "POST") return end(405);
    if (!authorized()) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="arrangement"');
      return end(401);
    }
    if (active >= 16) return end(429);
    active++;
    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value && (key === "accept" || key === "content-type" || key.startsWith("mcp-")))
          headers.set(key, String(value));
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > 16384) return end(413);
        chunks.push(chunk);
      }
      const request = new Request("http://" + host + "/mcp", {
        method: "POST",
        headers,
        body: Buffer.concat(chunks),
      });
      const response = await handler.fetch(request);
      const body = Buffer.from(await response.arrayBuffer());
      if (unsafe(body.toString())) return end(400);
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.writeHead(response.status);
      res.end(body);
    } catch {
      end(500);
    } finally {
      active--;
    }
  };
}
