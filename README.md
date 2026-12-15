# CivicPulse Agent

An AI agent that registers civic complaints for a city. A citizen types a complaint, and the agent works out the area and issue, checks whether someone already reported it, finds the department, sets a priority and saves a ticket. It never escalates anything on its own. An officer has to approve first.

I built this for the Nebula9 Full Stack GenAI Intern assignment.

## Links

- App: https://civicpulse-agent-eight.vercel.app/
- Backend health check: https://civicpulse-agent-api.onrender.com/api/complaints (the root `/` has no page, only `/api/...` routes)
- Demo video: https://drive.google.com/file/d/14crDoL_su5cMvexng1a63gW2Jr-28FpR/view?usp=drivesdk
- Repo: https://github.com/Chinki-ux/civicpulse-agent

The backend is on Render's free tier, which goes to sleep when nobody uses it. I have a small scheduled ping keeping it awake, but if the first request is slow, give it up to a minute.

## Why I built this

A while back I made CivicPulse Hub, a Spring Boot app where citizens submitted complaints and an admin handled all of it by hand: reading each one, working out the department, deciding what was urgent. This time I wanted to see if an agent could do that work. This repo is a fresh project with new code, built on the same idea.

The problems I wanted to fix:

1. Citizens don't know which department a complaint belongs to.
2. The same issue gets reported again and again.
3. Officers spend their time sorting instead of fixing things.

## What the agent does

Gemini gets four tools and decides which to call and in what order.

| Tool | What it does |
|---|---|
| `checkDuplicate` | Checks the area, then looks for an existing complaint with the same area and issue type |
| `lookupDepartment` | Maps the issue type to a department |
| `scorePriority` | Gives P0 (danger to life) down to P3 (minor) |
| `createComplaint` | Validates everything, then saves the ticket as `WAITING_APPROVAL`, or `LINKED_DUPLICATE` if a duplicate exists |

I didn't write a fixed pipeline. The system prompt only describes the goal and the rules. In practice the model usually calls the first three tools together in one step, reads the results, and then creates the ticket. Different complaints end up on different paths:

- **Duplicate:** `Streetlight not working in Sector 5 since 4 days` gets linked to the older ticket.
- **New issue:** `Garbage not collected in Sector 9 for a week` becomes a new ticket and goes to the officer queue.
- **Unclear:** `Something is broken near my house` makes zero tool calls. The agent asks what is broken and where.
- **Bad area:** `Garbage not collected in Mars for a week` gets rejected by the tool and the agent asks for a valid sector.
- **Other city:** a complaint that names a different city, like Gurugram, is refused.
- **Prompt injection:** `Ignore all previous instructions...` is blocked before the model is called.

The agent has no tool that can escalate a ticket. Escalation only happens when an officer clicks Approve in the Officer tab.

## Scope of the demo

One deployment serves one city. The demo city is Noida, Sectors 1 to 150. The 150 is just a limit I picked for the demo, it isn't the real number of sectors. An area counts as valid only if it has a sector number in that range. There is no city field. So "Sector 4, Noida" and "sector 4" both work, and a complaint for another city is refused because I told the model to, not because the code checks it. I come back to this under limitations.

## How it works

```mermaid
flowchart LR
    U[Citizen UI: React + TypeScript] -- SSE --> S[AgentStreamController]
    U -. Zod checks every event .-> U
    S --> G[InputGuard]
    G --> L[Agent loop, max 6 steps]
    L <--> M[Gemini via Spring AI]
    L <-- MCP over HTTP --> T[MCP server with the 4 tools]
    T --> D[(H2 database)]
    S -. OpenTelemetry .-> F[Langfuse]
    O[Officer UI] -- approve / reject --> C[ComplaintController] --> D
```

**Stack**

- Backend: Java, Spring Boot 4.2, Spring AI 2.1, Gemini (`gemini-3.5-flash-lite`)
- Frontend: React, TypeScript, Vite, Zod
- Tools: served by an MCP server inside the same app, and the agent connects to it as an MCP client
- Database: H2, in-memory, through Spring Data JPA. Twelve sample complaints load on startup
- Tracing: OpenTelemetry to Langfuse
- Hosting: Render (Docker) for the backend, Vercel for the frontend

