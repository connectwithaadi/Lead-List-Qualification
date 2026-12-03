
import { prisma } from "./prisma";
import {
  isBlank,
  isMalformed,
  evaluatePostFitEmail,
} from "./emailRules";
import {
  cleanFirstName,
  cleanCompanyName,
} from "./nameCleaning";
import {
  generateFitPrompts,
  classifyCompanyBatch,
  classifyTitleBatch,
  LLM_BATCH_SIZE,
} from "./llm";

const PAGE_SIZE = 500;
const UPDATE_CHUNK_SIZE = 100;

/**
 * Stage 1: Preprocessing
 * Blank, malformed and duplicate email checks.
 * Uses bulk updates to reduce database round trips.
 */
export async function runPreprocessing(campaignId: string) {
  const seenEmails = new Set<string>();
  let cursor: string | undefined;

  for (;;) {
    const leads = await prisma.lead.findMany({
      where: {
        campaignId,
        dropStage: null,
        importError: null,
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      take: PAGE_SIZE,
      orderBy: { id: "asc" },
      select: {
        id: true,
        rawEmail: true,
      },
    });

    if (leads.length === 0) break;

    cursor = leads[leads.length - 1].id;

    const blankIds: string[] = [];
    const malformedIds: string[] = [];
    const duplicateIds: string[] = [];

    for (const lead of leads) {
      const email = lead.rawEmail;

      if (isBlank(email)) {
        blankIds.push(lead.id);
        continue;
      }

      if (isMalformed(email!)) {
        malformedIds.push(lead.id);
        continue;
      }

      const normalized = email!.trim().toLowerCase();

      if (seenEmails.has(normalized)) {
        duplicateIds.push(lead.id);
        continue;
      }

      seenEmails.add(normalized);
    }

    if (blankIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: blankIds } },
        data: {
          dropStage: "blank_email",
          dropReason: "Missing email address",
        },
      });
    }

    if (malformedIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: malformedIds } },
        data: {
          dropStage: "malformed_email",
          dropReason: "Invalid email format",
        },
      });
    }

    if (duplicateIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: duplicateIds } },
        data: {
          dropStage: "duplicate_email",
          dropReason: "Duplicate email",
        },
      });
    }
  }

  const [
    droppedBlank,
    droppedMalformed,
    droppedDuplicate,
    afterPreprocessing,
  ] = await Promise.all([
    prisma.lead.count({
      where: { campaignId, dropStage: "blank_email" },
    }),
    prisma.lead.count({
      where: { campaignId, dropStage: "malformed_email" },
    }),
    prisma.lead.count({
      where: { campaignId, dropStage: "duplicate_email" },
    }),
    prisma.lead.count({
      where: { campaignId, dropStage: null, importError: null },
    }),
  ]);

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      droppedBlankEmail: droppedBlank,
      droppedMalformedEmail: droppedMalformed,
      droppedDuplicateEmail: droppedDuplicate,
      afterPreprocessing,
    },
  });

  return {
    droppedBlank,
    droppedMalformed,
    droppedDuplicate,
    afterPreprocessing,
  };
}

/**
 * Stage 2: Generate prompts from ICP text.
 */
export async function runPromptGeneration(campaignId: string) {
  const campaign = await prisma.campaign.findUniqueOrThrow({
    where: { id: campaignId },
  });

  if (!campaign.icpText) {
    throw new Error("No ICP text found for campaign");
  }

  const { companyFitPrompt, titleFitPrompt } =
    await generateFitPrompts(campaign.icpText);

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      companyFitPrompt,
      titleFitPrompt,
    },
  });

  return { companyFitPrompt, titleFitPrompt };
}

/**
 * Stage 3: Company fit.
 * LLM classification in batches + grouped database updates.
 */
