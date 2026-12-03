
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: campaignId } = await params;

  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: { job: true },
  });

  if (!campaign) {
    return NextResponse.json(
      { error: "Not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({ campaign });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Used by the UI to let users edit the auto-generated prompts before re-running fit.
  const body = await req.json();

  const data: Record<string, unknown> = {};

  if (typeof body.companyFitPrompt === "string") {
    data.companyFitPrompt = body.companyFitPrompt;
  }

  if (typeof body.titleFitPrompt === "string") {
    data.titleFitPrompt = body.titleFitPrompt;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json(
      { error: "Nothing to update" },
      { status: 400 }
    );
  }

  const campaign = await prisma.campaign.update({
    where: { id },
    data,
  });

  return NextResponse.json({ campaign });
}