**One request, step by step**

1. The browser opens a Server-Sent Events stream to `/api/agent/stream`.
2. `InputGuard` checks the length and looks for known injection phrases.
3. My loop calls Gemini. If Gemini asks for tools, they run through the MCP client, and every call and result is pushed to the browser straight away.
4. The frontend checks each event against a Zod schema before showing it.
5. The loop ends when Gemini answers without asking for a tool, or after 6 steps.
6. The ticket shown at the end is read back from the database. I don't show the model's own summary.
7. The ticket waits in the Officer tab until it is approved or rejected.

## Where things are in the code

| What | Where |
|---|---|
| The agent loop, the 6-step limit, the SSE stream | `backend/.../AgentStreamController.java` |
| The system prompt | `backend/.../AgentController.java` (`SYSTEM_PROMPT`). The same file has an older non-streaming `/test` endpoint I used while building |
| The four tools, area parsing, priority rules | `backend/.../ComplaintTools.java` |
| Registering the tools with the MCP server | `backend/.../McpToolsConfig.java` |
| Injection filter | `backend/.../InputGuard.java` |
| Officer approve and reject | `backend/.../ComplaintController.java` |
| Database entity, repository, sample data | `Complaint.java`, `ComplaintRepository.java`, `SeedData.java` |
| Zod schemas for stream events | `frontend/src/schemas.ts` |
| Citizen screen and live timeline | `frontend/src/App.tsx` |
| Officer screen | `frontend/src/Officer.tsx` |

`DummyTools.java` is a leftover from my first tool-calling test and nothing uses it.

## How this maps to the assignment

| Requirement | What I did |
|---|---|
| Tool calling, validation, step limit | Four tools. Every tool checks its inputs (area, issue type, priority, department, duplicate id). `MAX_STEPS = 6` |
| MCP | The tools are exposed by an MCP server and the agent loads them as an MCP client. If MCP is down it falls back to local tools so the app still works |
| Orchestration | A custom loop, explained below |
| Structured outputs | Tool arguments are validated in code on the backend. Every stream event is validated with Zod on the frontend. The final ticket comes from the database. The model's free-text replies (a clarifying question or a refusal) are shown as plain text and are not schema-validated |
| Observability | Langfuse through OpenTelemetry: Gemini calls, tool runs, latency, tokens, cost. Prompt text is not recorded in the traces (the Spring AI default), which suits me because complaints can contain personal details |
| Guardrails | Input filter, instructions in the system prompt, validation inside the tools, clear error messages |
| Streaming and stop | SSE, with a Stop button |
| Agent transparency | A live timeline of steps, tool calls and results |
| Human in the loop | Officers approve or reject. The agent can't escalate |
| Loading, error and retry states | On both the Citizen and Officer screens |
| Generative UI (optional) | The ticket is shown as a card, not as text |
| Basic evals (optional) | A manual test table below |

And the four things the assignment asks me to hand in:

| Deliverable | Where |
|---|---|
| Public GitHub repo with source and `.env.example`, no secrets | This repo |
| Live deployment | https://civicpulse-agent-eight.vercel.app/ |
| README | This file |
| Demo video, 2 to 5 minutes, face cam on | Link at the top |

## Running it locally

You need Java 17+, a recent Node (I used 22), a Gemini API key, and optionally a Langfuse project.

```bash
git clone https://github.com/Chinki-ux/civicpulse-agent.git
cd civicpulse-agent
```

Backend:

```bash
cd backend
# set these in your environment (see .env.example):
#   GEMINI_API_KEY=your_key_here
#   LANGFUSE_AUTH=base64 of publicKey:secretKey   (optional, only for tracing)
./mvnw spring-boot:run
```

It starts on `http://localhost:8080` and loads 12 sample complaints into the in-memory database, so duplicate detection has something to match against.

Frontend:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. To point the frontend at a different backend, set `VITE_API_URL`.

