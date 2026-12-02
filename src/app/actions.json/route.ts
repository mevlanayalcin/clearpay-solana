import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    rules: [
      { pathPattern: "/pay", apiPath: "/api/actions/pay" },
      { pathPattern: "/api/actions/pay", apiPath: "/api/actions/pay" },
    ],
  });
}