export async function runCompanyFit(campaignId: string) {
  const campaign = await prisma.campaign.findUniqueOrThrow({
    where: { id: campaignId },
  });

  if (!campaign.companyFitPrompt) {
    throw new Error("Company-fit prompt not generated yet");
  }

  let cursor: string | undefined;

  for (;;) {
    const leads = await prisma.lead.findMany({
      where: {
        campaignId,
        dropStage: null,
        importError: null,
        companyFit: "PENDING",
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      take: LLM_BATCH_SIZE,
      orderBy: { id: "asc" },
      select: {
        id: true,
        rawCompany: true,
        rawIndustry: true,
        rawEmployeeCount: true,
        rawLocation: true,
        rawCompanyDescription: true,
      },
    });

    if (leads.length === 0) break;

    cursor = leads[leads.length - 1].id;

    const verdicts = await classifyCompanyBatch(
      campaign.companyFitPrompt,
      leads.map((lead) => ({
        id: lead.id,
        company: lead.rawCompany ?? "",
        industry: lead.rawIndustry ?? undefined,
        employeeCount: lead.rawEmployeeCount ?? undefined,
        location: lead.rawLocation ?? undefined,
        description: lead.rawCompanyDescription ?? undefined,
      }))
    );

    const fitIds: string[] = [];
    const noFitIds: string[] = [];

    for (const lead of leads) {
      const verdict = verdicts.get(lead.id) ?? "no_fit";

      if (verdict === "fit") {
        fitIds.push(lead.id);
      } else {
        noFitIds.push(lead.id);
      }
    }

    if (fitIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: fitIds } },
        data: { companyFit: "FIT" },
      });
    }

    if (noFitIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: noFitIds } },
        data: {
          companyFit: "NO_FIT",
          dropStage: "company_no_fit",
          dropReason: "Company does not match ICP",
        },
      });
    }
  }

  const [fitCount, noFitCount] = await Promise.all([
    prisma.lead.count({
      where: { campaignId, companyFit: "FIT" },
    }),
    prisma.lead.count({
      where: { campaignId, companyFit: "NO_FIT" },
    }),
  ]);

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      companyFitCount: fitCount,
      companyNoFitCount: noFitCount,
    },
  });

  return { fitCount, noFitCount };
}

/**
 * Stage 4: Title fit.
 * Only company-fit leads are classified.
 */
export async function runTitleFit(campaignId: string) {
  const campaign = await prisma.campaign.findUniqueOrThrow({
    where: { id: campaignId },
  });

  if (!campaign.titleFitPrompt) {
    throw new Error("Title-fit prompt not generated yet");
  }

  let cursor: string | undefined;

  for (;;) {
    const leads = await prisma.lead.findMany({
      where: {
        campaignId,
        dropStage: null,
        importError: null,
        companyFit: "FIT",
        titleFit: "PENDING",
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      take: LLM_BATCH_SIZE,
      orderBy: { id: "asc" },
      select: {
        id: true,
        rawTitle: true,
      },
    });

    if (leads.length === 0) break;

    cursor = leads[leads.length - 1].id;

    const verdicts = await classifyTitleBatch(
      campaign.titleFitPrompt,
      leads.map((lead) => ({
        id: lead.id,
        title: lead.rawTitle ?? "",
      }))
    );

    const fitIds: string[] = [];
    const noFitIds: string[] = [];

    for (const lead of leads) {
      const verdict = verdicts.get(lead.id) ?? "no_fit";

      if (verdict === "fit") {
        fitIds.push(lead.id);
      } else {
        noFitIds.push(lead.id);
      }
    }

    if (fitIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: fitIds } },
        data: { titleFit: "FIT" },
      });
    }

    if (noFitIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: noFitIds } },
        data: {
          titleFit: "NO_FIT",
          dropStage: "title_no_fit",
          dropReason: "Title does not match ICP decision-makers",
        },
      });
    }
  }

  const [fitCount, noFitCount] = await Promise.all([
    prisma.lead.count({
      where: {
        campaignId,
        companyFit: "FIT",
        titleFit: "FIT",
      },
    }),
    prisma.lead.count({
      where: { campaignId, titleFit: "NO_FIT" },
    }),
  ]);

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      titleFitCount: fitCount,
      titleNoFitCount: noFitCount,
    },
  });

  return { fitCount, noFitCount };
}

/**
 * Stage 5: Personal email / domain match / name cleaning.
 * Uses bulk updates for drops and chunked transactions for cleaned fields.
 */
