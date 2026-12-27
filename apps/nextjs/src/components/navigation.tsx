"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";

import { ThemeToggle } from "@scibo/ui/theme";

export function Navigation({
  settings,
  showProgress = true,
}: {
  settings?: () => void;
  showProgress?: boolean;
}) {
  const page = usePathname();
  return (
    <footer className="text-muted-foreground flex w-full items-center justify-between gap-2 px-4 pb-4 text-sm sm:px-6 sm:pb-5">
      <nav className="flex items-center gap-4 sm:gap-6" aria-label="Main">
        {settings ? (
          <button
            className="hover:text-foreground inline-flex min-h-9 items-center gap-2"
            onClick={settings}
            aria-label="Practice settings"
          >
            <SlidersHorizontal size={15} />
            <span>Settings</span>
          </button>
        ) : (
          <Link className="hover:text-foreground" href="/">
            Practice
          </Link>
        )}
        {page !== "/multiplayer" && (
          <Link className="hover:text-foreground" href="/multiplayer">
            Multiplayer
          </Link>
        )}
        {showProgress && page !== "/progress" && (
          <Link className="hover:text-foreground" href="/progress">
            Progress
          </Link>
        )}
      </nav>
      <ThemeToggle />
    </footer>
  );
}
