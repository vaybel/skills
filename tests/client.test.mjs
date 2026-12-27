import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  VaybelMCPError,
  callMCPTool,
  closeMCPClient,
  compactInput,
  pollToolUntilDone,
  setMCPToolCaller,
  unwrapToolResult,
} from "../dist/client.js";

afterEach(async () => {
  setMCPToolCaller(null);
  await closeMCPClient();
});

test("compactInput drops undefined keys while keeping falsy values", () => {
  assert.deepEqual(
    compactInput({
      a: "ok",
      b: undefined,
      c: 0,
      d: false,
      e: "",
      f: null,
    }),
    { a: "ok", c: 0, d: false, e: "", f: null },
  );
});

test("unwrapToolResult handles structuredContent, JSON text, raw text, and structured error codes", () => {
  assert.deepEqual(unwrapToolResult("ping", { structuredContent: { echo: "hi" } }), { echo: "hi" });
  assert.deepEqual(
    unwrapToolResult("ping", { content: [{ type: "text", text: '{"echo":"json"}' }] }),
    { echo: "json" },
  );
  assert.equal(
    unwrapToolResult("ping", { content: [{ type: "text", text: "plain text" }] }),
    "plain text",
  );

  assert.throws(
    () =>
      unwrapToolResult("design.generate", {
        isError: true,
        content: [{ type: "text", text: "plan_required: Starter plan needed" }],
      }),
    (error) => {
      assert.ok(error instanceof VaybelMCPError);
      assert.equal(error.code, "plan_required");
      assert.match(error.message, /design\.generate failed: plan_required: Starter plan needed/);
      return true;
    },
  );

  assert.throws(
    () =>
      unwrapToolResult("design.generate", {
        isError: true,
        content: [{ type: "text", text: "something unexpected happened" }],
      }),
    (error) => {
      assert.ok(error instanceof VaybelMCPError);
      assert.equal(error.code, undefined);
      return true;
    },
  );
});

test("pollToolUntilDone re-polls in <=45s chunks until terminal status", async () => {
  const calls = [];
  const responses = [
    { status: "pending", done: false },
    { status: "running", done: false },
    { status: "complete", done: true, design_id: "d-1" },
  ];
  setMCPToolCaller(async (name, args) => {
    calls.push({ name, args });
    return responses.shift();
  });

  const final = await pollToolUntilDone("design.get_generation", { handle: "h-1" }, 120);
  assert.equal(final.status, "complete");
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.name, "design.get_generation");
    assert.equal(call.args.handle, "h-1");
    assert.ok(call.args.wait_sec >= 1 && call.args.wait_sec <= 45);
  }
});

test("closeMCPClient does not re-throw after a failed connection attempt", async () => {
  const savedPat = process.env.VAYBEL_PAT;
  const savedToken = process.env.VAYBEL_MCP_TOKEN;
  const savedPlugin = process.env.CLAUDE_PLUGIN_OPTION_vaybel_pat;
  delete process.env.VAYBEL_PAT;
  delete process.env.VAYBEL_MCP_TOKEN;
  delete process.env.CLAUDE_PLUGIN_OPTION_vaybel_pat;

  try {
    await assert.rejects(() => callMCPTool("ping", {}), /Missing Vaybel auth/);
    await assert.doesNotReject(() => closeMCPClient());
  } finally {
    if (savedPat !== undefined) process.env.VAYBEL_PAT = savedPat;
    if (savedToken !== undefined) process.env.VAYBEL_MCP_TOKEN = savedToken;
    if (savedPlugin !== undefined) process.env.CLAUDE_PLUGIN_OPTION_vaybel_pat = savedPlugin;
  }
});
