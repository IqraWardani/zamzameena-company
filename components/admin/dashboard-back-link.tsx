"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { getAdminDashboardBackLinkHref } from "@/lib/admin/navigation-items";

export function DashboardBackLink() {
  const pathname = usePathname();
  const href = getAdminDashboardBackLinkHref(
    pathname,
    process.env.NEXT_PUBLIC_CMS_TEST_MODE === "1",
  );

  if (!href) return null;

  return (
    <Link
      aria-label="Kembali ke Dashboard Admin"
      className="zas-admin-dashboard-back-link"
      href={href}
      prefetch={true}
    >
      <span aria-hidden="true">←</span>
      Kembali ke Dashboard
    </Link>
  );
}
