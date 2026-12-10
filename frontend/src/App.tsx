import { useRef, useState } from "react";
import Officer from "./Officer";

const API = import.meta.env.VITE_API_URL ?? "http://localhost:8080";

type Step =
  | { kind: "status"; message: string }
  | { kind: "tool_call"; step: number; tool: string; arguments: string }
  | { kind: "tool_result"; step: number; tool: string; result: string };

type Phase = "idle" | "running" | "done" | "stopped" | "error";
function Citizen(){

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

    es.addEventListener("status", (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      setSteps((s) => [...s, { kind: "status", message: d.message }]);
    });
    es.addEventListener("tool_call", (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      setSteps((s) => [...s, { kind: "tool_call", step: d.step, tool: d.tool, arguments: d.arguments }]);
    });
    es.addEventListener("tool_result", (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      setSteps((s) => [...s, { kind: "tool_result", step: d.step, tool: d.tool, result: d.result }]);
    });
    es.addEventListener("final", (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      setFinalMessage(d.message);
      setPhase("done");
      closeStream();
    });
    // "error" is both our own server event (has data) and the browser's connection error (no data)
    es.addEventListener("error", (e) => {
      const me = e as MessageEvent;
      if (me.data) {
        setError(JSON.parse(me.data).message);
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

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: 24 }}>
      <h1>CivicPulse Agent</h1>
      <p>
        Describe a civic problem. The agent will check for duplicates, find the
        department, set a priority and register it.
      </p>

      <textarea
        value={complaint}
        onChange={(e) => setComplaint(e.target.value)}
        placeholder="Example: Streetlight not working in Sector 5 since 4 days"
        rows={3}
        disabled={running}
        style={{ width: "100%", padding: 10, boxSizing: "border-box" }}
      />

      <div style={{ marginTop: 10, display: "flex", gap: 8 }}>
        <button onClick={start} disabled={running || complaint.trim() === ""}>
          {running ? "Agent is working..." : "Submit complaint"}
        </button>
        {running && <button onClick={stop}>Stop</button>}
      </div>

      {steps.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3>Agent steps</h3>
          <ol>
            {steps.map((s, i) => (
              <li key={i} style={{ marginBottom: 6 }}>
                {s.kind === "status" && <span>{s.message}</span>}
                {s.kind === "tool_call" && (
                  <span>
                    Calling <b>{s.tool}</b> <code>{s.arguments}</code>
                  </span>
                )}
                {s.kind === "tool_result" && (
                  <span>
                    Result from <b>{s.tool}</b>: <code>{s.result}</code>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {phase === "done" && (
        <div style={{ marginTop: 16, padding: 12, background: "#e8f5e9", borderRadius: 6 }}>
          {finalMessage}
        </div>
      )}
      {phase === "stopped" && (
        <div style={{ marginTop: 16, padding: 12, background: "#fff8e1", borderRadius: 6 }}>
          Stopped. You can edit the complaint and submit again.
        </div>
      )}
      {phase === "error" && (
        <div style={{ marginTop: 16, padding: 12, background: "#ffebee", borderRadius: 6 }}>
          {error} <button onClick={start}>Retry</button>
        </div>
      )}
    </div>
  );
}
export default function App() {
  const [tab, setTab] = useState<"citizen" | "officer">("citizen");
  return (
    <div>
      <div style={{ display: "flex", gap: 8, padding: "12px 24px", background: "#fff", borderBottom: "1px solid #e5e7eb" }}>
        <button onClick={() => setTab("citizen")} disabled={tab === "citizen"}>
          Citizen
        </button>
        <button onClick={() => setTab("officer")} disabled={tab === "officer"}>
          Officer
        </button>
      </div>
      {tab === "citizen" ? <Citizen /> : <Officer />}
    </div>
  );
}