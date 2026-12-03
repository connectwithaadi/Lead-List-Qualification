
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { runFullPipeline } from "@/lib/pipeline";

export const maxDuration = 300;

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: campaignId } = await params;

  try {
    console.log(`[PIPELINE] Starting campaign: ${campaignId}`);

    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
    });

    if (!campaign) {
      return NextResponse.json(
        { error: "Campaign not found" },
        { status: 404 }
      );
    }

    const result = await runFullPipeline(campaignId);

    console.log(`[PIPELINE] Completed campaign: ${campaignId}`);

    return NextResponse.json({
      status: "completed",
      ...result,
    });

  } catch (err: unknown) {
    const errorMessage =
      err instanceof Error ? err.message : String(err);

    console.error("[PIPELINE EXECUTION FAILED]");
    console.error("ERROR MESSAGE:", errorMessage);
    console.error(
      "ERROR STACK:",
      err instanceof Error ? err.stack : err
    );

    // Attempt to save failure status without hiding original error.
    try {
      await prisma.processingJob.update({
        where: { campaignId },
        data: {
          status: "error",
          errorMessage,
        },
      });

      await prisma.campaign.update({
        where: { id: campaignId },
        data: { status: "FAILED" },
      });
    } catch (dbError) {
      console.error(
        "[FAILED TO SAVE PIPELINE ERROR]:",
        dbError
      );
    }

    return NextResponse.json(
      { error: errorMessage },
      { status: 500 }
    );
  }
}
