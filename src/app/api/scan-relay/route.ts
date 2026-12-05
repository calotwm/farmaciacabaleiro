import { sanitizeRelayCode } from "@/modules/scan/domain/relay-token";
import { publishRelay } from "@/modules/scan/infrastructure/relay-hub";
import { verifyRelayToken } from "@/modules/scan/infrastructure/relay-tokens";

export const dynamic = "force-dynamic";

/** Called by the script on the shop PC with the code the USB scanner typed into the billing program. */
export async function POST(request: Request) {
  const userId = await verifyRelayToken(request.headers.get("authorization"));
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const code = sanitizeRelayCode((body as { code?: unknown } | null)?.code);
  if (!code) return Response.json({ error: "invalid code" }, { status: 400 });
  return Response.json({ delivered: publishRelay(userId, code) });
}
