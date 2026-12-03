import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: campaignId } = await params;
  const { searchParams } = new URL(req.url);
  const page = Math.max(1, Number(searchParams.get("page") ?? "1"));
  const pageSize = Math.min(200, Number(searchParams.get("pageSize") ?? "50"));
  const companyFit = searchParams.get("companyFit"); // "FIT" | "NO_FIT" | null
  const titleFit = searchParams.get("titleFit");
  const status = searchParams.get("status"); // "qualified" | "dropped" | null

  const where: any = { campaignId, importError: null };
  if (companyFit) where.companyFit = companyFit;
  if (titleFit) where.titleFit = titleFit;
  if (status === "qualified") where.isQualified = true;
  if (status === "dropped") where.dropStage = { not: null };

  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { id: "asc" },
    }),
    prisma.lead.count({ where }),
  ]);

  return NextResponse.json({ leads, total, page, pageSize });
}
