import { test as it } from "node:test";
import assert from "node:assert/strict";
import { createSkydiveChannel } from "../provider/bridge/skydive.ts";

it("revoking an outstanding UAC request invalidates it even after a new opt-in", async () => {
  const commands = [];
  let allow;
  const pending = new Promise((resolve) => {
    allow = resolve;
  });
  const channel = createSkydiveChannel({
    start: async () => {
      await pending;
      return "connected";
    },
    open: async () => {
      throw new Error("not requested");
    },
    exchange: async (_, command) => {
      commands.push(command.op);
      return "ready";
    },
  });
  const connecting = channel.call({ op: "connect", request: "a" }, () => true);
  channel.revoke();
  allow();
  assert.equal(await connecting, "unavailable");
  assert.equal(await channel.call({ op: "status" }, () => true), "disconnected");
  assert.deepEqual(commands, ["disable"]);
});
it("never repeats an uncertain send or dispatches through a revoked helper", async () => {
  let attempts = 0;
  const channel = createSkydiveChannel({
    start: async () => "connected",
    open: async () => {
      throw new Error("not requested");
    },
    exchange: async (_, cmd, check) => {
      if (cmd.op === "send" && check()) {
        attempts++;
        throw new Error("lost response");
      }
      return "ready";
    },
  });
  const op = { op: "send", request: "one", text: "fixture" };
  assert.equal(await channel.call(op, () => true), "disconnected");
  assert.equal(await channel.call({ op: "connect", request: "two" }, () => true), "ready");
  assert.equal(await channel.call({ ...op, request: "three" }, () => true), "unknown");
  assert.equal(await channel.call({ ...op, request: "three" }, () => true), "stale");
  channel.revoke();
  assert.equal(await channel.call({ ...op, request: "four" }, () => true), "disconnected");
  assert.equal(attempts, 1);
});