export async function runPostFitChecks(campaignId: string) {
  let cursor: string | undefined;

  for (;;) {
    const leads = await prisma.lead.findMany({
      where: {
        campaignId,
        dropStage: null,
        importError: null,
        companyFit: "FIT",
        titleFit: "FIT",
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      take: PAGE_SIZE,
      orderBy: { id: "asc" },
      select: {
        id: true,
        rawEmail: true,
        rawCompanyDomain: true,
        rawFirstName: true,
        rawCompany: true,
      },
    });

    if (leads.length === 0) break;

    cursor = leads[leads.length - 1].id;

    const personalEmailIds: string[] = [];
    const domainMismatchIds: string[] = [];

    const cleanUpdates: Array<{
      id: string;
      cleanedFirstName: string | null;
      cleanedCompany: string | null;
    }> = [];

    for (const lead of leads) {
      const email = lead.rawEmail!;

      const { drop, reason } = evaluatePostFitEmail(
        email,
        lead.rawCompanyDomain
      );

      if (drop) {
        if (reason === "personal_email") {
          personalEmailIds.push(lead.id);
        } else {
          domainMismatchIds.push(lead.id);
        }
        continue;
      }

      cleanUpdates.push({
        id: lead.id,
        cleanedFirstName: cleanFirstName(lead.rawFirstName),
        cleanedCompany: cleanCompanyName(lead.rawCompany),
      });
    }

    if (personalEmailIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: personalEmailIds } },
        data: {
          dropStage: "personal_email",
          dropReason: "Personal mailbox provider used",
        },
      });
    }

    if (domainMismatchIds.length) {
      await prisma.lead.updateMany({
        where: { id: { in: domainMismatchIds } },
        data: {
          dropStage: "domain_mismatch",
          dropReason: "Email domain does not match company",
        },
      });
    }

    for (let i = 0; i < cleanUpdates.length; i += UPDATE_CHUNK_SIZE) {
      const chunk = cleanUpdates.slice(
        i,
        i + UPDATE_CHUNK_SIZE
      );

      await prisma.$transaction(
        chunk.map((lead) =>
          prisma.lead.update({
            where: { id: lead.id },
            data: {
              cleanedFirstName: lead.cleanedFirstName,
              cleanedCompany: lead.cleanedCompany,
            },
          })
        )
      );
    }
  }

  const [droppedPersonal, droppedMismatch] = await Promise.all([
    prisma.lead.count({
      where: { campaignId, dropStage: "personal_email" },
    }),
    prisma.lead.count({
      where: { campaignId, dropStage: "domain_mismatch" },
    }),
  ]);

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      droppedPersonalEmail: droppedPersonal,
      droppedDomainMismatch: droppedMismatch,
    },
  });

  return { droppedPersonal, droppedMismatch };
}

/**
 * Stage 6: Finalize campaign.
 */
export async function finalizeCampaign(campaignId: string) {
  const result = await prisma.lead.updateMany({
    where: {
      campaignId,
      dropStage: null,
      importError: null,
      companyFit: "FIT",
      titleFit: "FIT",
    },
    data: { isQualified: true },
  });

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      finalQualified: result.count,
      status: "COMPLETED",
    },
  });

  return { finalQualified: result.count };
}

/**
 * Full pipeline orchestration.
 * Each stage is persisted so the pipeline can be resumed safely.
 */
export async function runFullPipeline(campaignId: string) {
  const advance = (stage: any) =>
    prisma.processingJob.update({
      where: { campaignId },
      data: {
        stage,
        status: "running",
      },
    });

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { status: "PROCESSING" },
  });

  await advance("PREPROCESS");
  await runPreprocessing(campaignId);

  await advance("PROMPT_GENERATION");
  await runPromptGeneration(campaignId);

  await advance("COMPANY_FIT");
  await runCompanyFit(campaignId);

  await advance("TITLE_FIT");
  await runTitleFit(campaignId);

  await advance("POST_FIT_CHECKS");
  await runPostFitChecks(campaignId);

  await advance("FINALIZE");
  const result = await finalizeCampaign(campaignId);

  await prisma.processingJob.update({
    where: { campaignId },
    data: {
      stage: "DONE",
      status: "done",
    },
  });

  return result;
}
