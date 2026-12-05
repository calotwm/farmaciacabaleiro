"use server";

import { headers } from "next/headers";
import { requirePermission } from "@/modules/auth/server";
import { toUserMessage } from "@/shared/application/user-message";
import { buildRelayScript } from "../domain/relay-script";
import { issueRelayToken } from "../infrastructure/relay-tokens";

/** Creates a new PC key (the previous one stops working) and returns the ready-to-run script. */
export async function createRelayScriptAction(): Promise<{ ok: true; script: string } | { ok: false; message: string }> {
  try {
    const user = await requirePermission("inventory.write");
    const token = await issueRelayToken(user.id);
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    const base = process.env.APP_URL?.replace(/\/$/, "") || `${proto}://${host}`;
    return { ok: true, script: buildRelayScript({ url: `${base}/api/scan-relay`, token, appTitle: "Farmacia Cabaleiro" }) };
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
}
