import "server-only";
import { createClient } from "@supabase/supabase-js";
import { maxGuests, menu, tableCount, type ItemStatus, type OrderItem, type Selection, type Snapshot } from "@/lib/pos";
import { createSchema, editSchema, itemTransitions, transitions } from "@/lib/validation";

interface ItemRow {
  id: number;
  order_id: number;
  item_index: number;
  ramen: Selection["ramen"];
  topping: Selection["topping"];
  status: ItemStatus;
  cooking_started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

interface Row {
  id: number;
  table_number: number;
  guest_count: number;
  selections: Selection[];
  created_at: string;
  updated_at: string;
  status: "pending" | "awaiting_cook" | "cooking" | "dining" | "departed";
  paid_at: string | null;
  cooking_started_at: string | null;
  dining_started_at: string | null;
  items?: ItemRow[];
}

function serializeItem(row: ItemRow): OrderItem {
  return {
    id: row.id,
    orderId: row.order_id,
    itemIndex: row.item_index,
    ramen: row.ramen,
    topping: row.topping,
    status: row.status,
    cookingStartedAt: row.cooking_started_at,
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  };
}

function serialize(row: Row) {
  return {
    id: row.id, tableNumber: row.table_number, guestCount: row.guest_count,
    selections: row.selections, createdAt: row.created_at, updatedAt: row.paid_at ?? row.updated_at,
    status: row.paid_at ? "paid" : "pending", paidAt: row.paid_at,
  };
}

function database() {
  const token = process.env.POS_SERVER_TOKEN;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !token) throw new Error("Missing Supabase configuration");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "x-pos-token": token } },
  });
}

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function respond(run: () => Promise<unknown>, status = 200) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await run(), { status, headers });
  } catch (error) {
    if (error instanceof RequestError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("POS database error", error instanceof Error ? error.message : "Supabase request failed");
    return Response.json({ error: "데이터베이스 연결을 확인해 주세요." }, { status: 503, headers });
  }
}

export async function snapshot(healthOnly = false) {
  const { data: result, error } = await database().rpc("pos_state").abortSignal(AbortSignal.timeout(10000));
  if (error) throw error;
  const data = result as { active: Row[]; history: Row[]; metrics: Snapshot["metrics"] };
  if (healthOnly) return { ok: true };
  const active = data.active.map((row) => ({
    ...serialize(row),
    status: row.status,
    ...(row.paid_at && {
      sessionId: row.id,
      cookingStartedAt: row.cooking_started_at,
      diningStartedAt: row.dining_started_at,
      items: (row.items ?? []).map(serializeItem),
    }),
  }));
  return { active, history: data.history.map(serialize), metrics: data.metrics, tableCount, maxGuests, menu };
}

async function readBody(request: Request) {
  const bytes: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        throw new RequestError(413, "주문 정보가 너무 큽니다.");
      }
      bytes.push(value);
    }
  }
  try {
    return JSON.parse(Buffer.concat(bytes).toString("utf8"));
  } catch {
    throw new RequestError(400, "JSON 형식의 주문 정보가 필요합니다.");
  }
}

function orderId(value: string) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new RequestError(404, "주문을 찾을 수 없습니다.");
  }
  return Number(value);
}

export async function saveOrder(request: Request, id?: string) {
  const body = await readBody(request);
  const parsed = id ? editSchema.safeParse(body) : createSchema.safeParse(body);
  if (!parsed.success) throw new RequestError(400, "테이블, 인원과 인원별 메뉴를 확인해 주세요.");
  const values = { guest_count: parsed.data.guestCount, selections: parsed.data.selections };
  const orders = database().from("pos_orders");
  const query = id
    ? orders.update(values).eq("id", orderId(id)).eq("status", "pending")
    : orders.insert({ ...values, table_number: body.tableNumber });
  const version = request.headers.get("if-match");
  if (id && version) query.eq("updated_at", version);
  const { data, error } = await query.select().maybeSingle<Row>();
  if (error?.code === "23505") throw new RequestError(409, "이미 이용 중인 테이블입니다.");
  if (error) throw error;
  if (!data) throw new RequestError(version ? 409 : 404, "다른 화면에서 주문이 변경되었습니다. 다시 열어 주세요.");
  return { order: serialize(data) };
}

export async function transition(id: string, action: string, version?: string | null) {
  if (!Object.hasOwn(transitions, action)) throw new RequestError(404, "잘못된 요청입니다.");
  const { from, to } = transitions[action as keyof typeof transitions];
  const query = database().from("pos_orders").update({ status: to })
    .eq("id", orderId(id)).eq("status", from);
  if (version) query.eq("updated_at", version);
  const { data, error } = await query.select().maybeSingle<Row>();
  if (error) throw error;
  if (!data) {
    throw new RequestError(action === "pay" && !version ? 404 : 409, "다른 화면에서 주문 상태가 변경되었습니다.");
  }
  if (action === "pay") return { order: serialize(data), sessionId: data.id };
  return { status: to, changedAt: data.updated_at };
}

export async function transitionItem(id: string, action: string, version?: string | null) {
  if (!Object.hasOwn(itemTransitions, action)) throw new RequestError(404, "잘못된 요청입니다.");
  const { from, to } = itemTransitions[action as keyof typeof itemTransitions];
  const query = database().from("pos_order_items").update({ status: to })
    .eq("id", orderId(id)).eq("status", from);
  if (version) query.eq("updated_at", version);
  const { data, error } = await query.select().maybeSingle<ItemRow>();
  if (error) throw error;
  if (!data) {
    throw new RequestError(409, "다른 화면에서 주문 상태가 변경되었습니다.");
  }
  return { item: serializeItem(data), status: to, changedAt: data.updated_at };
}
