"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function NewCampaignPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [csv, setCsv] = useState<File | null>(null);
  const [icp, setIcp] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate() {
    if (!name || !csv || !icp) {
      setError("Campaign name, leads CSV, and ICP PDF are all required.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const createRes = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const { campaign } = await createRes.json();

      const formData = new FormData();
      formData.append("leadsCsv", csv);
      formData.append("icpPdf", icp);
      const uploadRes = await fetch(`/api/campaigns/${campaign.id}/upload`, { method: "POST", body: formData });
      if (!uploadRes.ok) throw new Error((await uploadRes.json()).error ?? "Upload failed");

      router.push(`/campaigns/${campaign.id}`);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 480 }}>
      <h1>Create Campaign</h1>
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <label>
          Campaign Name
          <input
            style={{ width: "100%", padding: 8, marginTop: 4 }}
            placeholder="e.g. Honeybadger - Tech Companies"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Upload Leads CSV
          <input type="file" accept=".csv" onChange={(e) => setCsv(e.target.files?.[0] ?? null)} />
        </label>
        <label>
          Upload ICP (PDF)
          <input type="file" accept=".pdf" onChange={(e) => setIcp(e.target.files?.[0] ?? null)} />
        </label>
        {error && <div style={{ color: "#dc2626" }}>{error}</div>}
        <button className="btn-primary" onClick={handleCreate} disabled={busy}>
          {busy ? "Creating…" : "Create Campaign"}
        </button>
      </div>
    </div>
  );
}
