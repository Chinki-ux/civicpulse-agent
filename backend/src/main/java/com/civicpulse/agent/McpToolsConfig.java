package com.civicpulse.agent;

import org.springframework.ai.support.ToolCallbacks;
import org.springframework.ai.tool.ToolCallbackProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;

@Configuration
public class McpToolsConfig {

    @Bean
    public ToolCallbackProvider complaintToolProvider(ComplaintRepository repository) {
        return ToolCallbackProvider.from(List.of(ToolCallbacks.from(new ComplaintTools(repository))));
    }
}