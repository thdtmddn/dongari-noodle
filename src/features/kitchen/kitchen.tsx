import { useState } from "react";
import { Check, ChefHat, CookingPot, Flame, Soup } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/reui/badge";
import { IconTile } from "@/components/reui/icon-tile";
import { Button } from "@/components/ui/button";
import {
  Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
} from "@/components/ui/card";
import {
  Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle,
} from "@/components/ui/empty";
import { LoadingButton } from "@/components/ui/loading-button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ItemStatusBadge, OrderProgressBadge } from "@/components/order-info";
import {
  kitchenTickets, menu, menuName, pad, timeLabel, type KitchenTicket, type Snapshot,
} from "@/lib/pos";
import type { Mutate } from "@/hooks/use-pos";

type QueueFilter = "all" | "awaiting_cook" | "cooking";

function KitchenTicketCard({
  ticket,
  busy,
  loading,
  onAction,
}: {
  ticket: KitchenTicket;
  busy: boolean;
  loading: boolean;
  onAction: (ticket: KitchenTicket) => void;
}) {
  const started = ticket.status === "cooking";
  const hasTopping = ticket.topping !== "none";
  return (
    <Card
      className={cn(
        "justify-between transition-colors",
        started && "bg-destructive/5 ring-2 ring-destructive/35",
      )}
    >
      <CardHeader>
        <CardDescription className="flex flex-wrap items-center gap-2 text-sm font-medium text-muted-foreground">
          <span className="font-semibold text-foreground/85 tabular-nums">
            테이블 {pad(ticket.tableNumber)}
          </span>
          <span aria-hidden className="size-1 shrink-0 rounded-full bg-muted-foreground/40" />
          <span className="tabular-nums">결제 {timeLabel(ticket.paidAt)}</span>
        </CardDescription>
        <CardAction>
          <ItemStatusBadge status={ticket.status} />
        </CardAction>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <OrderProgressBadge completed={ticket.progress.completed} total={ticket.progress.total} />
          <span className="text-xs text-muted-foreground tabular-nums">
            {ticket.itemIndex + 1}번째 메뉴
          </span>
        </div>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-1 flex-col gap-4">
        <div className="flex items-center gap-3.5">
          <IconTile
            variant="soft"
            size="lg"
            aria-hidden="true"
            className={ticket.ramen === "yeol" ? "text-primary" : "text-warning-foreground dark:text-warning"}
          >
            {ticket.ramen === "yeol" ? <Flame /> : <Soup />}
          </IconTile>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">라면 메뉴</p>
            <CardTitle className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
              {menuName(ticket.ramen)}
            </CardTitle>
          </div>
        </div>
        {hasTopping ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/20 bg-primary/10 px-3.5 py-3 dark:border-primary/30 dark:bg-primary/15">
            <Badge variant="primary-light" radius="full">추가 토핑</Badge>
            <strong className="text-xl font-extrabold tracking-tight text-primary sm:text-2xl">
              + {menuName(ticket.topping)}
            </strong>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/50 px-3.5 py-3">
            <Badge variant="outline" radius="full">기본 구성</Badge>
            <span className="text-lg font-semibold text-muted-foreground sm:text-xl">
              토핑 없음
            </span>
          </div>
        )}
      </CardContent>
      <CardFooter className="bg-transparent">
        <LoadingButton
          type="button"
          size="lg"
          disabled={busy}
          loading={loading}
          loadingLabel={started ? "조리 완료 처리 중" : "조리 시작 처리 중"}
          aria-label={`테이블 ${pad(ticket.tableNumber)} ${menuName(ticket.ramen)} ${hasTopping ? menuName(ticket.topping) + " " : ""}${started ? "조리 완료" : "조리 시작"}`}
          className="min-h-12 w-full text-base font-semibold"
          onClick={() => onAction(ticket)}
        >
          {started ? <><Check />조리 완료</> : <><CookingPot />조리 시작</>}
        </LoadingButton>
      </CardFooter>
    </Card>
  );
}

