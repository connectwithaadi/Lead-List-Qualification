"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

interface Campaign {
  id: string;
  name: string;
  status: string;
  totalImported: number;
  createdAt: string;
}

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  useEffect(() => {
    fetch("/api/campaigns").then((r) => r.json()).then((d) => setCampaigns(d.campaigns ?? []));
  }, []);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h1>Campaigns</h1>
        <Link href="/campaigns/new" className="btn-primary">+ Create Campaign</Link>
      </div>
      <div className="card">
        <table>
          <thead>
            <tr><th>Campaign Name</th><th>Leads</th><th>Status</th><th>Created</th></tr>
          </thead>
          <tbody>
            {campaigns.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/campaigns/${c.id}`}>{c.name}</Link></td>
                <td>{c.totalImported.toLocaleString()}</td>
                <td><span className={`badge badge-${c.status.toLowerCase()}`}>{c.status}</span></td>
                <td>{new Date(c.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
            {campaigns.length === 0 && (
              <tr><td colSpan={4} style={{ color: "#6b7280" }}>No campaigns yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
