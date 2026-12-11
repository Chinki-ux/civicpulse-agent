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

const PRIORITY_LABEL: Record<string, string> = {
  P0: "Critical",
  P1: "High",
  P2: "Medium",
  P3: "Low",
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
    <div className="page">
      <div className="page-header header-row">
        <div>
          <h1>Approval queue</h1>
          <p>Tickets registered by the agent wait here. Nothing is escalated until an officer approves it.</p>
        </div>
        <button className="secondary sm" onClick={load} disabled={loading}>
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="notice err" style={{ marginTop: 0, marginBottom: 16 }}>
          <span>{error}</span>
          <button className="secondary sm" onClick={load}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="empty">No tickets waiting for approval.</div>
      )}

      <div className="queue">
        {items.map((c) => (
          <div key={c.id} className="queue-item">
            <div className="queue-top">
              <span className="ticket-id">Ticket #{c.id}</span>
              <span className={c.priority === "P0" ? "pill err" : "pill"}>
                {c.priority}
                {PRIORITY_LABEL[c.priority] ? ` · ${PRIORITY_LABEL[c.priority]}` : ""}
              </span>
              <span className="queue-meta">
                {c.area} · {c.department}
              </span>
            </div>
            <div className="queue-text">{c.text}</div>
            <div className="queue-actions">
              <button className="secondary sm" onClick={() => act(c.id, "reject")} disabled={busyId === c.id}>
                Reject
              </button>
              <button className="sm" onClick={() => act(c.id, "approve")} disabled={busyId === c.id}>
                {busyId === c.id ? "Working..." : "Approve and escalate"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}