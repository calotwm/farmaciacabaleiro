import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/server";
import { prisma } from "@/shared/infrastructure/db/prisma";
import { isUuid } from "@/shared/domain/ids";

// Lot numbers are not tracked: old links (alerts, emails) to a lot open its product instead.
export default async function LotPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) redirect("/login");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const lot = await prisma.lot.findUnique({ where: { id }, select: { productId: true } });
  if (!lot) notFound();
  redirect(`/productos/${lot.productId}`);
}