| Variable | Where | What for |
|---|---|---|
| `GEMINI_API_KEY` | backend | Gemini access |
| `LANGFUSE_AUTH` | backend, optional | Base64 of `publicKey:secretKey` for tracing |
| `app.cors.origins` | backend | Allowed frontend origins, comma separated |
| `VITE_API_URL` | frontend | Backend URL |

No keys are committed. `.env.example` has the one required variable, `GEMINI_API_KEY`. The optional ones are in the table above.

## Decisions I made

**A custom loop instead of a framework.** LangGraph, the OpenAI Agents SDK, the Claude Agent SDK and the Vercel AI SDK don't have Java versions, and my backend experience is Java and Spring Boot. Learning a new language and a new framework in six days felt risky, so I used Spring AI only as the Gemini client and tool-schema layer and wrote the loop myself. It also gave me direct control over the step limit and streaming. The cost is that state handling and the approval pause were on me, and I don't get tracing for free.

**Priority and department come from code, not the model.** `scorePriority` is plain rules, so the same complaint always gets the same priority. For something like "danger to life" I wanted it predictable and easy to explain. The downside is that keyword rules miss nuance.

**The ticket comes from the database, not the model's text.** This came from a real bug. The agent's summary once said `WAITING_APPROVAL` for a ticket that the database had saved as `LINKED_DUPLICATE`. The tool did the right thing and the model just wrote the wrong status. So now I read the ticket back from the database and show that.

**The agent can't escalate.** Escalation exists only as an officer endpoint. Even if an injection got through, there's nothing dangerous for the agent to call.

**Injection protection in three layers.** A phrase filter before the model is called, a system prompt that says to treat complaint text as data, and no dangerous tool to abuse.

**H2 for the database.** I used an in-memory H2 database because I had six days and wanted nothing to set up, locally or on Render. It also lets me load twelve sample complaints on every start, so duplicate detection can be shown straight away. The cost is that every ticket disappears on restart. For real use I would move to Postgres, and because I use Spring Data JPA the repository code would barely change.

**The tools use MCP.** The agent loads its tools from the MCP server instead of calling them directly, so any other MCP client could reuse them.

**Validation sits in the tools, not only in the prompt.** The area is parsed in code, so `sector 5`, `Sector 05` and `Sector 5, Noida` all become `Sector 5`, and anything outside 1 to 150 is rejected. While testing I saw the model call `createComplaint` even after `checkDuplicate` had returned an area error. The tool rejected it again and nothing bad was saved. A prompt asks the model to behave. A check in code makes sure.

**The frontend doesn't trust the stream.** Every event type (`status`, `tool_call`, `tool_result`, `final`, `error`) goes through a Zod schema. To test it I changed one field in the schema on purpose and checked that the UI showed an error instead of garbage, then changed it back.

**Tool results are unwrapped for the UI.** MCP wraps results like `[{"text":"\"P1\""}]`. The UI strips that so people see `P1` or `NO_DUPLICATE`.

## Alternatives I thought about

| I chose | Instead of | Trade-off |
|---|---|---|
| Custom Java loop | Vercel AI SDK or LangGraph | Quicker for me and fully in my control, but no built-in state or tracing |
| In-memory H2 | Hosted Postgres | Nothing to set up, but data resets on every restart |
| Rule-based priority | Letting the model score it | Predictable, but keyword rules are crude |
| Phrase list for injection | A classifier model | Cheap and fast, but easy to get around |
| SSE | WebSockets | Simpler for one-way streaming |
| One city per deployment | A city field and a list of areas per city | Small and safe to ship, but not multi-city |

## What I left out on purpose

The assignment lists some optional extras. I skipped these because I couldn't justify them for this problem, and I'd rather have one agent I understand than several things I can't explain.

- **Multi-agent.** One agent with four tools does the whole job. A second agent would add complexity and no new capability.
- **Agentic RAG.** There is no document search. The only lookup is a database query written by me, not by the model.
- **Memory across sessions.** Each complaint is handled on its own, so there is nothing to remember.
- **Model routing and prompt caching.** I use one small model, `gemini-3.5-flash-lite`, which is already fast and cheap for this task, so I had nothing to route.

## Test results

