
import { NextRequest, NextResponse } from "next/server";
import { stringify } from "csv-stringify";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: campaignId } = await params;

  const PAGE_SIZE = 500;

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const stringifier = stringify({
        header: true,
        columns: ["email", "first_name", "last_name", "company", "title"],
      });

      stringifier.on("data", (chunk) =>
        controller.enqueue(encoder.encode(chunk.toString()))
      );

      stringifier.on("end", () => controller.close());

      stringifier.on("error", (err) => controller.error(err));

      let cursor: string | undefined;

      for (;;) {
        const leads = await prisma.lead.findMany({
          where: {
            campaignId,
            isQualified: true,
          },
          take: PAGE_SIZE,
          ...(cursor
            ? { cursor: { id: cursor }, skip: 1 }
            : {}),
          orderBy: {
            id: "asc",
          },
        });

        if (leads.length === 0) break;

        cursor = leads[leads.length - 1].id;

        for (const lead of leads) {
          stringifier.write({
            email: lead.rawEmail,
            first_name:
              lead.cleanedFirstName ?? lead.rawFirstName,
            last_name: lead.rawLastName,
            company:
              lead.cleanedCompany ?? lead.rawCompany,
            title: lead.rawTitle,
          });
        }
      }

      stringifier.end();
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv",
      "Content-Disposition": `attachment; filename="qualified-leads-${campaignId}.csv"`,
    },
  });
}
