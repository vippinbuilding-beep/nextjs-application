"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

/**
 * Soft fade between pages of the member area. The first page of the visit
 * appears ready (no entry animation on load); every later navigation fades
 * in with a tiny lift (CSS only, see `.member-page-enter`).
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [firstPath] = useState(pathname);
  const [leftFirstPage, setLeftFirstPage] = useState(false);
  useEffect(() => {
    if (pathname !== firstPath) setLeftFirstPage(true);
  }, [pathname, firstPath]);
  const animate = leftFirstPage || pathname !== firstPath;
  return (
    <div
      key={pathname}
      className={animate ? "member-page-enter flex min-h-0 flex-1 flex-col" : "flex min-h-0 flex-1 flex-col"}
    >
      {children}
    </div>
  );
}
