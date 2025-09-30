"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { GATEWAY_BASE } from "@/lib/env";

interface AuthContextValue {
  user: any | null;
  setUser: (user: any | null) => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  setUser: () => {},
  refreshUser: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<any | null>(null);
  // sequence to invalidate older refreshUser responses (prevents stale overwrite after logout)
  const seqRef = useRef(0);
  const refreshUser = useCallback(async () => {
    const mySeq = ++seqRef.current;
    try {
      // Use website local API proxy to avoid cross-origin cookie issues in dev
      const res = await fetch(`/api/auth/me`, { credentials: "include" });
      if (mySeq !== seqRef.current) return; // newer call in flight; ignore
      if (res.ok) {
        const data = await res.json();
        if (mySeq !== seqRef.current) return; // ignore stale
        setUser(data || null);
      } else {
        if (mySeq !== seqRef.current) return; // ignore stale
        setUser(null);
      }
    } catch {
      if (mySeq !== seqRef.current) return; // ignore stale
      setUser(null);
    }
  }, []);

  const pathname = usePathname();

  useEffect(() => {
    refreshUser();
  }, [refreshUser, pathname]);

  // Wrap setUser to bump sequence when logging out so earlier refreshes can't restore user
  const setUserWrapped = useCallback((u: any | null) => {
    if (u === null) {
      seqRef.current++;
    }
    setUser(u);
  }, []);

  return (
    <AuthContext.Provider value={{ user, setUser: setUserWrapped, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
