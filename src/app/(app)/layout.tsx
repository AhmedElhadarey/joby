import Link from "next/link";

import { NavLinks } from "@/components/nav";
import { PRODUCT_NAME } from "@/config/product";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span
              aria-hidden
              className="grid size-6 place-items-center rounded-md bg-accent text-[11px] font-bold text-accent-foreground"
            >
              J
            </span>
            <span className="text-sm font-semibold tracking-tight">
              {PRODUCT_NAME}
            </span>
          </Link>
          <NavLinks />
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}
