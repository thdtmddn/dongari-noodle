"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChefHat, LayoutGrid, LoaderCircle, RefreshCw, Soup, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePos } from "@/hooks/use-pos";
import { Counter } from "./counter/counter";
import { Kitchen } from "./kitchen/kitchen";

function Clock() {
  const [now, setNow] = useState<Date>();
  useEffect(() => {
    const update = () => setNow(new Date());
    const first = setTimeout(update, 0);
    const timer = setInterval(update, 1000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);
  if (!now) return null;
  return (
    <time className="hidden items-center gap-3 border-l pl-5 text-sm font-medium text-muted-foreground md:flex">
      {now.toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" })}
      <b className="text-base tabular-nums text-foreground">
        {now.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false })}
      </b>
    </time>
  );
}

const links = [
  { key: "counter", name: "카운터", href: "/", icon: LayoutGrid },
  { key: "kitchen", name: "주방", href: "/kitchen", icon: ChefHat },
];

export function Pos({ screen }: { screen: "counter" | "kitchen" }) {
  const { state, live, busy, offline, refresh, mutate } = usePos();
  return (
    <>
      <header className="site-header">
        <div className="wrap flex items-center">
          <div className="brand"><span><Soup aria-hidden strokeWidth={2.2} /></span>라면가게</div>
          <nav className="nav" aria-label="작업 화면">
            {links.map(({ key, name, href, icon: Icon }) => (
              <Link key={key} href={href} aria-current={key === screen ? "page" : undefined}>
                <Icon aria-hidden size={18} />{name}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-5">
            <div className="sync" role="status">
              <i className="status-dot" data-state={offline ? "cooking" : live ? "dining" : "pending"} />
              {offline ? "연결 끊김" : !state ? "연결 중" : live ? "실시간 연결" : "자동 갱신"}
            </div>
            <Clock />
          </div>
        </div>
      </header>
      <main className="wrap workspace" aria-busy={busy}>
        {offline && (
          <div className="flex flex-wrap items-center justify-center gap-3 bg-destructive/10 p-4" role="alert">
            <WifiOff size={18} />연결이 끊어졌습니다. 최신 상태를 다시 불러오는 중입니다.
            <Button type="button" variant="outline" onClick={refresh}><RefreshCw />다시 시도</Button>
          </div>
        )}
        {!state && !offline && <p role="status" className="flex justify-center gap-2 py-20"><LoaderCircle className="animate-spin" />주문 불러오는 중</p>}
        {state && (screen === "kitchen"
          ? <Kitchen state={state} busy={busy || offline} mutate={mutate} />
          : <Counter state={state} busy={busy} offline={offline} mutate={mutate} />)}
      </main>
    </>
  );
}
