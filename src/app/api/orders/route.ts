import { respond, saveOrder } from "@/lib/supabase/server";

export function POST(request: Request) {
  return respond(() => saveOrder(request), 201);
}
