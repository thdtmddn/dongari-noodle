import { respond, transition } from "@/lib/supabase/server";

export async function POST(request: Request, context: RouteContext<"/api/orders/[id]/pay">) {
  const { id } = await context.params;
  return respond(() => transition(id, "pay", request.headers.get("if-match")));
}
