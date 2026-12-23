import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingButton } from "@/components/ui/loading-button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Progress } from "@/components/ui/progress";
import { Elapsed, OrderProgressBadge, Summary } from "@/components/order-info";
import {
  maxGuests, orderProgress, pad, statusNames, timeLabel, type Order, type Snapshot,
} from "@/lib/pos";
import type { Mutate } from "@/hooks/use-pos";
import { OrderForm, type OrderFormData } from "../orders/order-form";
import { GuestCount } from "../orders/guest-count";
import { Floor, Statistics } from "./floor";

type Panel =
  | { kind: "guests"; table: number }
  | { kind: "form"; data: OrderFormData }
  | { kind: "detail" | "depart"; id: number }
  | { kind: "receipt" }
  | { kind: "history" };

function History({ history }: Pick<Snapshot, "history">) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>결제 내역</DialogTitle>
        <DialogDescription>최근 결제 완료 주문을 최대 30건까지 표시합니다.</DialogDescription>
      </DialogHeader>
      <div className="divide-y overflow-auto max-h-[60dvh]">
        {!history.length && <p className="py-10 text-center text-muted-foreground">아직 결제 내역이 없습니다.</p>}
        {history.map((order) => (
          <details key={order.id} className="group">
            <summary className="flex cursor-pointer items-center gap-2 py-4">
              <strong>테이블 {pad(order.tableNumber)}</strong> · {order.guestCount}명
              <span className="ml-auto text-xs text-muted-foreground">{timeLabel(order.paidAt!, true)}</span>
              <ChevronDown size={16} className="group-open:rotate-180" />
            </summary>
            <Summary order={order} />
          </details>
        ))}
      </div>
    </>
  );
}

