export const tableCount = 8;
export const maxGuests = 12;
export const tables = Array.from({ length: tableCount }, (_, index) => index + 1);
export const menu = {
  ramen: [
    { id: "yeol", name: "열라면" },
    { id: "sesame", name: "참깨라면" },
  ],
  toppings: [
    { id: "none", name: "추가 안 함" },
    { id: "green-onion", name: "파" },
    { id: "cheese", name: "치즈" },
    { id: "rice-cake", name: "떡" },
  ],
} as const;

export const statusNames = {
  empty: "비어 있음",
  pending: "결제 대기",
  awaiting_cook: "조리 대기",
  cooking: "조리 중",
  dining: "식사 중",
};
export type Status = keyof typeof statusNames;
export const itemStatusNames = {
  awaiting_cook: "조리 대기",
  cooking: "조리 중",
  completed: "조리 완료",
} as const;
export type ItemStatus = keyof typeof itemStatusNames;
export type Selection = {
  ramen: (typeof menu.ramen)[number]["id"];
  topping: (typeof menu.toppings)[number]["id"];
};
export type Draft = Omit<Selection, "ramen"> & { ramen: Selection["ramen"] | "" };

export type OrderItem = Selection & {
  id: number;
  orderId: number;
  itemIndex: number;
  status: ItemStatus;
  cookingStartedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};
export type OrderProgress = {
  completed: number;
  cooking: number;
  total: number;
};
export type KitchenTicket = OrderItem & {
  tableNumber: number;
  paidAt: string;
  progress: OrderProgress;
};

export type Order = {
  id: number;
  tableNumber: number;
  guestCount: number;
  selections: Selection[];
  status: Exclude<Status, "empty"> | "paid";
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
};
export type ActiveOrder = Order & {
  status: Exclude<Status, "empty">;
  sessionId?: number;
  cookingStartedAt?: string | null;
  diningStartedAt?: string | null;
  items?: OrderItem[];
};
export type Metric = { averageSeconds: number | null; count: number };
export type Snapshot = {
  active: ActiveOrder[];
  history: Order[];
  metrics: Record<"waitToComplete" | "cookingToComplete" | "waitToDeparture", Metric>;
};

export function orderProgress(order: Pick<ActiveOrder, "selections" | "items" | "status">): OrderProgress {
  const total = order.items?.length ? order.items.length : order.selections.length;
  if (order.status === "dining") {
    return { completed: total, cooking: 0, total };
  }
  const items = order.items ?? [];
  let completed = 0;
  let cooking = 0;
  for (const item of items) {
    if (item.status === "completed") completed += 1;
    else if (item.status === "cooking") cooking += 1;
  }
  return { completed, cooking, total };
}

export function kitchenTickets(active: ActiveOrder[]): KitchenTicket[] {
  return active
    .filter((order) => Boolean(order.paidAt) && (order.status === "awaiting_cook" || order.status === "cooking"))
    .sort((a, b) => Date.parse(a.paidAt!) - Date.parse(b.paidAt!) || a.id - b.id)
    .flatMap((order) => {
      const progress = orderProgress(order);
      return (order.items ?? [])
        .filter((item) => item.status !== "completed")
        .sort((a, b) => a.itemIndex - b.itemIndex)
        .map((item) => ({
          ...item,
          tableNumber: order.tableNumber,
          paidAt: order.paidAt!,
          progress,
        }));
    });
}

export function menuName(id: string) {
  return [...menu.ramen, ...menu.toppings].find((item) => item.id === id)?.name ?? id;
}

export function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function timeLabel(iso: string, includeDate = false) {
  const time = new Date(iso);
  const date = [time.getFullYear(), pad(time.getMonth() + 1), pad(time.getDate())].join(".");
  return (includeDate ? date + " " : "") + pad(time.getHours()) + ":" + pad(time.getMinutes());
}

export function duration(seconds: number, compact = false) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = seconds % 60;
  if (compact) return (hours ? hours + ":" : "") + pad(minutes) + ":" + pad(rest);
  return (hours ? hours + "시간 " : "") + (hours || minutes ? minutes + "분 " : "") + rest + "초";
}
