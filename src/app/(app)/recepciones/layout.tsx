import { redirect } from "next/navigation";

// Purchasing (suppliers, deliveries, receipts) is not used: there is a single supplier (Cofaloza)
// and the app only tracks stock, sales and expiries. The pages stay in the codebase, unreachable.
export default function Layout(): never {
  redirect("/");
}
