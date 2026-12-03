import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { importLeadsCsv } from "@/lib/csvImport";
// pdf-parse is CJS; dynamic import keeps it out of the edge bundle.

export const runtime = "nodejs";
export const maxDuration = 300; // allow large CSVs time to stream-import on Vercel (Pro plan raises this further)

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: campaignId } = await params;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });

  const formData = await req.formData();
  const csvFile = formData.get("leadsCsv") as File | null;
  const icpFile = formData.get("icpPdf") as File | null;

  if (!csvFile || !icpFile) {
    return NextResponse.json({ error: "Both leadsCsv and icpPdf files are required" }, { status: 400 });
  }

  const csvBuffer = Buffer.from(await csvFile.arrayBuffer());
  const icpBuffer = Buffer.from(await icpFile.arrayBuffer());

  const pdfParse = (await import("pdf-parse")).default;
  const icpParsed = await pdfParse(icpBuffer);

  const { imported, parseErrors } = await importLeadsCsv(campaignId, csvBuffer);

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      icpFileName: icpFile.name,
      icpText: icpParsed.text,
      totalImported: imported,
    },
  });

  return NextResponse.json({ imported, parseErrors });
}
