import { Option, Schema } from "effect";

import { toPlainObject } from "../shared/json-record.js";

const decodeUnknownArray = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));
const decodeString = Schema.decodeUnknownOption(Schema.String);
const decodeTextBlock = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("text"),
    text: Schema.String
  })
);

/**
 * The single MCP transport for GLM's endpoints: session initialization, the
 * protocol-version handshake, JSON-RPC tools/call, SSE/JSON parsing, timeout,
 * and Bearer authentication. The search and reader capabilities share it; only
 * the endpoint and the tool-failure wording differ.
 */
export type McpToolOptions = {
  endpoint: string;
  apiKey: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  /** Wording of the tool-level failure, e.g. "GLM search tool failed." */
  toolFailedMessage: string;
};

function consumeSseEvents(buffer: string, id: number): { message: Record<string, unknown> | undefined; rest: string } {
  let rest = buffer;
  let boundary: RegExpExecArray | null;
  while ((boundary = /\r?\n\r?\n/u.exec(rest))) {
    const event = rest.slice(0, boundary.index);
    rest = rest.slice(boundary.index + boundary[0].length);
    const data = event
      .split(/\r?\n/u)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data) {
      continue;
    }
    const message = toPlainObject(JSON.parse(data));
    if (message.id === id) {
      return { message, rest };
    }
  }
  return { message: undefined, rest };
}

async function readMessage(response: Response, id: number): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("GLM MCP returned an empty response.");
  }
  const decoder = new TextDecoder();
  const sse = response.headers.get("content-type")?.includes("text/event-stream");
  let buffer = "";
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      bytes += chunk.value?.byteLength ?? 0;
      if (bytes > 2_000_000) {
        throw new Error("GLM MCP response exceeded the size limit.");
      }
      buffer += decoder.decode(chunk.value, { stream: !chunk.done });
      if (sse) {
        const parsed = consumeSseEvents(buffer, id);
        buffer = parsed.rest;
        if (parsed.message) {
          return parsed.message;
        }
      }
      if (chunk.done) {
        break;
      }
    }
    if (!sse) {
      const message = toPlainObject(JSON.parse(buffer));
      if (message.id === id) {
        return message;
      }
    }
    throw new Error("missing response");
  } catch {
    throw new Error("GLM MCP response could not be read within the size/time limits or was invalid.");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function callMcpTool(
  options: McpToolOptions,
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.apiKey}`,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream"
  };
  const request = async (method: string, params?: unknown, id?: number): Promise<Record<string, unknown>> => {
    let response: Response;
    try {
      response = await options.fetchImpl(options.endpoint, {
        method: "POST",
        headers,
        redirect: "error",
        signal,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method,
          params
        })
      });
    } catch {
      throw new Error(signal.aborted ? "GLM MCP request timed out." : "GLM MCP connection failed.");
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`GLM MCP HTTP ${response.status}.`);
    }
    const session = response.headers.get("mcp-session-id");
    if (session) {
      headers["Mcp-Session-Id"] = session;
    }
    if (id === undefined) {
      await response.body?.cancel();
      return {};
    }
    const message = await readMessage(response, id);
    if (message.error) {
      throw new Error("GLM MCP rejected the request.");
    }
    return toPlainObject(message.result);
  };
  const initialized = await request(
    "initialize",
    {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "rss-summary", version: "0.1.0" }
    },
    1
  );
  if (initialized.protocolVersion !== "2024-11-05") {
    throw new Error("Unsupported GLM MCP protocol version.");
  }
  headers["MCP-Protocol-Version"] = "2024-11-05";
  await request("notifications/initialized");
  const result = await request("tools/call", { name, arguments: args }, 2);
  if (result.isError) {
    throw new Error(options.toolFailedMessage);
  }
  const blocks = Option.getOrElse(decodeUnknownArray(result.content), () => []);
  let textPayload: string | undefined;
  for (const candidate of blocks) {
    const block = decodeTextBlock(toPlainObject(candidate));
    if (Option.isSome(block)) {
      textPayload = block.value.text;
      break;
    }
  }
  if (textPayload === undefined) {
    throw new Error("GLM MCP returned no text result.");
  }
  // These endpoints currently wrap the payload in multiple JSON strings.
  let value: unknown = textPayload;
  try {
    for (let depth = 0; depth < 4; depth++) {
      const wrapped = decodeString(value);
      if (Option.isNone(wrapped)) {
        break;
      }
      value = JSON.parse(wrapped.value);
    }
  } catch {
    throw new Error("GLM MCP returned invalid tool JSON.");
  }
  return value;
}
