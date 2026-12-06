"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getStoredUser, getToken, User } from "@/lib/api";

/** Sends the visitor to /auth when not signed in, otherwise returns the user. */
export function useAuth() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/auth");
      return;
    }
    setUser(getStoredUser());
  }, [router]);

  return user;
}
