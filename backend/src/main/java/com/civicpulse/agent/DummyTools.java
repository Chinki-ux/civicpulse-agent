package com.civicpulse.agent;

import org.springframework.ai.tool.annotation.Tool;

public class DummyTools {

    @Tool(description = "Checks if a similar complaint already exists in the given area")
    public String checkDuplicate(String area, String issue) {
        if (area.toLowerCase().contains("sector 5")) {
            return "DUPLICATE_FOUND: ticket #101 already reports this issue";
        }
        return "NO_DUPLICATE";
    }
}