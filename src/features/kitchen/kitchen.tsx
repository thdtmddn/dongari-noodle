import { ChefHat, Check, CookingPot, UsersRound } from "lucide-react";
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
        <div className="flex gap-4 font-medium">
          <span>대기 <b>{queue.length - cooking}</b></span><span>조리 중 <b>{cooking}</b></span>
        </div>
      </div>
      {queue.length === 0 && (
        <Card className="items-center justify-center text-center min-h-[48vh]">
          <span className="icon-box"><ChefHat size={28} /></span>
          <div>
            <h2>조리할 주문이 없습니다</h2>
            <p className="mt-1 text-muted-foreground">결제가 완료되면 주문이 여기에 표시됩니다.</p>
          </div>
        </Card>
      )}
      <div className="grid items-start gap-6 md:grid-cols-2">
        {queue.map((order) => {
          const started = order.status === "cooking";
          const action = started ? "complete" : "start";
          return (
            <Card key={order.id} className={started ? "bg-destructive/5 ring-destructive/40" : ""}>
              <CardHeader className="border-b">
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl">테이블 {pad(order.tableNumber)}</h2>
                  <StatusBadge status={order.status} />
                </div>
                <div className="flex items-center gap-2 text-base text-muted-foreground">
                  <UsersRound size={18} />{order.guestCount}명 · 결제 {timeLabel(order.paidAt!)}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 text-xl">
                <Summary order={order} />
                <Button type="button" size="lg" disabled={busy} className="min-h-14 text-lg"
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
