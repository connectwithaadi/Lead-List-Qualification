import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const campaigns = await prisma.campaign.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({ campaigns });
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  if (!body.name || typeof body.name !== "string") {
    return NextResponse.json({ error: "Campaign name is required" }, { status: 400 });
  }
  const campaign = await prisma.campaign.create({
    data: { name: body.name, status: "DRAFT" },
  });
  await prisma.processingJob.create({
    data: { campaignId: campaign.id, stage: "IMPORT", status: "idle" },
  });
  return NextResponse.json({ campaign }, { status: 201 });
}
