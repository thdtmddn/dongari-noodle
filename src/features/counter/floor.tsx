import {
  ArrowRight, ChefHat, ChevronRight, Clock3, CookingPot, DoorOpen, Grid2X2,
  Keyboard, LayoutPanelLeft, List, Plus, Timer, UsersRound,
} from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Elapsed, StatusBadge } from "@/components/order-info";
import {
  duration, orderProgress, pad, statusNames, tables, timeLabel, type ActiveOrder, type Snapshot,
} from "@/lib/pos";

const metrics = [
  { key: "waitToComplete", title: "조리 대기 → 완료 평균", icon: Timer, tone: "violet" },
  { key: "cookingToComplete", title: "조리 시작 → 완료 평균", icon: CookingPot, tone: "gold" },
  { key: "waitToDeparture", title: "조리 대기 → 퇴실 평균", icon: Clock3, tone: "green" },
] as const;

export function Statistics({ state }: { state?: Snapshot }) {
  return (
    <section className="metrics" aria-label="이용 통계">
      <Card>
        <CardContent className="stat">
          <span className="icon-box"><Grid2X2 /></span>
          <div>
            <p>이용 중인 테이블</p>
            <div className="flex items-baseline gap-2">
              {state ? (
                <strong className="text-primary">{state.active.length}</strong>
              ) : (
                <Skeleton className="h-8 w-7 self-center" />
              )}
              <span className="text-lg font-semibold text-muted-foreground">/ {tables.length}</span>
            </div>
          </div>
        </CardContent>
      </Card>
      {metrics.map(({ key, title, tone, icon: Icon }) => {
        const metric = state?.metrics[key];
        return (
          <Card key={key}>
            <CardContent className="stat">
              <span className="icon-box" data-tone={tone}><Icon /></span>
              <div>
                <p>{title}</p>
                <div className="flex flex-wrap items-baseline gap-x-2" aria-label="평균 시간">
                  {metric ? (
                    <>
                      <strong>{metric.averageSeconds === null ? "기록 없음" : duration(metric.averageSeconds)}</strong>
                      <span className="text-xs text-muted-foreground">{metric.count}건</span>
                    </>
                  ) : (
                    <>
                      <Skeleton className="h-7 w-24 self-center" />
                      <Skeleton className="h-4 w-8 self-center" />
                    </>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}

type FloorProps = {
  state?: Snapshot;
  open: (table: number) => void;
  depart: (order: ActiveOrder) => void;
};

function TableSeat({ number, order, loading, open, depart }: Pick<FloorProps, "open" | "depart"> & {
  number: number; order?: ActiveOrder; loading: boolean;
}) {
  const status = order?.status ?? "empty";
  const progress = order && (order.status === "awaiting_cook" || order.status === "cooking")
    ? orderProgress(order)
    : undefined;
  return (
    <div className="seat" data-state={status}>
      <button type="button" id={"table-" + number} className="seat-main" disabled={loading}
        aria-label={"테이블 " + number + ", " + (loading ? "불러오는 중" : statusNames[status])}
        onClick={() => open(number)}>
        <b>{pad(number)}</b>
        {loading ? (
          <Skeleton className="mt-0.5 h-4 w-16" />
        ) : order ? <span className="flex items-center gap-1 tabular-nums">
          <i className="status-dot" data-state={status} />
          {order.diningStartedAt
            ? <Elapsed start={order.diningStartedAt} compact />
            : progress
              ? statusNames[status] + " · " + progress.completed + "/" + progress.total
              : statusNames[status] + " · " + order.guestCount + "명"}
        </span> : <span className="vacant"><Plus size={13} strokeWidth={2.4} />새 주문</span>}
      </button>
      {order?.status === "dining" && (
        <Button type="button" variant="outline" className="depart-button"
          aria-label={"테이블 " + number + " 퇴실"} onClick={() => depart(order)}>퇴실</Button>
      )}
    </div>
  );
}

export function Floor({ state, open, depart }: FloorProps) {
  const loading = !state;
  const rows = tables.map((number) => ({ number, order: state?.active.find((o) => o.tableNumber === number) }));
  return (
    <div className="floor-layout">
      <Card>
        <CardHeader>
          <div className="panel-heading">
            <h2><LayoutPanelLeft />테이블 배치도</h2>
            <span className="shortcut"><Keyboard size={16} />숫자키 <kbd>1</kbd>–<kbd>8</kbd> 로 선택</span>
          </div>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-4">
          <section className="blueprint" aria-label="가게 테이블 배치도">
            <div className="room">
              <div className="entrance"><DoorOpen /><span>입구</span><ArrowRight size={16} /></div>
              {rows.map((row) => <TableSeat {...row} key={row.number} loading={loading} open={open} depart={depart} />)}
            </div>
            <div className="kitchen-zone"><ChefHat /><span>조리 공간</span></div>
          </section>
          <div className="legend">
            {Object.entries(statusNames).map(([id, label]) => (
              <span key={id}><i className="status-dot" data-state={id} />{label}</span>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card className="status-panel">
        <CardHeader>
          <div className="panel-heading">
            <h2><List />테이블 현황</h2>
            <span className="flex items-center gap-1 text-sm font-medium text-muted-foreground">
              <UsersRound size={16} />
              {state ? (
                <>총 {state.active.reduce((sum, order) => sum + order.guestCount, 0)}명</>
              ) : (
                <Skeleton className="h-4 w-11" />
              )}
            </span>
          </div>
        </CardHeader>
        <div className="divide-y border-t">
          {rows.map(({ number, order }) => {
            const progress = order && (order.status === "awaiting_cook" || order.status === "cooking")
              ? orderProgress(order)
              : undefined;
            return (
              <button type="button" key={number} disabled={loading} onClick={() => open(number)} className="status-row">
                <span className="row-number" data-state={order?.status ?? "empty"}>{pad(number)}</span>
                <span className="flex flex-col gap-0.5 text-left">
                  <strong>테이블 {number}</strong>
                  {order && <span className="text-xs text-muted-foreground tabular-nums">
                    {order.guestCount}명 · {order.diningStartedAt
                      ? <Elapsed start={order.diningStartedAt} compact />
                      : progress
                        ? `조리 완료 ${progress.completed}/${progress.total}`
                        : timeLabel(order.createdAt) + " 주문"}
                  </span>}
                </span>
                <span className="ml-auto">
                  {loading ? <Skeleton className="h-6 w-16 rounded-full" /> : <StatusBadge status={order?.status ?? "empty"} />}
                </span>
                <ChevronRight size={16} className="text-muted-foreground" />
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
