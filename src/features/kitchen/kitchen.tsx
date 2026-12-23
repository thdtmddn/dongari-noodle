import { ChefHat, Check, CookingPot, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge, Summary } from "@/components/order-info";
import { pad, timeLabel, type Snapshot } from "@/lib/pos";
import type { Mutate } from "@/hooks/use-pos";

export function Kitchen({ state, busy, mutate }: { state?: Snapshot; busy: boolean; mutate: Mutate }) {
  const queue = state
    ? state.active.filter((order) => ["awaiting_cook", "cooking"].includes(order.status))
      .sort((a, b) => Date.parse(a.paidAt!) - Date.parse(b.paidAt!))
    : [];
  const cooking = queue.filter((order) => order.status === "cooking").length;
  return (
    <>
      <div className="title-row">
        <h1>주방 주문</h1>
        <div className="flex items-center gap-4 font-medium">
          <span className="flex items-center gap-1.5">
            대기 {state ? <b>{queue.length - cooking}</b> : <Skeleton className="h-5 w-5" />}
          </span>
          <span className="flex items-center gap-1.5">
            조리 중 {state ? <b>{cooking}</b> : <Skeleton className="h-5 w-5" />}
          </span>
        </div>
      </div>
      {!state && (
        <div className="grid items-start gap-6 md:grid-cols-2">
          {[0, 1].map((slot) => (
            <Card key={slot}>
              <CardHeader className="border-b">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-8 w-28" />
                  <Skeleton className="h-6 w-20 rounded-full" />
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <Skeleton className="h-5 w-36" />
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="divide-y">
                  {[0, 1].map((item) => (
                    <div key={item} className="flex items-center gap-4 py-3">
                      <Skeleton className="h-5 w-12" />
                      <Skeleton className="h-5 w-20" />
                      <Skeleton className="ml-auto h-5 w-16" />
                    </div>
                  ))}
                </div>
                <Skeleton className="h-14 w-full rounded-lg" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {state && queue.length === 0 && (
        <Card className="items-center justify-center text-center min-h-[48vh]">
          <span className="icon-box"><ChefHat size={28} /></span>
          <div>
            <h2>조리할 주문이 없습니다</h2>
            <p className="mt-1 text-muted-foreground">결제가 완료되면 주문이 여기에 표시됩니다.</p>
          </div>
        </Card>
      )}
      {state && queue.length > 0 && (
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
      )}
    </>
  );
}