export function Kitchen({ state, busy, mutate }: { state?: Snapshot; busy: boolean; mutate: Mutate }) {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [actingId, setActingId] = useState<number | null>(null);

  const tickets = state ? kitchenTickets(state.active) : [];
  const cookingCount = tickets.filter((ticket) => ticket.status === "cooking").length;
  const waitingCount = tickets.length - cookingCount;
  const filteredTickets = filter === "all"
    ? tickets
    : tickets.filter((ticket) => ticket.status === filter);
  const ramenCounts = menu.ramen.map((item) => ({
    ...item,
    count: tickets.filter((ticket) => ticket.ramen === item.id).length,
  }));

  async function runItemAction(ticket: KitchenTicket) {
    const action = ticket.status === "cooking" ? "complete" : "start";
    setActingId(ticket.id);
    try {
      await mutate({
        path: "items/" + ticket.id + "/" + action,
        version: ticket.updatedAt,
      });
    } finally {
      setActingId(null);
    }
  }

  return (
    <>
      <div className="title-row">
        <div>
          <h1>주방 주문</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            메뉴 한 그릇 단위로 주문을 수락하고 조리 완료 처리합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label="라면별 남은 수량">
          {state
            ? ramenCounts.map((item) => (
              <Badge key={item.id} variant="outline" radius="full" size="xl" className="gap-1.5 px-3 tabular-nums">
                <span className="text-muted-foreground">{item.name}</span>
                <strong className="font-bold text-foreground">{item.count}그릇</strong>
              </Badge>
            ))
            : menu.ramen.map((item) => <Skeleton key={item.id} className="h-6 w-24 rounded-full" />)}
        </div>
      </div>

      <Tabs
        value={filter}
        onValueChange={(value) => setFilter(value as QueueFilter)}
        aria-label="주방 주문 상태 필터"
      >
        <TabsList className="w-full max-w-full flex-wrap justify-start gap-1 p-1 sm:w-fit group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="all" className="min-h-9 flex-none gap-2 px-3">
            전체
            <Badge variant="outline" radius="full" className="tabular-nums">
              {state ? tickets.length : "-"}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="awaiting_cook" className="min-h-9 flex-none gap-2 px-3">
            조리 대기
            <Badge variant="info-light" radius="full" className="tabular-nums">
              {state ? waitingCount : "-"}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="cooking" className="min-h-9 flex-none gap-2 px-3">
            조리 중
            <Badge variant="destructive-light" radius="full" className="tabular-nums">
              {state ? cookingCount : "-"}
            </Badge>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {!state && (
        <div className="grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((slot) => (
            <Card key={slot} className="justify-between">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-6 w-20 rounded-full" />
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <Skeleton className="h-6 w-24 rounded-full" />
                  <Skeleton className="h-4 w-14" />
                </div>
              </CardHeader>
              <Separator />
              <CardContent className="flex flex-col gap-4">
                <div className="flex items-center gap-3.5">
                  <Skeleton className="size-12 rounded-xl" />
                  <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-3.5 w-14" />
                    <Skeleton className="h-8 w-28" />
                  </div>
                </div>
                <Skeleton className="h-14 w-full rounded-lg" />
              </CardContent>
              <CardFooter className="bg-transparent">
                <Skeleton className="h-12 w-full rounded-lg" />
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {state && filteredTickets.length === 0 && (
        <Card className="min-h-[44vh] justify-center">
          <CardContent className="flex flex-1 items-center justify-center">
            <Empty>
              <EmptyHeader>
                <EmptyMedia>
                  <IconTile variant="soft" size="xl" aria-hidden="true">
                    <ChefHat />
                  </IconTile>
                </EmptyMedia>
                <EmptyTitle className="text-lg font-bold">
                  {tickets.length === 0
                    ? "조리할 주문이 없습니다"
                    : filter === "cooking"
                      ? "조리 중인 메뉴가 없습니다"
                      : "대기 중인 메뉴가 없습니다"}
                </EmptyTitle>
                <EmptyDescription>
                  {tickets.length === 0
                    ? "카운터에서 결제가 완료되면 메뉴별 주문이 여기에 표시됩니다."
                    : "다른 상태의 주문을 확인하려면 전체 탭으로 전환해 주세요."}
                </EmptyDescription>
              </EmptyHeader>
              {tickets.length > 0 && (
                <EmptyContent>
                  <Button type="button" variant="outline" onClick={() => setFilter("all")}>
                    전체 주문 보기
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          </CardContent>
        </Card>
      )}

      {state && filteredTickets.length > 0 && (
        <div className="grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredTickets.map((ticket) => (
            <KitchenTicketCard
              key={ticket.id}
              ticket={ticket}
              busy={busy}
              loading={actingId === ticket.id}
              onAction={(item) => void runItemAction(item)}
            />
          ))}
        </div>
      )}
    </>
  );
}
