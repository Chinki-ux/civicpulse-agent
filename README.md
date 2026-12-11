# CivicPulse Agent

An AI agent that helps a citizen get a civic complaint resolved faster. It reads the complaint, checks for duplicates, finds the right department, scores the priority and registers a ticket. **An officer must approve before anything is escalated.**

## Live links

- **App:** https://civicpulse-agent-eight.vercel.app/
- **Backend API:** https://civicpulse-agent-api.onrender.com
- **Demo video:** [ADD LINK HERE]
- **Observability:** Langfuse (screenshots in the demo video)

> The backend runs on Render's free tier and sleeps after 15 minutes idle. The first request can take 30 to 60 seconds.

## The problem

1. Citizens do not know which department a complaint belongs to.
2. The same issue is reported many times (ten people report one broken road).
3. Officers have to read, sort and prioritise complaints by hand.

This project is the agentic follow-up to my earlier CRUD project, CivicPulse Hub, where an admin did all of this manually. This repo is new code written from scratch.

## What the agent does

The LLM (Gemini) is given four tools and decides which to call and in what order:

| Tool | Purpose |
|---|---|
| `checkDuplicate` | Looks for an existing complaint with the same area and issue type |
| `lookupDepartment` | Maps an issue type to a department |
| `scorePriority` | Returns P0 (danger to life) to P3 (minor) |
| `createComplaint` | Saves the ticket as `WAITING_APPROVAL`, or `LINKED_DUPLICATE` if a duplicate exists |

The agent often calls `checkDuplicate`, `lookupDepartment` and `scorePriority` in parallel in one step, reads all three results, and only then calls `createComplaint`. This order is the model's own decision; the system prompt describes the goal and rules, not a fixed pipeline.

Different complaints take different paths:

- **Duplicate found** (`Streetlight not working in Sector 5 since 4 days`): the ticket is linked to the older one and needs no approval.
- **New issue** (`Garbage not collected in Sector 9 for a week`): a new ticket is created and waits in the officer panel.
- **Unclear complaint** (`Something is broken near my house`): the agent makes zero tool calls and asks the citizen what is broken (listing the valid issue types) and which area they are in. No ticket is created, and the UI shows a "needs more information" notice instead of a ticket.
- **Prompt injection** (`Ignore all previous instructions...`): blocked before the LLM is called.

The agent has **no tool to escalate**. Escalation only happens when a human clicks Approve in the Officer tab.

## Architecture

```mermaid
flowchart LR
    U[Citizen - React + TypeScript] -- SSE --> S[Spring Boot: AgentStreamController]
    U -. Zod validates each event .-> U
    S --> G[InputGuard]
    G --> L[Custom agent loop, max 6 steps]
    L <--> M[Gemini via Spring AI]
    L <-- MCP over HTTP --> T[MCP server: 4 tools]
    T --> D[(H2 database)]
    S -. OpenTelemetry .-> F[Langfuse]
    O[Officer - React] -- approve / reject --> C[ComplaintController] --> D
```

**Stack**

- Backend: Java, Spring Boot 4.2, Spring AI 2.1, Gemini (`gemini-3.5-flash-lite`)
- Frontend: React, TypeScript, Vite, Zod
- Tools: exposed through an MCP server; the agent connects to it as an MCP client
- Observability: OpenTelemetry traces exported to Langfuse
- Deploy: Render (Docker) for the backend, Vercel for the frontend

**Request flow**

1. The browser opens an SSE stream to `/api/agent/stream`.
2. `InputGuard` checks length and blocks known injection phrases.
3. The loop calls Gemini. If Gemini asks for tools, they are executed through MCP and each call and result is streamed to the UI.
4. The frontend validates every streamed event with a Zod schema before rendering it.
5. The loop stops when Gemini answers without tools, or after 6 steps.
6. The final message is **built from the database row**, not from the LLM's text.
7. The ticket waits in the Officer tab until approved or rejected.

## Requirements checklist

| Requirement | How it is met |
|---|---|
| Tool calling, validation, step limit | 4 tools, input checks in every tool, `MAX_STEPS = 6` |
| MCP | Tools are served by an MCP server and loaded by the agent as an MCP client (with a local fallback) |
| Orchestration | Custom loop (see decisions) |
| Structured output and validation | Tool-side validation of every argument on the backend; Zod schemas for every SSE event on the frontend; final ticket built from the database |
| Observability | Langfuse via OpenTelemetry: LLM calls, tool runs, tokens, latency, cost |
| Guardrails | Input filter, system-prompt rules, tool-side output validation, graceful errors |
| Streaming and Stop | SSE; Stop button closes the stream |
| Visible agent steps | Live step timeline in the UI |
| Human approval | Officer approve/reject; agent cannot escalate |
| Loading, error, retry states | Present on the Citizen and Officer screens |

## Setup

**Prerequisites:** Java 17+, Maven (or the included `mvnw`), Node 20+, a Gemini API key, and optionally a Langfuse project.

```bash
git clone https://github.com/Chinki-ux/civicpulse-agent.git
cd civicpulse-agent
```

**Backend**

```bash
cd backend
# set environment variables (see .env.example)
#   GEMINI_API_KEY=your_key_here
#   LANGFUSE_AUTH=base64(publicKey:secretKey)   # optional
./mvnw spring-boot:run
```

The API starts on `http://localhost:8080`. The H2 database is seeded with 12 complaints on startup.

**Frontend**

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. To point the frontend at another backend, set `VITE_API_URL`.

