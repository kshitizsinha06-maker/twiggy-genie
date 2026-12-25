
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export type Data = Record<string, unknown>;

export interface CommerceClient {
  tools(): Promise<Tool[]>;
  call(
    name: string,
    args?: Data
  ): Promise<{ ok: boolean; data: Data }>;
  close(): Promise<void>;
}

export async function connectCommerce(
  port: number,
  authorization: string
): Promise<CommerceClient> {
  const client = new Client({
    name: "twiggy-genie",
    version: "1.0.0"
  });

  const transport = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${port}/mcp`),
    {
      requestInit: {
        headers: {
          Authorization: authorization
        }
      }
    }
  );

  const started = performance.now();

  try {
    await client.connect(transport);
  } catch (error) {
    await transport.close().catch(() => {});
    throw error;
  }

  console.log(
    `[Perf] MCP connect: ${Math.round(
      performance.now() - started
    )}ms`
  );

  let cachedTools: Tool[] | undefined;

  return {
    async tools() {
      if (cachedTools) return cachedTools;

      const started = performance.now();

      cachedTools = (await client.listTools()).tools;

      console.log(
        `[Perf] MCP discovery: ${Math.round(
          performance.now() - started
        )}ms`
      );

      return cachedTools;
    },

    async call(name, args = {}) {
      const started = performance.now();

      try {
        const r = await client.callTool(
          { name, arguments: args },
          undefined,
          { timeout: 30_000 }
        );

        if (
          r.structuredContent &&
          typeof r.structuredContent === "object"
        ) {
          return {
            ok: !r.isError,
            data: r.structuredContent as Data
          };
        }

        const content = Array.isArray(r.content)
          ? r.content.find(c => c.type === "text")
          : undefined;

        if (content?.type === "text") {
          try {
            return {
              ok: !r.isError,
              data: JSON.parse(content.text) as Data
            };
          } catch {
            // Fall through to a stable error response.
          }
        }

        return {
          ok: false,
          data: {
            error: {
              code: "MCP_ERROR",
              message: "Tool did not return readable data"
            }
          }
        };
      } finally {
        console.log(
          `[Perf] MCP ${name}: ${Math.round(
            performance.now() - started
          )}ms`
        );
      }
    },

    close: async () => {
      await client.close().catch(() => {});
    }
  };
}

export function lazyCommerce(
  port: number,
  authorization: string
): CommerceClient {
  let connection: Promise<CommerceClient> | undefined;

  function getClient() {
    if (!connection) {
      connection = connectCommerce(port, authorization);
    }

    return connection;
  }

  return {
    async tools() {
      return (await getClient()).tools();
    },

    async call(name, args = {}) {
      return (await getClient()).call(name, args);
    },

    async close() {
      if (connection) {
        const client = await connection.catch(
          () => undefined
        );

        await client?.close();
      }
    }
  };
}