export function Counter({ state, mutate, busy, offline }: {
  state?: Snapshot; mutate: Mutate; busy: boolean; offline: boolean;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [count, setCount] = useState(2);
  const [paying, setPaying] = useState(false);
  const nextButton = useRef<HTMLButtonElement>(null);
  const lastTable = useRef<number | null>(null);
  const current = panel?.kind === "detail" || panel?.kind === "depart"
    ? state?.active.find((order) => order.id === panel.id) : undefined;

  function open(table: number) {
    if (!state) return;
    lastTable.current = table;
    const order = state.active.find((active) => active.tableNumber === table);
    setCount(2);
    setPanel(order ? { kind: "detail", id: order.id } : { kind: "guests", table });
  }

  function close() {
    setPanel(null);
    if (lastTable.current) {
      requestAnimationFrame(() => document.getElementById("table-" + lastTable.current)?.focus());
    }
  }

  useEffect(() => {
    if ((panel?.kind === "detail" || panel?.kind === "depart") && !current && !busy) {
      const timer = setTimeout(close, 0);
      return () => clearTimeout(timer);
    }
  }, [panel, current, busy]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!state || busy || event.altKey || event.metaKey || event.ctrlKey) return;
      if (!panel && /^[1-8]$/.test(event.key)) {
        event.preventDefault();
        document.getElementById("table-" + event.key)?.click();
      }
      if (panel?.kind === "guests" && !(event.target instanceof HTMLInputElement)
        && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault();
        const delta = event.key === "ArrowUp" ? 1 : -1;
        setCount((value) => Math.min(maxGuests, Math.max(1, value + delta)));
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [state, busy, panel]);

  if (panel?.kind === "form") {
    return <OrderForm {...panel.data} busy={busy} offline={offline} mutate={mutate} close={close}
      done={(order) => setPanel({ kind: "detail", id: order.id })} />;
  }

  async function pay(order: Order) {
    if (paying || busy || offline) return;
    setPaying(true);
    try {
      const result = await mutate({ path: "orders/" + order.id + "/pay", version: order.updatedAt });
      if (result?.order) setPanel({ kind: "receipt" });
    } finally {
      setPaying(false);
    }
  }

  async function depart() {
    if (!current?.sessionId) return;
    if (await mutate({ path: "sessions/" + current.sessionId + "/depart" })) close();
  }

  return (
    <>
      <div className="title-row">
        <h1>테이블 관리</h1>
        <Button type="button" size="lg" variant="outline" disabled={!state}
          onClick={() => { lastTable.current = null; setPanel({ kind: "history" }); }}>
          <ReceiptText />결제 내역
        </Button>
      </div>
      <Statistics state={state} />
      <Floor state={state} open={open} depart={(order) => {
        lastTable.current = order.tableNumber;
        setPanel({ kind: "depart", id: order.id });
      }} />

      <Dialog open={!!panel && panel.kind !== "depart" && (panel.kind !== "detail" || !!current)}
        onOpenChange={(value) => { if (!value && !busy && !paying) close(); }}>
        <DialogContent initialFocus={panel?.kind === "guests" ? nextButton : undefined}
          className="max-h-[90dvh] overflow-y-auto sm:max-w-md" showCloseButton={!busy && !paying}>
          {panel?.kind === "history" && state && <History history={state.history} />}
          {panel?.kind === "guests" && (
            <>
              <DialogHeader>
                <DialogTitle>테이블 {pad(panel.table)} · 몇 분이 앉으셨나요?</DialogTitle>
                <DialogDescription>1명부터 {maxGuests}명까지 선택할 수 있습니다.</DialogDescription>
              </DialogHeader>
              <div className="flex justify-center py-4"><GuestCount count={count} change={setCount} /></div>
              <DialogFooter>
                <Button type="button" size="lg" className="w-full" ref={nextButton}
                  onClick={() => setPanel({ kind: "form", data: { table: panel.table, count } })}>다음</Button>
              </DialogFooter>
            </>
          )}
          {panel?.kind === "detail" && current && (() => {
            const progress = current.status !== "pending" ? orderProgress(current) : undefined;
            const percent = progress && progress.total > 0
              ? Math.round((progress.completed / progress.total) * 100)
              : 0;
            return (
              <>
                <DialogHeader>
                  <DialogTitle>테이블 {pad(current.tableNumber)} · {statusNames[current.status]}</DialogTitle>
                  <DialogDescription>
                    {current.guestCount}명 · {current.diningStartedAt
                      ? <>식사 시작 {timeLabel(current.diningStartedAt)} · 점유 <Elapsed start={current.diningStartedAt} /></>
                      : timeLabel(current.createdAt) + " 주문"}
                  </DialogDescription>
                </DialogHeader>
                {progress && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-muted-foreground">조리 진행률</span>
                      <OrderProgressBadge completed={progress.completed} total={progress.total} />
                    </div>
                    <Progress value={percent} aria-label={`조리 진행률 ${progress.completed} / ${progress.total}`} />
                  </div>
                )}
                <Summary order={current} />
                {(current.status === "pending" || paying) && (
                  <DialogFooter>
                    <Button type="button" variant="outline" size="lg" disabled={busy || paying} onClick={() => setPanel({
                      kind: "form", data: { table: current.tableNumber, count: current.guestCount, original: current },
                    })}>주문 변경</Button>
                    <LoadingButton type="button" size="lg" disabled={busy || offline}
                      loading={paying} loadingLabel="결제 처리 중" onClick={() => pay(current)}>
                      결제 완료
                    </LoadingButton>
                  </DialogFooter>
                )}
                {current.status === "dining" && !paying && (
                  <DialogFooter>
                    <Button type="button" size="lg" onClick={() => setPanel({ kind: "depart", id: current.id })}>퇴실</Button>
                  </DialogFooter>
                )}
              </>
            );
          })()}
          {panel?.kind === "receipt" && (
            <>
              <DialogHeader className="items-center pt-6 pb-3 text-center">
                <CheckCircle2 aria-hidden className="size-10 text-primary" />
                <DialogTitle className="payment-title">결제 완료</DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  주문이 완료되었습니다
                </DialogDescription>
              </DialogHeader>
              <Button type="button" size="lg" className="min-h-11 w-full" onClick={close}>확인</Button>
            </>
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog open={panel?.kind === "depart" && !!current} onOpenChange={(value) => { if (!value && !busy) close(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>테이블 {current?.tableNumber} 퇴실 처리할까요?</AlertDialogTitle>
            <AlertDialogDescription>퇴실 후 이 테이블에 새 주문을 받을 수 있습니다.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={busy}>취소</AlertDialogCancel>
            <AlertDialogAction type="button" disabled={busy || offline} onClick={depart}>퇴실 처리</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
