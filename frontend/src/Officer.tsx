import { useEffect, useState } from "react";

const API = import.meta.env.VITE_API_URL ?? "http://localhost:8080";

type Complaint = {
  id: number;
  text: string;
  area: string;
  issueType: string;
  priority: string;
  department: string;
  status: string;
  duplicateOf: number | null;
};

export default function Officer() {
  const [items, setItems] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/api/complaints/pending`);
      if (!res.ok) throw new Error("load failed");
      setItems(await res.json());
    } catch {
      setError("Could not load complaints. Is the server running?");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function act(id: number, action: "approve" | "reject") {
    setBusyId(id);
    setError("");
    try {
      const res = await fetch(`${API}/api/complaints/${id}/${action}`, { method: "POST" });
      if (!res.ok) {
        setError(await res.text());
      }
    } catch {
      setError("Action failed. Please try again.");
    } finally {
      setBusyId(null);
      await load();
    }
  }

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: 24 }}>
      <h1>Officer panel</h1>
      <p>Complaints registered by the agent wait here. Nothing is escalated until you approve it.</p>
      <button onClick={load} disabled={loading}>
        {loading ? "Loading..." : "Refresh"}
      </button>

      {error && (
        <div style={{ marginTop: 12, padding: 12, background: "#ffebee", borderRadius: 6 }}>
          {error} <button onClick={load}>Retry</button>
        </div>
      )}

      {!loading && !error && items.length === 0 && <p>No complaints waiting for approval.</p>}

      {items.map((c) => (
        <div
          key={c.id}
          style={{ marginTop: 12, padding: 12, background: "#fff", border: "1px solid #e5e7eb", borderRadius: 6 }}
        >
          <div>
            <b>Ticket #{c.id}</b> | {c.area} | {c.department} | Priority <b>{c.priority}</b>
          </div>
          <div style={{ margin: "6px 0" }}>{c.text}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => act(c.id, "approve")} disabled={busyId === c.id}>
              Approve and escalate
            </button>
            <button onClick={() => act(c.id, "reject")} disabled={busyId === c.id}>
              Reject
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}