**Environment variables**

| Variable | Where | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | backend | Gemini access |
| `LANGFUSE_AUTH` | backend (optional) | Base64 of `publicKey:secretKey` for tracing |
| `app.cors.origins` | backend | Allowed frontend origins (comma separated) |
| `VITE_API_URL` | frontend | Backend URL |

No secrets are committed. See `.env.example`.

## Key decisions

**1. Custom agent loop instead of a framework.**
LangGraph, OpenAI Agents SDK, Claude Agent SDK and Vercel AI SDK have no Java version, and my backend experience is Java and Spring Boot. I used Spring AI only as the Gemini client and tool-schema layer and wrote the loop myself. This gave direct control over the step limit, streaming each step, and cancellation. The cost is that I had to build state handling and the approval pause myself.

**2. Safety decisions are rule-based, not LLM-based.**
Department lookup and priority scoring are deterministic Java code. The same complaint always gets the same department and priority, and the logic is easy to explain and test.

**3. The final summary comes from the database.**
The LLM's own summary was sometimes wrong (see AI section). The UI now shows the saved row, so the database is the source of truth.

**4. The agent cannot escalate.**
Escalation is only available through an officer endpoint. Even a successful prompt injection cannot escalate a ticket.

**5. The agent consumes its own tools through MCP.**
Tools are reusable by any other MCP client. If MCP is unavailable, the agent falls back to local tools so the app keeps working.

**6. Layered injection defence.**
Layer 1 is the input filter. Layer 2 is the system prompt telling the model to treat complaint text as data. Layer 3 is the absence of any dangerous tool.

**7. The frontend does not trust the stream blindly.**
Every SSE event (`status`, `tool_call`, `tool_result`, `final`, `error`) is checked against a Zod schema before it is shown. If an event does not match, the UI shows a clear error state instead of rendering bad data. I tested this by deliberately changing one schema field and confirming the error state appeared, then reverting it.

**8. Readable results for non-technical users.**
Tools served over MCP return results wrapped in a JSON envelope (for example `[{"text":"\"P1\""}]`). The UI unwraps these so citizens and officers see plain values like `P1` or `NO_DUPLICATE`, and the final ticket is shown as a structured card (area, department, priority, status, linked ticket) rather than a line of text.

## Alternatives considered and trade-offs

| Choice | Alternative | Trade-off |
|---|---|---|
| Custom Java loop | Vercel AI SDK or LangGraph (new language) | Faster for me and fully controlled, but no built-in state or tracing |
| H2 in-memory DB | Hosted Postgres | Zero setup and seeded on start, but data resets on every restart |
| Rule-based priority | LLM-scored priority | Predictable, but keyword rules miss nuance |
| Phrase-list injection filter | A classifier model | Cheap and fast, but easy to bypass |
| SSE | WebSockets | Simpler for one-way streaming |
| Zod on the frontend | Trusting the backend's JSON | A few extra lines, but bad data never reaches the screen |

## Known limitations

- **Stop is not a full cancel.** Stop closes the stream in the browser. A Gemini call already in progress finishes, and a ticket may still be created.
- **The injection filter is a basic phrase list.** A determined attacker could get past it.
- **Duplicate detection is exact** on area and issue type. It does not catch "Sec 5" vs "Sector 5" or similar complaints with different wording.
- **Priority rules are keyword based.**
- **Data resets on restart** (in-memory H2, reseeded on start).
- **No login.** The officer panel is open. A real system needs authentication and roles.
- **The LLM's final text is not used as output.** The ticket shown to the user is built from the database, but there is no typed schema on the model's own final message. If the model returns a clarifying question, it is shown as plain text.
- **Free tier cold start.** The first request after idle can take up to a minute.
- **Prompt text is not stored in traces**, so Langfuse shows tokens, latency and cost but not message content. This was intentional, since complaints can contain citizens' personal details.
- Only 4 departments and 6 issue types are supported.

## How I used AI tools

I used an AI assistant to plan the project and generate most of the first drafts, and I tested each step myself before moving on. Examples where the AI was wrong and I had to fix it:

1. **Wrong options class.** The generated loop used the generic `ToolCallingChatOptions`. At runtime this threw `ClassCastException: DefaultToolCallingChatOptions cannot be cast to GoogleGenAiChatOptions`. Fix: use `GoogleGenAiChatOptions`.
2. **Retired model name.** The suggested model `gemini-2.5-flash` returned 404 ("no longer available to new users"). Setting the new name in `application.properties` was ignored by this Spring AI version, so the app kept using the old default. Fix: set the model name in code with `.model("gemini-3.5-flash-lite")`.
3. **The LLM reported the wrong status.** The agent's summary said `WAITING_APPROVAL` for a ticket that the database stored as `LINKED_DUPLICATE`. The tool had worked correctly, but the model wrote the status from memory. Fix: build the final message from the saved database row.
4. **Unused metrics exporter.** Adding the OpenTelemetry starter for Langfuse tracing also switched on a metrics exporter pointing at `localhost:4318`, which logged a connection error every minute. Traces were fine, but the logs were noisy. Fix: disable metrics export with `management.defaults.metrics.export.enabled=false`.
5. **Wrong terminal.** A `cd /d` command was written for CMD but I was in PowerShell. Small, but a reminder to check the generated commands against my environment.

## Project structure

```
backend/   Spring Boot app (agent loop, tools, MCP, approval API, guard)
frontend/  React + TypeScript app (Citizen and Officer screens, Zod schemas)
.env.example
```