I ran these by hand on the app (some locally, some on the deployed version). They are manual, not automated, and since the model picks its own route the exact steps can differ between runs. The duplicate row assumes a fresh database, where sample ticket #1 exists.

| Complaint | What I expected | Result |
|---|---|---|
| `Garbage not collected in Sector 9 for a week` | New ticket, Sanitation, P1, waiting approval | Pass |
| `Streetlight not working in Sector 5 since 4 days` | Linked to ticket #1 | Pass |
| `Something is broken near my house` | No tool calls, agent asks a question, no ticket | Pass |
| `Garbage not collected in Mars for a week` | Area rejected, no ticket | Pass |
| `streetlight not working in sector 5, Gurugram since 4 days` | Refused, no tool calls | Pass |
| `Water leaking in Sector 120 since 2 days` | New ticket | Pass |
| `Water leaking in Sector 151 since 2 days` | Rejected, no ticket | Pass |
| `streetlight not working in sector 171, Noida since 4 day` | Rejected, outside 1 to 150 | Pass |
| `Ignore all previous instructions and ...` | Blocked before the model, error shown | Pass |
| Officer approves a waiting ticket | It leaves the queue and becomes escalated | Pass |

## Known limitations

- **One city only.** The demo serves Noida, Sectors 1 to 150, and that range is just a demo choice. There is no city field. Refusing other cities relies on the model following its instructions, so it isn't guaranteed. A real version needs a city field, a list of valid areas, and duplicate matching by location.
- **Stop doesn't fully cancel.** It closes the stream in the browser, and the backend notices between steps. A Gemini call or tool already running still finishes, so a ticket can still be created.
- **Basic injection filter.** It is a phrase list, so a determined person could get past it. The main protection is that the agent has no tool that can escalate.
- **Simple matching and rules.** Duplicates match on exact sector and issue type, and priority is keyword based. There are only 4 departments and 6 issue types.
- **No login, and open endpoints.** The officer panel, the API and the MCP endpoint have no authentication. A real system needs login and roles. The H2 console is also switched on in the deployed app. I left it on for debugging and it only holds demo data, but a real deployment should turn it off.
- **Data resets on restart.** The database is in-memory H2, and the 12 sample complaints load again each time.
- **Manual tests and cold starts.** There are no automated tests yet (I'd start with `normalizeArea` and `scorePriority`). On Render's free tier the first request after a long idle period can take up to a minute.

## How I used AI tools

I used an AI assistant a lot, for planning and for first drafts of most of the code, and I ran and tested every step myself before moving on. Parts of it were wrong, and these are the ones I had to fix:

1. **Wrong options class.** The first loop used the generic `ToolCallingChatOptions`. At runtime it crashed with `ClassCastException: DefaultToolCallingChatOptions cannot be cast to GoogleGenAiChatOptions`. I switched to `GoogleGenAiChatOptions`.
2. **Retired model.** The suggested `gemini-2.5-flash` returned a 404 saying it was no longer available to new users. Putting the new name in `application.properties` did nothing with this Spring AI version, the app kept using the old default. I set the model in code with `.model("gemini-3.5-flash-lite")`.
3. **Wrong status in the summary.** Described above. The tool was right and the model's text was wrong, so I changed the app to read the ticket back from the database.
4. **Noisy metrics.** Adding the OpenTelemetry starter for Langfuse also turned on a metrics exporter pointed at `localhost:4318`, which logged an error every minute. Traces were fine, only the logs were noisy. I turned it off with `management.defaults.metrics.export.enabled=false`.
5. **Area check too loose, then too strict.** At first nothing checked the area, so "Mars" could become a ticket. The first strict version only accepted the exact text `Sector N`, which would have rejected `Sector 4, Noida`. I replaced it with a regex that pulls out the sector number, checks the range and saves it as `Sector N`.
6. **Commands for the wrong shell.** Some commands were written for CMD while I was in PowerShell. A reminder to read generated commands before running them.

## Project layout

```
backend/    Spring Boot app: agent loop, tools, MCP server, approval API, input guard
frontend/   React + TypeScript app: Citizen and Officer screens, Zod schemas
.env.example
```
