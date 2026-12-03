"use client";
import { use, useEffect, useState } from "react";

type Tab = "overview" | "prompts" | "leads";


export default function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [campaign, setCampaign] = useState<any>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [processing, setProcessing] = useState(false);
  const [leads, setLeads] = useState<any[]>([]);

  async function refresh() {
    const res = await fetch(`/api/campaigns/${id}`);
    const data = await res.json();
    setCampaign(data.campaign);
  }

  useEffect(() => {
    refresh();
  }, [id]);

  useEffect(() => {
    if (tab === "leads") {
      fetch(`/api/campaigns/${id}/leads?pageSize=50`).then((r) => r.json()).then((d) => setLeads(d.leads ?? []));
    }
  }, [tab, id]);

  async function startProcessing() {
    setProcessing(true);
    try {
      await fetch(`/api/campaigns/${id}/process`, { method: "POST" });
    } finally {
      setProcessing(false);
      refresh();
    }
  }

  async function savePrompts() {
    await fetch(`/api/campaigns/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyFitPrompt: campaign.companyFitPrompt,
        titleFitPrompt: campaign.titleFitPrompt,
      }),
    });
  }

  if (!campaign) return <div>Loading…</div>;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1>{campaign.name}</h1>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className={`badge badge-${campaign.status.toLowerCase()}`}>{campaign.status}</span>
          {campaign.status !== "PROCESSING" && (
            <button className="btn-primary" onClick={startProcessing} disabled={processing}>
              {processing ? "Processing…" : "Start Processing"}
            </button>
          )}
          {campaign.status === "COMPLETED" && (
            <a className="btn-primary" style={{ display: "inline-block" }} href={`/api/campaigns/${id}/export`}>
              Export CSV
            </a>
          )}
        </div>
      </div>

      <div style={{ display: "flex", gap: 16, margin: "16px 0", borderBottom: "1px solid #e5e7eb" }}>
        {(["overview", "prompts", "leads"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              background: "none",
              border: "none",
              padding: "8px 0",
              borderBottom: tab === t ? "2px solid #2563eb" : "2px solid transparent",
              fontWeight: tab === t ? 600 : 400,
            }}
          >
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="card" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16 }}>
          <Stat label="Total Imported" value={campaign.totalImported} />
          <Stat label="After Preprocessing" value={campaign.afterPreprocessing} />
          <Stat label="Company Fit" value={campaign.companyFitCount} />
          <Stat label="Title Fit" value={campaign.titleFitCount} />
          <Stat label="Dropped — Blank Email" value={campaign.droppedBlankEmail} />
          <Stat label="Dropped — Malformed Email" value={campaign.droppedMalformedEmail} />
          <Stat label="Dropped — Duplicate Email" value={campaign.droppedDuplicateEmail} />
          <Stat label="Dropped — Personal Email" value={campaign.droppedPersonalEmail} />
          <Stat label="Dropped — Domain Mismatch" value={campaign.droppedDomainMismatch} />
          <Stat label="Final Qualified Leads" value={campaign.finalQualified} highlight />
        </div>
      )}

      {tab === "prompts" && (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <label>
            Company-Fit Prompt
            <textarea
              rows={6}
              style={{ width: "100%" }}
              value={campaign.companyFitPrompt ?? ""}
              onChange={(e) => setCampaign({ ...campaign, companyFitPrompt: e.target.value })}
            />
          </label>
          <label>
            Title-Fit Prompt
            <textarea
              rows={6}
              style={{ width: "100%" }}
              value={campaign.titleFitPrompt ?? ""}
              onChange={(e) => setCampaign({ ...campaign, titleFitPrompt: e.target.value })}
            />
          </label>
          <button className="btn-primary" onClick={savePrompts} style={{ width: 120 }}>Save</button>
        </div>
      )}

      {tab === "leads" && (
        <div className="card">
          <table>
            <thead>
              <tr><th>Email</th><th>First Name</th><th>Company</th><th>Company Fit</th><th>Title Fit</th><th>Qualified</th></tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id}>
                  <td>{l.rawEmail}</td>
                  <td>{l.cleanedFirstName ?? l.rawFirstName}</td>
                  <td>{l.cleanedCompany ?? l.rawCompany}</td>
                  <td>{l.companyFit}</td>
                  <td>{l.titleFit}</td>
                  <td>{l.isQualified ? "✅" : l.dropReason ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: "#6b7280" }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color: highlight ? "#16a34a" : undefined }}>
        {(value ?? 0).toLocaleString()}
      </div>
    </div>
  );
}
