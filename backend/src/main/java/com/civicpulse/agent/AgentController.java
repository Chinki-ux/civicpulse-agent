package com.civicpulse.agent;

import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.google.genai.GoogleGenAiChatOptions;
import org.springframework.ai.model.tool.ToolCallingManager;
import org.springframework.ai.model.tool.ToolExecutionResult;
import org.springframework.ai.support.ToolCallbacks;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AgentController {

    private static final int MAX_STEPS = 6;

    private final ChatModel chatModel;
    private final ToolCallingManager toolCallingManager;

    public AgentController(ChatModel chatModel, ToolCallingManager toolCallingManager) {
        this.chatModel = chatModel;
        this.toolCallingManager = toolCallingManager;
    }

    @GetMapping("/test")
    public String test(@RequestParam String complaint) {
        ToolCallback[] tools = ToolCallbacks.from(new DummyTools());
        GoogleGenAiChatOptions options = GoogleGenAiChatOptions.builder()
                .model("gemini-3.5-flash-lite")
                .toolCallbacks(tools)
                .build();

        Prompt prompt = new Prompt(
                "You are a civic complaint agent. Use tools if needed. Complaint: " + complaint,
                options);
        ChatResponse response = chatModel.call(prompt);

        int step = 0;
        while (response.hasToolCalls()) {
            if (++step > MAX_STEPS) {
                return "Stopped: step limit reached";
            }
            ToolExecutionResult result = toolCallingManager.executeToolCalls(prompt, response);
            prompt = new Prompt(result.conversationHistory(), options);
            response = chatModel.call(prompt);
        }
        return response.getResult().getOutput().getText();
    }
}