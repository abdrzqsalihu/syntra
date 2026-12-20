import crypto from "crypto";
import { describe, expect, it } from "vitest";

import { callIdFromCid, verifyStreamSignature } from "./stream-webhook";

describe("verifyStreamSignature", () => {
  const secret = "test-secret";
  const body = JSON.stringify({ type: "call.ended" });
  const validSignature = crypto.createHmac("sha256", secret).update(body).digest("hex");

  it("accepts a correctly signed body", () => {
    expect(verifyStreamSignature(body, validSignature, secret)).toBe(true);
  });

  it("rejects a tampered body", () => {
    expect(verifyStreamSignature(body + "x", validSignature, secret)).toBe(false);
  });

  it("rejects a wrong signature", () => {
    expect(verifyStreamSignature(body, "0".repeat(64), secret)).toBe(false);
  });

  it("rejects a missing signature", () => {
    expect(verifyStreamSignature(body, null, secret)).toBe(false);
  });
});

describe("callIdFromCid", () => {
  it("strips the type prefix", () => {
    expect(callIdFromCid("default:abc123")).toBe("abc123");
  });

  it("returns the input unchanged if there's no prefix", () => {
    expect(callIdFromCid("abc123")).toBe("abc123");
  });
});
