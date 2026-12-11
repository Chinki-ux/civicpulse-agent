package com.civicpulse.agent;

import io.modelcontextprotocol.client.McpSyncClient;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.ToolResponseMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.google.genai.GoogleGenAiChatOptions;
import org.springframework.ai.mcp.SyncMcpToolCallbackProvider;
import org.springframework.ai.model.tool.ToolCallingManager;
import org.springframework.ai.model.tool.ToolExecutionResult;
import org.springframework.ai.support.ToolCallbacks;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@RestController
public class AgentStreamController {

    private static final int MAX_STEPS = 6;
    private static final Pattern CREATED = Pattern.compile("CREATED: ticket #(\\d+)");

    private final ChatModel chatModel;
    private final ToolCallingManager toolCallingManager;
    private final ComplaintRepository repository;
    private final List<McpSyncClient> mcpClients;
    private final ExecutorService executor = Executors.newCachedThreadPool();

    public AgentStreamController(ChatModel chatModel,
                                 ToolCallingManager toolCallingManager,
                                 ComplaintRepository repository,
                                 List<McpSyncClient> mcpClients) {
        this.chatModel = chatModel;
        this.toolCallingManager = toolCallingManager;
        this.repository = repository;
        this.mcpClients = mcpClients;
    }

    @GetMapping(value = "/api/agent/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(@RequestParam String complaint) {
        SseEmitter emitter = new SseEmitter(120_000L);
        AtomicBoolean cancelled = new AtomicBoolean(false);
        emitter.onCompletion(() -> cancelled.set(true));
        emitter.onTimeout(() -> cancelled.set(true));
        emitter.onError(e -> cancelled.set(true));
        executor.submit(() -> run(complaint, emitter, cancelled));
        return emitter;
    }

    private void run(String complaint, SseEmitter emitter, AtomicBoolean cancelled) {
        try {
            String blocked = InputGuard.check(complaint);
            if (blocked != null) {
                send(emitter, "error", Map.of("message", blocked));
                emitter.complete();
                return;
            }

            ToolCallback[] tools;
            String toolSource;
            try {
                tools = SyncMcpToolCallbackProvider.builder().mcpClients(mcpClients).build().getToolCallbacks();
                if (tools.length == 0) {
                    throw new IllegalStateException("MCP server returned no tools");
                }
                toolSource = "MCP server (" + tools.length + " tools)";
            } catch (Exception e) {
                System.out.println(">>> MCP failed, using local tools: " + e);
                tools = ToolCallbacks.from(new ComplaintTools(repository));
                toolSource = "local fallback (MCP unavailable)";
            }

            GoogleGenAiChatOptions options = GoogleGenAiChatOptions.builder()
                    .model("gemini-3.5-flash-lite")
                    .toolCallbacks(List.of(tools))
                    .build();

            send(emitter, "status", Map.of("message", "Agent started. Tools loaded from " + toolSource));
            Prompt prompt = new Prompt(AgentController.SYSTEM_PROMPT + "\n\nCitizen complaint: " + complaint, options);
            ChatResponse response = chatModel.call(prompt);

            Long ticketId = null;
            int step = 0;
            while (response.hasToolCalls()) {
                if (cancelled.get()) {
                    return;
                }
                if (++step > MAX_STEPS) {
                    send(emitter, "error", Map.of("message", "Stopped: step limit reached"));
                    emitter.complete();
                    return;
                }
                for (var call : response.getResult().getOutput().getToolCalls()) {
                    send(emitter, "tool_call", Map.of(
                            "step", step,
                            "tool", call.name(),
                            "arguments", String.valueOf(call.arguments())));
                }

                ToolExecutionResult result = toolCallingManager.executeToolCalls(prompt, response);

                List<Message> history = result.conversationHistory();
                Message last = history.get(history.size() - 1);
                if (last instanceof ToolResponseMessage toolMessage) {
                    for (var r : toolMessage.getResponses()) {
                        String data = String.valueOf(r.responseData());
                        Matcher m = CREATED.matcher(data);
                        if (m.find()) {
                            ticketId = Long.parseLong(m.group(1));
                        }
                        send(emitter, "tool_result", Map.of(
                                "step", step,
                                "tool", r.name(),
                                "result", data));
                    }
                }

                prompt = new Prompt(history, options);
                response = chatModel.call(prompt);
            }

            String agentText = response.getResult().getOutput().getText();
            String finalMessage = agentText;
            if (ticketId != null) {
                finalMessage = repository.findById(ticketId)
                        .map(c -> "Ticket #" + c.getId()
                                + " | Area: " + c.getArea()
                                + " | Department: " + c.getDepartment()
                                + " | Priority: " + c.getPriority()
                                + " | Status: " + c.getStatus()
                                + (c.getDuplicateOf() != null ? " | Duplicate of: #" + c.getDuplicateOf() : ""))
                        .orElse(agentText);
            }
            send(emitter, "final", Map.of("message", String.valueOf(finalMessage)));
            emitter.complete();
        } catch (Exception e) {
            try {
                send(emitter, "error", Map.of("message", "Something went wrong. Please try again."));
            } catch (Exception ignored) {
            }
            emitter.complete();
        }
    }

    private void send(SseEmitter emitter, String eventName, Map<String, Object> data) {
        try {
            emitter.send(SseEmitter.event().name(eventName).data(data));
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}