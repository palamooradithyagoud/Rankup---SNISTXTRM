import { NextResponse } from "next/server";
import { addWaitlistEntry, getWaitlistCount } from "@/data/catalog";
import { waitlistSchema } from "@/lib/validations/waitlist";

export async function GET() {
  return NextResponse.json({
    totalWaitlisted: getWaitlistCount(),
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = waitlistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed. Please review your form inputs.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 422 }
    );
  }

  const { record, alreadyRegistered } = addWaitlistEntry(parsed.data);

  return NextResponse.json(
    {
      ok: true,
      alreadyRegistered,
      record,
      totalWaitlisted: getWaitlistCount(),
      message: alreadyRegistered
        ? "You are already on the early access list. We refreshed your target spot."
        : "Bullseye! Your early access reservation is confirmed.",
    },
    { status: alreadyRegistered ? 200 : 201 }
  );
}
