import type { ReactNode } from "react";
import { ScanButton, ScanProvider } from "@/modules/scan/ui/scan-provider";
import { Brand } from "./brand";
import { MobileNav } from "./mobile-nav";
import { MobileTabBar } from "./mobile-tab-bar";
import { SidebarNav } from "./sidebar-nav";
import { TopBarSearch, TopBarTitle } from "./top-bar";
import { UserMenu } from "./user-menu";

/**
 * Presentational shell: light-gray sidebar (brand, grouped nav, user block) on desktop; on phones a drawer
 * plus a bottom tab bar with the scan button. The scan provider listens to the PC's USB scanner everywhere.
 */
export function AppShell({
  userName,
  roleLabel,
  bell,
  children,
}: {
  userName: string;
  roleLabel: string;
  /** Notification bell (server-rendered by the layout). */
  bell?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ScanProvider>
      <div className="flex min-h-screen">
        <aside className="bg-background sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 border-r p-3 md:flex">
          <Brand />
          <div className="-mx-1 flex-1 overflow-y-auto px-1">
            <SidebarNav />
          </div>
          <UserMenu name={userName} roleLabel={roleLabel} variant="block" />
        </aside>
        <div className="bg-card flex min-w-0 flex-1 flex-col">
          <header className="bg-card/90 sticky top-0 z-20 flex h-14 items-center gap-3 border-b px-4 backdrop-blur md:px-8">
            <MobileNav />
            <TopBarTitle />
            <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
              <TopBarSearch />
              <ScanButton />
              <div className="rounded-lg border">{bell}</div>
              <div className="md:hidden">
                <UserMenu name={userName} roleLabel={roleLabel} />
              </div>
            </div>
          </header>
          <main id="contenido" className="mx-auto w-full max-w-[88rem] flex-1 px-4 pt-6 pb-28 md:px-8 md:pb-10">
            {children}
          </main>
        </div>
      </div>
      <MobileTabBar />
    </ScanProvider>
  );
}
