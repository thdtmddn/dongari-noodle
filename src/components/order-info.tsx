import { useEffect, useState } from "react";
import { Badge } from "@/components/reui/badge";
import {
  duration, itemStatusNames, menuName, statusNames,
  type ActiveOrder, type ItemStatus, type Order, type Status,
} from "@/lib/pos";

const variants = {
  empty: "secondary",
  pending: "warning-light",
  awaiting_cook: "info-light",
  cooking: "destructive-light",
  dining: "success-light",
} as const;

const itemVariants = {
  awaiting_cook: "info-light",
  cooking: "destructive-light",
  completed: "success-light",
} as const;

export function StatusBadge({ status }: { status: Status }) {
  return (
    <Badge variant={variants[status]} radius="full" size="lg">
      <span className="status-dot" data-state={status} />
      {statusNames[status]}
    </Badge>
  );
}

export function ItemStatusBadge({ status }: { status: ItemStatus }) {
  const dotState = status === "completed" ? "dining" : status;
  return (
    <Badge variant={itemVariants[status]} radius="full" size="lg">
      <span className="status-dot" data-state={dotState} />
      {itemStatusNames[status]}
    </Badge>
  );
}

export function OrderProgressBadge({ completed, total }: { completed: number; total: number }) {
  const done = total > 0 && completed === total;
  return (
    <Badge variant={done ? "success-light" : "outline"} radius="full" size="lg" className="tabular-nums">
      조리 완료 {completed} / {total}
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

export function Summary({ order }: { order: Order | ActiveOrder }) {
  const items = "items" in order && order.items?.length ? order.items : undefined;
  if (items) {
    return (
      <ol className="divide-y">
        {items.map((item, index) => (
          <li className="flex items-center gap-3 py-3" key={item.id}>
            <span className="text-sm text-muted-foreground tabular-nums">메뉴 {index + 1}</span>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <strong>{menuName(item.ramen)}</strong>
              <span className="text-sm text-muted-foreground">
                {item.topping === "none" ? "토핑 없음" : "+ " + menuName(item.topping)}
              </span>
            </span>
            <ItemStatusBadge status={item.status} />
          </li>
        ))}
      </ol>
    );
  }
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
