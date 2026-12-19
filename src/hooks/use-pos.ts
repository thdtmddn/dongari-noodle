import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import type { Draft, Order, Snapshot } from "@/lib/pos";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch("/api/" + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
    ...options,
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("서버 응답을 확인할 수 없습니다.");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "요청을 처리하지 못했습니다.");
  return result;
}

export type Mutation = {
  path: string;
  body?: { tableNumber: number; guestCount: number; selections: Draft[] };
  method?: "PATCH" | "POST";
  version?: string;
};
export type Mutate = (change: Mutation) => Promise<{ order?: Order } | null>;

export function usePos() {
  const [state, setState] = useState<Snapshot>();
  const [live, setLive] = useState(false);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const queue = useRef(Promise.resolve());

  // Chain reads so a slow response never replaces a newer snapshot.
  const refresh = useCallback(() => {
    queue.current = queue.current.then(async () => {
      try {
        const snapshot = await request<Snapshot>("state");
        setState(snapshot);
        setOffline(false);
      } catch {
        setOffline(true);
      }
    });
    return queue.current;
  }, []);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return;
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    let active = true;
    const channel = db.channel("pos-changes")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "pos_signal" }, () => {
        if (active && !lock.current) void refresh();
      })
      .subscribe((status) => {
        if (!active) return;
        setLive(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") void refresh();
      });
    return () => {
      active = false;
      void db.removeChannel(channel);
    };
  }, [refresh]);

  useEffect(() => {
    const sync = () => {
      if (!document.hidden && !lock.current) void refresh();
    };
    window.addEventListener("online", sync);
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    void refresh();
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    let timer: number;
    const poll = async () => {
      if (!document.hidden && !lock.current) await refresh();
      if (!cancelled) schedule();
    };
    function schedule() {
      timer = window.setTimeout(poll, live && !offline ? 15000 : 3000);
    }
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [live, offline, refresh]);

  const mutate: Mutate = async ({ path, body, version, method = "POST" }) => {
    if (lock.current) return null;
    lock.current = true;
    setBusy(true);
    try {
      return await request<{ order?: Order }>(path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(version && { "If-Match": version }),
        },
        body: body && JSON.stringify(body),
      });
    } catch (error) {
      toast.error(error instanceof Error && error.name === "Error"
        ? error.message : "연결이 끊어졌습니다. 테이블 상태를 다시 확인해 주세요.");
      return null;
    } finally {
      await refresh();
      setBusy(false);
      lock.current = false;
    }
  };
  return { state, live, busy, offline, refresh, mutate };
}
