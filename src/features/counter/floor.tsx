import {
  ArrowRight, ChefHat, ChevronRight, DoorOpen, Plus,
} from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Elapsed, StatusBadge } from "@/components/order-info";
import { duration, pad, statusNames, tables, timeLabel, type ActiveOrder, type Snapshot } from "@/lib/pos";

const metrics = [
  { key: "waitToComplete", title: "조리 대기 → 완료 평균" },
  { key: "cookingToComplete", title: "조리 시작 → 완료 평균" },
  { key: "waitToDeparture", title: "조리 대기 → 퇴실 평균" },
] as const;

export function Statistics({ state }: { state: Snapshot }) {
  return (
    <section className="metrics" aria-label="이용 통계">
      <Card>
        <CardContent className="stat">
          <p>이용 중인 테이블</p>
          <div className="flex items-baseline gap-2">
            <strong className="text-primary">{state.active.length}</strong>
            <span className="stat-unit">/ {tables.length}</span>
          </div>
        </CardContent>
      </Card>
      {metrics.map(({ key, title }) => {
        const metric = state.metrics[key];
        return (
          <Card key={key}>
            <CardContent className="stat">
              <p>{title}</p>
              <div className="flex flex-wrap items-baseline gap-x-2" aria-label="평균 시간">
                <strong data-empty={metric.averageSeconds === null || undefined}>{metric.averageSeconds === null ? "기록 없음" : duration(metric.averageSeconds)}</strong>
                <span className="stat-unit">{metric.count}건</span>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}

type FloorProps = {
  state: Snapshot;
  open: (table: number) => void;
  depart: (order: ActiveOrder) => void;
};

function TableSeat({ number, order, open, depart }: Pick<FloorProps, "open" | "depart"> & {
  number: number; order?: ActiveOrder;
}) {
  const status = order?.status ?? "empty";
  return (
    <div className="seat" data-state={status}>
      <button type="button" id={"table-" + number} className="seat-main"
        aria-label={"테이블 " + number + ", " + statusNames[status]} onClick={() => open(number)}>
        <b>{pad(number)}</b>
        {order ? <span className="seat-status">
          <i className="status-dot" data-state={status} />
          {order.diningStartedAt ? <Elapsed start={order.diningStartedAt} compact /> : statusNames[status] + " · " + order.guestCount + "명"}
        </span> : <span className="vacant"><Plus size={16} />새 주문</span>}
      </button>
      {order?.status === "dining" && (
        <Button type="button" variant="outline" className="depart-button"
          aria-label={"테이블 " + number + " 퇴실"} onClick={() => depart(order)}>퇴실</Button>
      )}
    </div>
  );
}

export function Floor({ state, open, depart }: FloorProps) {
  const rows = tables.map((number) => ({ number, order: state.active.find((o) => o.tableNumber === number) }));
  return (
    <div className="floor-layout">
      <Card>
        <CardHeader>
          <div className="panel-heading">
            <h2>테이블 배치도</h2>
            <span className="shortcut"><kbd>1</kbd>–<kbd>8</kbd> 숫자키로 선택</span>
          </div>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-4">
          <section className="blueprint" aria-label="가게 테이블 배치도">
            <div className="room">
              <div className="entrance"><DoorOpen size={18} /><span>입구</span><ArrowRight size={18} /></div>
              {rows.map((row) => <TableSeat {...row} key={row.number} open={open} depart={depart} />)}
            </div>
            <div className="kitchen-zone"><ChefHat size={18} /><span>조리 공간</span></div>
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
            <h2>테이블 현황</h2>
            <span className="text-sm text-muted-foreground">
              총 {state.active.reduce((sum, order) => sum + order.guestCount, 0)}명
            </span>
          </div>
        </CardHeader>
        <div className="divide-y border-t">
          {rows.map(({ number, order }) => (
            <button type="button" key={number} onClick={() => open(number)} className="status-row">
              <span className="flex min-w-0 flex-col text-left">
                <strong>테이블 {pad(number)}</strong>
                {order && <span className="text-xs text-muted-foreground">
                  {order.guestCount}명 · {order.diningStartedAt
                    ? <Elapsed start={order.diningStartedAt} compact />
                    : timeLabel(order.createdAt) + " 주문"}
                </span>}
              </span>
              <span className="ml-auto"><StatusBadge status={order?.status ?? "empty"} /></span>
              <ChevronRight size={16} className="text-muted-foreground" />
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
