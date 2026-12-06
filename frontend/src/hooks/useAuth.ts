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
    const refresh = () => setUser(getStoredUser());
    window.addEventListener("codeduel:user", refresh); // profile was edited
    return () => window.removeEventListener("codeduel:user", refresh);
  }, [router]);

  return user;
}
