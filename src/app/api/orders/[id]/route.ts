import { respond, saveOrder } from "@/lib/supabase/server";

export async function PATCH(request: Request, context: RouteContext<"/api/orders/[id]">) {
  const { id } = await context.params;
  return respond(() => saveOrder(request, id));
}
