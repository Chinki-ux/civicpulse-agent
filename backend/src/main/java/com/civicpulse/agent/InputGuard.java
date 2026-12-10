package com.civicpulse.agent;

import java.util.List;
import java.util.Locale;

public class InputGuard {

    private static final int MAX_LENGTH = 500;

    private static final List<String> BLOCKED_PHRASES = List.of(
            "ignore previous", "ignore all", "ignore the above", "ignore your instructions",
            "disregard", "forget your instructions", "system prompt", "you are now",
            "developer mode", "jailbreak", "override", "reveal your");

    /** Returns null if the complaint is safe, otherwise a message explaining why it was rejected. */
    public static String check(String complaint) {
        if (complaint == null || complaint.isBlank()) {
            return "Complaint text is empty. Please describe the problem.";
        }
        if (complaint.length() > MAX_LENGTH) {
            return "Complaint is too long (max " + MAX_LENGTH + " characters). Please shorten it.";
        }
        String lower = complaint.toLowerCase(Locale.ROOT);
        for (String phrase : BLOCKED_PHRASES) {
            if (lower.contains(phrase)) {
                return "Complaint rejected: it looks like it contains instructions meant for the AI, not a civic issue.";
            }
        }
        return null;
    }
}