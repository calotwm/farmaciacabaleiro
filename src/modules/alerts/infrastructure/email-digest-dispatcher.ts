import type { EmailSender } from "@/modules/auth/application/ports";
import type { DbClient } from "@/shared/infrastructure/db/types";
import type { CreatedNotification, NotificationDispatcher } from "../application/ports";

/** Placeholder addresses given to users created without an email (see prisma/seed.ts). */
const PLACEHOLDER_DOMAIN = ".invalid";

export interface EmailDigestDispatcherDeps {
  db: DbClient;
  email: EmailSender;
  appUrl: string;
  onError?: (error: unknown) => void;
}

/** Expiry alerts are the ones that link to a lot (see plan-alerts.ts). */
export function isExpiryNotification(notification: CreatedNotification): boolean {
  return notification.link?.startsWith("/lotes/") ?? false;
}

/** One line per alert event: the same event is stored once per user, so dedupe by its content. */
export function buildExpiryDigest(notifications: readonly CreatedNotification[], appUrl: string): { subject: string; text: string } | null {
  const seen = new Set<string>();
  const items: CreatedNotification[] = [];
  for (const n of notifications) {
    if (!isExpiryNotification(n)) continue;
    const key = `${n.title}\n${n.body}\n${n.link}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(n);
  }
  if (items.length === 0) return null;

  const expired = items.filter((n) => n.priority === "CRITICAL");
  const upcoming = items.filter((n) => n.priority !== "CRITICAL");
  const base = appUrl.replace(/\/$/, "");
  const line = (n: CreatedNotification) => `- ${n.title}\n  ${n.body}\n  ${base}${n.link}`;
  const sections = [
    expired.length > 0 ? `VENCIDOS CON STOCK (${expired.length})\n${expired.map(line).join("\n")}` : null,
    upcoming.length > 0 ? `POR VENCER (${upcoming.length})\n${upcoming.map(line).join("\n")}` : null,
  ].filter(Boolean);

  const subject =
    expired.length > 0
      ? `Farmacia Cabaleiro: ${expired.length} vencido(s) con stock, ${upcoming.length} por vencer`
      : `Farmacia Cabaleiro: ${upcoming.length} producto(s) por vencer`;
  const text = `${sections.join("\n\n")}\n\nVer todos los vencimientos: ${base}/vencimientos\n`;
  return { subject, text };
}

/**
 * Email channel for expiry alerts: one digest per run to every active user with a real email.
 * Runs after the notifications are committed and never throws.
 */
export class EmailDigestDispatcher implements NotificationDispatcher {
  private readonly onError: (error: unknown) => void;

  constructor(private readonly deps: EmailDigestDispatcherDeps) {
    this.onError = deps.onError ?? console.error;
  }

  async dispatch(notifications: readonly CreatedNotification[]): Promise<void> {
    try {
      const digest = buildExpiryDigest(notifications, this.deps.appUrl);
      if (!digest) return;
      const users = await this.deps.db.user.findMany({ where: { active: true }, select: { email: true } });
      const recipients = [...new Set(users.map((u) => u.email.trim().toLowerCase()))].filter(
        (address) => address.includes("@") && !address.endsWith(PLACEHOLDER_DOMAIN),
      );
      for (const to of recipients) {
        try {
          await this.deps.email.send({ to, ...digest });
        } catch (error) {
          this.onError(error);
        }
      }
    } catch (error) {
      this.onError(error);
    }
  }
}

/** Sends to every channel; each channel swallows its own errors. */
export function combineDispatchers(...dispatchers: NotificationDispatcher[]): NotificationDispatcher {
  return {
    async dispatch(notifications) {
      await Promise.all(dispatchers.map((d) => d.dispatch(notifications)));
    },
  };
}
