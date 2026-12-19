import { respond, snapshot } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export function GET() {
  return respond(() => snapshot(true));
}
