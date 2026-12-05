import { describe, expect, it, vi } from "vitest";
import type { CreatedNotification } from "../application/ports";
import { EmailDigestDispatcher, buildExpiryDigest } from "./email-digest-dispatcher";

const n = (over: Partial<CreatedNotification>): CreatedNotification => ({
  id: crypto.randomUUID(),
  userId: "u1",
  title: "Por vencer: Ibuprofeno",
  body: "El lote A1 vence en 30 días.",
  priority: "MEDIUM",
  link: "/lotes/l1",
  ...over,
});

describe("buildExpiryDigest", () => {
  it("dedupes the per-user copies and splits expired from upcoming", () => {
    const digest = buildExpiryDigest(
      [
        n({ userId: "u1" }),
        n({ userId: "u2" }),
        n({ title: "Vencido con stock: Amoxicilina", priority: "CRITICAL", link: "/lotes/l2" }),
        n({ title: "Entrega atrasada", link: "/entregas/d1" }),
      ],
      "https://app.test/",
    );
    expect(digest?.subject).toBe("Farmacia Cabaleiro: 1 vencido(s) con stock, 1 por vencer");
    expect(digest?.text.match(/Ibuprofeno/g)).toHaveLength(1);
    expect(digest?.text).toContain("https://app.test/lotes/l2");
    expect(digest?.text).not.toContain("Entrega");
  });

  it("returns null without expiry alerts", () => {
    expect(buildExpiryDigest([n({ link: "/entregas/d1" })], "https://app.test")).toBeNull();
  });
});

describe("EmailDigestDispatcher", () => {
  it("emails active users with a real address once", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const db = {
      user: { findMany: vi.fn().mockResolvedValue([{ email: "Duenio@Mail.com" }, { email: "duenio@mail.com" }, { email: "admin@local.invalid" }]) },
    };
    const dispatcher = new EmailDigestDispatcher({ db: db as never, email: { send }, appUrl: "https://app.test" });
    await dispatcher.dispatch([n({})]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].to).toBe("duenio@mail.com");
  });

  it("never throws when sending fails", async () => {
    const db = { user: { findMany: vi.fn().mockResolvedValue([{ email: "a@b.com" }]) } };
    const onError = vi.fn();
    const dispatcher = new EmailDigestDispatcher({ db: db as never, email: { send: vi.fn().mockRejectedValue(new Error("smtp")) }, appUrl: "x", onError });
    await expect(dispatcher.dispatch([n({})])).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalled();
  });
});
