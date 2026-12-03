import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";

/** Everything needed to resume a run paused on client tools. */
export interface PausedRun {
  messages: Anthropic.Beta.BetaMessageParam[];
  /** Results of server tools from the same turn, in tool_use order with the client ones. */
  serverResults: Anthropic.Beta.BetaToolResultBlockParam[];
  /** tool_use ids the app must answer, in order. */
  awaiting: string[];
  /** Every tool_use id of the turn, in order, so results go back in the model's order. */
  order: string[];
  createdAt: number;
}

const MAX_AGE_MS = 10 * 60 * 1000;

/**
 * The server stays stateless: the paused run travels to the app and back, signed with
 * HMAC so the app can't rewrite the conversation (or its thinking blocks) in between.
 */
export class StateSigner {
  private readonly key: Buffer;
  constructor(secret?: string) {
    this.key = secret ? Buffer.from(secret) : randomBytes(32);
  }

  private mac(payload: string) {
    return createHmac("sha256", this.key).update(payload).digest("base64url");
  }

  sign(run: PausedRun): string {
    const payload = Buffer.from(JSON.stringify(run)).toString("base64url");
    return `${payload}.${this.mac(payload)}`;
  }

  verify(token: string, now = Date.now()): PausedRun {
    const [payload, mac] = token.split(".");
    if (!payload || !mac) throw new Error("Malformed state");
    const expected = Buffer.from(this.mac(payload));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new Error("Invalid state signature");
    const run = JSON.parse(Buffer.from(payload, "base64url").toString()) as PausedRun;
    if (now - run.createdAt > MAX_AGE_MS) throw new Error("State expired");
    return run;
  }
}
