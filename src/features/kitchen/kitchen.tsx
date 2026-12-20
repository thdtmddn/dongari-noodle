import { ChefHat, Check, CookingPot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { StatusBadge, Summary } from "@/components/order-info";
import { pad, timeLabel, type Snapshot } from "@/lib/pos";
import type { Mutate } from "@/hooks/use-pos";

export function Kitchen({ state, busy, mutate }: { state: Snapshot; busy: boolean; mutate: Mutate }) {
  const queue = state.active.filter((order) => ["awaiting_cook", "cooking"].includes(order.status))
    .sort((a, b) => Date.parse(a.paidAt!) - Date.parse(b.paidAt!));
  const cooking = queue.filter((order) => order.status === "cooking").length;
  return (
    <>
      <div className="title-row">
        <h1>주방 주문</h1>
        <div className="kitchen-counts">
          <span><i className="status-dot" data-state="awaiting_cook" />대기 <b>{queue.length - cooking}</b></span>
          <span><i className="status-dot" data-state="cooking" />조리 중 <b>{cooking}</b></span>
        </div>
      </div>
      {queue.length === 0 && (
        <Card className="kitchen-empty items-center justify-center text-center">
          <ChefHat size={24} aria-hidden />
          <div>
            <h2>조리할 주문이 없습니다</h2>
            <p className="mt-1 text-muted-foreground">결제가 완료되면 주문이 여기에 표시됩니다.</p>
          </div>
        </Card>
      )}
      <div className="grid items-start gap-4 md:grid-cols-2">
        {queue.map((order) => {
          const started = order.status === "cooking";
          const action = started ? "complete" : "start";
          return (
            <Card key={order.id} className="kitchen-ticket" data-state={order.status}>
              <CardHeader className="border-b">
                <div className="flex items-center justify-between">
                  <h2>테이블 {pad(order.tableNumber)}</h2>
                  <StatusBadge status={order.status} />
                </div>
                <div className="text-sm text-muted-foreground">
                  {order.guestCount}명 · 결제 {timeLabel(order.paidAt!)}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 text-xl">
                <Summary order={order} />
                <Button type="button" size="lg" variant={started ? "default" : "outline"} disabled={busy} className="min-h-12 text-base"
                  onClick={() => mutate({ path: "sessions/" + order.sessionId + "/" + action })}>
                  {started ? <><Check />조리 완료</> : <><CookingPot />조리 시작</>}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
