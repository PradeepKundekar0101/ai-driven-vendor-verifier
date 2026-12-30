import { NextResponse, type NextRequest } from "next/server";
import { userClient } from "@/lib/supabase";

/** Email links end here. Only two fixed targets, so the link cannot send people elsewhere. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const { error } = code ? await (await userClient()).auth.exchangeCodeForSession(code) : { error: true };
  const target = error ? "/login?link=expired" : params.get("next") === "reset" ? "/reset" : "/vendors";
  return NextResponse.redirect(new URL(target, process.env.NEXT_PUBLIC_APP_URL));
}
