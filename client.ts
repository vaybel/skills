import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const DEFAULT_MCP_URL = "https://mcp.vaybel.com/";
const CLIENT_NAME = "vaybel-skills";
const CLIENT_VERSION = "0.4.0";

let clientPromise: Promise<Client> | null = null;
let toolCallerOverride: MCPToolCaller | null = null;

export type ToolInput = object;

export interface WriteOptions {
  // Send the same key when retrying an identical write; completed calls replay for 24h.
  idempotency_key?: string;
}

export interface AsyncWriteOptions extends WriteOptions {
  // HTTPS URL Vaybel POSTs a signed completion event to when the async work finishes.
  callback_url?: string;
}

export type MCPToolCaller = <T>(name: string, args: Record<string, unknown>) => Promise<T>;

export class VaybelMCPError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "VaybelMCPError";
    this.code = code;
  }
}

// The server caps a single long-poll at 50s (its ALB idle timeout is 60s and
// the hold writes nothing until it returns), so longer waits must re-poll.
// All waitFor* helpers loop in <=45s chunks until the task is done or the
// local deadline passes.
const SERVER_WAIT_CHUNK_SEC = 45;
const TERMINAL_POLL_STATUSES = new Set([
  "complete",
  "failed",
  "failure",
  "error",
  "cancelled",
  "canceled",
  "revoked",
]);

export interface PollablePayload {
  status?: string;
  done?: boolean;
}

export function setMCPToolCaller(caller: MCPToolCaller | null): void {
  toolCallerOverride = caller;
}

export async function pollToolUntilDone<T extends PollablePayload>(
  name: string,
  args: Record<string, unknown>,
  timeoutSec: number,
): Promise<T> {
  const deadline = Date.now() + Math.max(1, timeoutSec) * 1000;
  for (;;) {
    const remainingSec = Math.ceil((deadline - Date.now()) / 1000);
    const waitSec = Math.max(1, Math.min(SERVER_WAIT_CHUNK_SEC, remainingSec));
    const payload = await callMCPTool<T>(name, { ...args, wait_sec: waitSec });
    const terminal =
      payload.done === true ||
      (typeof payload.status === "string" && TERMINAL_POLL_STATUSES.has(payload.status));
    if (terminal || Date.now() >= deadline) {
      return payload;
    }
  }
}

export async function callMCPTool<T>(name: string, input: ToolInput = {}): Promise<T> {
  const args = compactInput(input);
  if (toolCallerOverride) {
    return toolCallerOverride<T>(name, args);
  }

  const client = await getClient();

  // Long-poll calls (<domain>.get_generation, content.get) pass `wait_sec`:
  // the server holds the request open up to that many seconds while the task
  // runs. Scale the MCP SDK request timeout (default 60s) to comfortably
  // exceed the server's hold so the client doesn't abort with `-32001`.
  const waitSec = typeof args.wait_sec === "number" ? args.wait_sec : 0;
  const options = waitSec > 0 ? { timeout: (waitSec + 30) * 1000 } : undefined;

  const result = await client.callTool({ name, arguments: args }, undefined, options);

  return unwrapToolResult<T>(name, result);
}

export async function closeMCPClient(): Promise<void> {
  const pending = clientPromise;
  if (!pending) {
    return;
  }
  clientPromise = null;
  try {
    const client = await pending;
    await client.close();
  } catch {
    // Connection never established or already closed; do not mask caller errors.
  }
}

async function getClient(): Promise<Client> {
  if (clientPromise) {
    return clientPromise;
  }

  clientPromise = connectClient().catch((error: unknown) => {
    clientPromise = null;
    throw error;
  });
  return clientPromise;
}

async function connectClient(): Promise<Client> {
  const token =
    process.env.VAYBEL_PAT ||
    process.env.VAYBEL_MCP_TOKEN ||
    process.env.CLAUDE_PLUGIN_OPTION_vaybel_pat;
  if (!token) {
    throw new VaybelMCPError(
      "Missing Vaybel auth. Set VAYBEL_PAT to a PAT from Dashboard -> Settings -> API & MCP.",
    );
  }

  const url = new URL(
    process.env.VAYBEL_MCP_URL || process.env.CLAUDE_PLUGIN_OPTION_mcp_url || DEFAULT_MCP_URL,
  );
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  const client = new Client(
    {
      name: CLIENT_NAME,
      version: CLIENT_VERSION,
    },
    {
      capabilities: {},
    },
  );

  await client.connect(transport as Parameters<Client["connect"]>[0]);
  return client;
}

export function compactInput(input: ToolInput): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).filter((entry): entry is [string, unknown] => entry[1] !== undefined),
  );
}

export function unwrapToolResult<T>(name: string, result: unknown): T {
  const payload = result as {
    isError?: boolean;
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: unknown;
  };

  if (payload.isError) {
    const raw = extractErrorMessage(payload.content);
    throw new VaybelMCPError(renderToolError(name, raw), parseErrorCode(raw));
  }

  if (payload.structuredContent !== undefined) {
    return payload.structuredContent as T;
  }

  const textContent = payload.content?.find((item) => item.type === "text" && item.text)?.text;
  if (!textContent) {
    return payload as T;
  }

  try {
    return JSON.parse(textContent) as T;
  } catch {
    return textContent as T;
  }
}

function extractErrorMessage(
  content: Array<{ type: string; text?: string }> | undefined,
): string | undefined {
  return content?.find((item) => item.type === "text" && item.text)?.text;
}

function parseErrorCode(message: string | undefined): string | undefined {
  if (!message) {
    return undefined;
  }
  const match = message.match(/^([a-z][a-z0-9_]*):\s/);
  return match?.[1];
}

function renderToolError(name: string, message: string | undefined): string {
  return `${name} failed${message ? `: ${message}` : ""}`;
}
