import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/shared/infrastructure/db/prisma";
import { parseRelayToken, relaySettingKey } from "../domain/relay-token";

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** Creates (or replaces) the user's PC key. The full key is returned once and never stored. */
export async function issueRelayToken(userId: string): Promise<string> {
  const secret = randomBytes(24).toString("base64url");
  const value = { hash: hash(secret), createdAt: new Date().toISOString() };
  const key = relaySettingKey(userId);
  await prisma.setting.upsert({ where: { key }, create: { key, value, updatedById: userId }, update: { value, updatedById: userId } });
  return `${userId}.${secret}`;
}

/** Resolves "Bearer <key>" to the id of an active user, or null. */
export async function verifyRelayToken(header: string | null): Promise<string | null> {
  const parsed = parseRelayToken(header);
  if (!parsed) return null;
  const setting = await prisma.setting.findUnique({ where: { key: relaySettingKey(parsed.userId) } });
  const stored = (setting?.value as { hash?: unknown } | null)?.hash;
  if (typeof stored !== "string") return null;
  const a = Buffer.from(stored, "hex");
  const b = Buffer.from(hash(parsed.secret), "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const user = await prisma.user.findUnique({ where: { id: parsed.userId }, select: { active: true } });
  return user?.active ? parsed.userId : null;
}
