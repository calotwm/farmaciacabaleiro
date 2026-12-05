/**
 * "Lector de la PC" relay: a small script on the shop PC sees the codes the USB scanner types into the
 * billing program (SIRF) and forwards them here, so the web app open on that PC shows the scan menu.
 * The script authenticates with a per-user key "<userId>.<secret>"; only a hash of the secret is stored.
 */
export const RELAY_SETTING_PREFIX = "scanRelay.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function relaySettingKey(userId: string): string {
  return `${RELAY_SETTING_PREFIX}${userId}`;
}

/** "Bearer <userId>.<secret>" -> its parts, or null when malformed. */
export function parseRelayToken(header: string | null | undefined): { userId: string; secret: string } | null {
  const match = /^Bearer\s+([^.\s]+)\.([A-Za-z0-9_-]{20,})$/.exec((header ?? "").trim());
  if (!match || !UUID.test(match[1]!)) return null;
  return { userId: match[1]!.toLowerCase(), secret: match[2]! };
}

/** Accepts what a barcode scanner can type (GTIN, GS1 strings): printable, 4 to 80 characters. */
export function sanitizeRelayCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/[\r\n\t]/g, "").trim();
  if (code.length < 4 || code.length > 80) return null;
  if (!/^[\x1d\x20-\x7e]+$/.test(code)) return null;
  return code;
}
