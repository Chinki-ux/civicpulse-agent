import { useRef, useState } from "react";
import Officer from "./Officer";
import { StatusEvent, ToolCallEvent, ToolResultEvent, FinalEvent, ServerErrorEvent, parseEvent } from "./schemas";

const API = import.meta.env.VITE_API_URL ?? "http://localhost:8080";

type Step =
  | { kind: "status"; message: string }
  | { kind: "tool_call"; step: number; tool: string; arguments: string }
  | { kind: "tool_result"; step: number; tool: string; result: string };

type Phase = "idle" | "running" | "done" | "stopped" | "error";

const PRIORITY_LABEL: Record<string, string> = {
  P0: "Critical",
  P1: "High",
  P2: "Medium",
  P3: "Low",
};

// MCP wraps tool results like [{"text":"\"P1\""}]. This pulls out just P1.
function cleanResult(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === "string") return parsed;
    if (Array.isArray(parsed) && parsed[0] && typeof parsed[0].text === "string") {
      const inner = parsed[0].text;
      try {
        const unquoted = JSON.parse(inner);
        return typeof unquoted === "string" ? unquoted : inner;
      } catch {
        return inner;
      }
    }
    return raw;
  } catch {
    return raw;
  }
}

// Turns "Ticket #13 | Area: Sector 9 | Status: ..." into fields. Returns null if it is not a ticket.
function parseTicket(message: string): { id: string; fields: Record<string, string> } | null {
  const parts = message.split("|").map((p) => p.trim());
  const match = parts[0]?.match(/^Ticket #(\d+)/);
  if (!match) return null;
  const fields: Record<string, string> = {};
  for (const part of parts.slice(1)) {
    const idx = part.indexOf(":");
    if (idx > 0) fields[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return { id: match[1], fields };
}

function statusTone(status: string): string {
  if (status === "ESCALATED" || status === "APPROVED") return "ok";
  if (status === "WAITING_APPROVAL") return "warn";
  if (status === "REJECTED") return "err";
  return "";
}

function Citizen() {
  const [complaint, setComplaint] = useState("");
  const [steps, setSteps] = useState<Step[]>([]);
  const [finalMessage, setFinalMessage] = useState("");
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const sourceRef = useRef<EventSource | null>(null);

  function closeStream() {
    sourceRef.current?.close();
    sourceRef.current = null;
  }

  function start() {
    closeStream();
    setSteps([]);
    setFinalMessage("");
    setError("");
    setPhase("running");

    const url = `${API}/api/agent/stream?complaint=${encodeURIComponent(complaint)}`;
    const es = new EventSource(url);
    sourceRef.current = es;

    // Called when the server sends something that does not match our Zod schema
    function invalid() {
      setError("Received an invalid response from the server. Please try again.");
      setPhase("error");
      closeStream();
    }

    es.addEventListener("status", (e) => {
      const d = parseEvent(StatusEvent, (e as MessageEvent).data);
      if (!d) return invalid();
      setSteps((s) => [...s, { kind: "status", message: d.message }]);
    });
    es.addEventListener("tool_call", (e) => {
      const d = parseEvent(ToolCallEvent, (e as MessageEvent).data);
      if (!d) return invalid();
      setSteps((s) => [...s, { kind: "tool_call", ...d }]);
    });
    es.addEventListener("tool_result", (e) => {
      const d = parseEvent(ToolResultEvent, (e as MessageEvent).data);
      if (!d) return invalid();
      setSteps((s) => [...s, { kind: "tool_result", ...d }]);
    });
    es.addEventListener("final", (e) => {
      const d = parseEvent(FinalEvent, (e as MessageEvent).data);
      if (!d) return invalid();
      setFinalMessage(d.message);
      setPhase("done");
      closeStream();
    });
    // "error" is both our own server event (has data) and the browser's connection error (no data)
    es.addEventListener("error", (e) => {
      const me = e as MessageEvent;
      if (me.data) {
        const d = parseEvent(ServerErrorEvent, me.data);
        setError(d ? d.message : "The server reported an error.");
      } else {
        setError("Could not reach the server. Please try again.");
      }
      setPhase("error");
      closeStream();
    });
  }

  function stop() {
    closeStream();
    setPhase("stopped");
  }

  const running = phase === "running";
  const toolCalls = steps.filter((s) => s.kind === "tool_call").length;
  const ticket = phase === "done" ? parseTicket(finalMessage) : null;

  return (
    <div className="page">
      <div className="page-header">
        <h1>Report a civic issue</h1>
        <p>
          Describe the problem and its location. The agent checks for duplicates,
          routes it to the right department, sets a priority and registers it for officer review.
        </p>
      </div>

      <div className="card">
        <label className="label" htmlFor="complaint">Complaint</label>
        <textarea
          id="complaint"
          value={complaint}
          onChange={(e) => setComplaint(e.target.value)}
          placeholder="Example: Streetlight not working in Sector 5 since 4 days"
          rows={3}
          disabled={running}
        />
        <div className="actions">
          <button onClick={start} disabled={running || complaint.trim() === ""}>
            {running ? "Processing..." : "Submit complaint"}
          </button>
          {running && (
            <button className="secondary" onClick={stop}>
              Stop
            </button>
          )}
          <span className="hint">Demo city: Noida (Sector 1 to 150). Include the area, e.g. "Sector 5"</span>
        </div>
      </div>

      {steps.length > 0 && (
        <div className="card">
          <div className="section-title">
            <span>Agent activity</span>
            <span className="section-meta">
              {running && <span className="spinner" />}
              {toolCalls} tool {toolCalls === 1 ? "call" : "calls"}
            </span>
          </div>
          <ol className="timeline">
            {steps.map((s, i) => {
              if (s.kind === "status") {
                return (
                  <li key={i} className="status">
                    <div className="tl-head tl-kind">{s.message}</div>
                  </li>
                );
              }
              if (s.kind === "tool_call") {
                return (
                  <li key={i} className="tool_call">
                    <div className="tl-head">
                      <span className="tl-kind">Calling </span>
                      <span className="tl-tool">{s.tool}</span>
                    </div>
                    <div className="tl-body">{s.arguments}</div>
                  </li>
                );
              }
              const result = cleanResult(s.result);
              const failed = result.startsWith("ERROR");
              return (
                <li key={i} className={failed ? "tool_result failed" : "tool_result"}>
                  <div className="tl-head">
                    <span className="tl-kind">Result from </span>
                    <span className="tl-tool">{s.tool}</span>
                  </div>
                  <div className={failed ? "tl-body error" : "tl-body"}>{result}</div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {ticket && (
        <div className="ticket">
          <div className="ticket-head">
            <span className="ticket-id">Ticket #{ticket.id}</span>
            {ticket.fields["Status"] && (
              <span className={`pill ${statusTone(ticket.fields["Status"])}`}>
                {ticket.fields["Status"].replace(/_/g, " ").toLowerCase()}
              </span>
            )}
          </div>
          <dl className="ticket-grid">
            <div>
              <dt>Area</dt>
              <dd>{ticket.fields["Area"] ?? "-"}</dd>
            </div>
            <div>
              <dt>Department</dt>
              <dd>{ticket.fields["Department"] ?? "-"}</dd>
            </div>
            <div>
              <dt>Priority</dt>
              <dd className={ticket.fields["Priority"] === "P0" ? "critical" : ""}>
                {ticket.fields["Priority"] ?? "-"}
                {ticket.fields["Priority"] && PRIORITY_LABEL[ticket.fields["Priority"]]
                  ? ` · ${PRIORITY_LABEL[ticket.fields["Priority"]]}`
                  : ""}
              </dd>
            </div>
            {ticket.fields["Duplicate of"] && (
              <div>
                <dt>Linked to</dt>
                <dd>Ticket {ticket.fields["Duplicate of"]}</dd>
              </div>
            )}
          </dl>
          {ticket.fields["Status"] === "WAITING_APPROVAL" && (
            <div className="ticket-foot">An officer must approve this ticket before it is escalated.</div>
          )}
          {ticket.fields["Status"] === "LINKED_DUPLICATE" && (
            <div className="ticket-foot">This issue was already reported, so it has been linked to the existing ticket.</div>
          )}
        </div>
      )}

      {phase === "done" && !ticket && (
        <div className="notice info">
          <div>
            <strong>The agent needs more information</strong>
            {finalMessage}
          </div>
        </div>
      )}
      {phase === "stopped" && (
        <div className="notice warn">
          <span>Stopped. You can edit the complaint and submit again.</span>
        </div>
      )}
      {phase === "error" && (
        <div className="notice err">
          <span>{error}</span>
          <button className="secondary" onClick={start}>
            Retry
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<"citizen" | "officer">("citizen");
  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark">CP</span>
            CivicPulse
          </div>
          <nav className="tabs">
            <button className={tab === "citizen" ? "tab active" : "tab"} onClick={() => setTab("citizen")}>
              Citizen
            </button>
            <button className={tab === "officer" ? "tab active" : "tab"} onClick={() => setTab("officer")}>
              Officer
            </button>
          </nav>
        </div>
      </header>
      {tab === "citizen" ? <Citizen /> : <Officer />}
    </div>
  );
}