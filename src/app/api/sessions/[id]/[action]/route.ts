import { respond, transition } from "@/lib/supabase/server";

export async function POST(_request: Request, context: RouteContext<"/api/sessions/[id]/[action]">) {
  const { id, action } = await context.params;
  if (action === "pay") return new Response(null, { status: 404 });
  return respond(() => transition(id, action));
}
