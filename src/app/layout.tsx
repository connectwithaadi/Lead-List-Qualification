import "./globals.css";

export const metadata = { title: "roister — Lead List Qualification" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div style={{ display: "flex", minHeight: "100vh" }}>
          <aside style={{ width: 200, borderRight: "1px solid #e5e7eb", padding: 16 }}>
            <div style={{ fontWeight: 700, marginBottom: 24 }}>roister</div>
            <nav style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <a href="/campaigns">Campaigns</a>
            </nav>
          </aside>
          <main style={{ flex: 1, padding: 24 }}>{children}</main>
        </div>
      </body>
    </html>
  );
}
