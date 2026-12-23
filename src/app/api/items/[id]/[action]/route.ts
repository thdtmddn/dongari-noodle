import { respond, transitionItem } from "@/lib/supabase/server";

export async function POST(request: Request, context: RouteContext<"/api/items/[id]/[action]">) {
  const { id, action } = await context.params;
  return respond(() => transitionItem(id, action, request.headers.get("if-match")));
}
