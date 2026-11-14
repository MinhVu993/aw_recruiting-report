"use client";

import React, { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "@/context/SessionContext";
import { getDefaultRedirectForRole, isPathAllowed } from "@/lib/permissions";

export const RouteGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoading } = useSession();

  useEffect(() => {
    if (isLoading) return;

    const currentPath = pathname || "/";
    if (!isPathAllowed(user.role, currentPath)) {
      router.replace(getDefaultRedirectForRole(user.role));
    }
  }, [pathname, isLoading, user.role, router]);

  return <>{children}</>;
};

