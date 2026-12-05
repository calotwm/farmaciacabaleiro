import { redirect } from "next/navigation";

// Lot numbers are not tracked (stock is kept per expiry month): the expirations view replaces this list.
export default function LotsPage(): never {
  redirect("/vencimientos");
}
