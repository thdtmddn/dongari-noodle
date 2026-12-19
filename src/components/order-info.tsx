import { useEffect, useState } from "react";
import { Badge } from "@/components/reui/badge";
import { duration, menuName, statusNames, type Order, type Status } from "@/lib/pos";

const variants = {
  empty: "secondary",
  pending: "warning-light",
  awaiting_cook: "info-light",
  cooking: "destructive-light",
  dining: "success-light",
} as const;

export function StatusBadge({ status }: { status: Status }) {
  return (
    <Badge variant={variants[status]} radius="full" size="lg">
      <span className="status-dot" data-state={status} />
      {statusNames[status]}
    </Badge>
  );
}

export function Elapsed({ start, compact = false }: { start: string; compact?: boolean }) {
  const [now, setNow] = useState(() => new Date().getTime());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().getTime()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(start)) / 1000));
  return <span className="tabular-nums" aria-label="테이블 점유 시간">{duration(seconds, compact)}</span>;
}

export function Summary({ order }: { order: Order }) {
  return (
    <ol className="divide-y">
      {order.selections.map(({ ramen, topping }, index) => (
        <li className="flex items-center gap-4 py-3" key={index}>
          <span className="text-muted-foreground">고객 {index + 1}</span>
          <strong>{menuName(ramen)}</strong>
          <span className="ml-auto font-medium">{topping === "none" ? "토핑 없음" : "+ " + menuName(topping)}</span>
        </li>
      ))}
    </ol>
  );
}
