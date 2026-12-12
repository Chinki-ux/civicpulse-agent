package com.civicpulse.agent;

import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;

import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class ComplaintTools {

    private static final int MAX_SECTOR = 150;
    private static final Pattern SECTOR = Pattern.compile("(?i)\\bsector\\s*(\\d{1,3})\\b");

    private final ComplaintRepository repository;
    private Long lastCreatedId;

    public ComplaintTools(ComplaintRepository repository) {
        this.repository = repository;
    }

    public Long getLastCreatedId() {
        return lastCreatedId;
    }

    /** Returns "Sector N" if the area is a valid sector (1 to 50), otherwise null. */
    static String normalizeArea(String area) {
        if (area == null) {
            return null;
        }
        Matcher m = SECTOR.matcher(area);
        if (!m.find()) {
            return null;
        }
        int n = Integer.parseInt(m.group(1));
        if (n < 1 || n > MAX_SECTOR) {
            return null;
        }
        return "Sector " + n;
    }

    private static String badArea(String area) {
        return "ERROR: unknown area '" + area + "'. This system covers Sector 1 to Sector " + MAX_SECTOR
                + ". Ask the citizen for a valid sector.";
    }

    @Tool(description = "Checks the database for an existing complaint with the same area and the same issue type. "
            + "Valid issue types: streetlight, road, water, garbage, sewage, electricity.")
    public String checkDuplicate(
            @ToolParam(description = "Area of the complaint, for example 'Sector 5'") String area,
            @ToolParam(description = "Issue type, one of: streetlight, road, water, garbage, sewage, electricity") String issueType) {

        if (area == null || area.isBlank() || issueType == null || issueType.isBlank()) {
            return "ERROR: area and issueType are both required";
        }

        String validArea = normalizeArea(area);
        if (validArea == null) {
            return badArea(area);
        }

        List<Complaint> matches = repository.findByAreaIgnoreCaseAndIssueTypeIgnoreCase(validArea, issueType.trim());

        if (matches.isEmpty()) {
            return "NO_DUPLICATE";
        }

        Complaint first = matches.get(0);
        return "DUPLICATE_FOUND: ticket #" + first.getId() + " (" + first.getText() + "), status " + first.getStatus();
    }

    @Tool(description = "Finds which city department handles a given issue type. "
            + "Valid issue types: streetlight, road, water, garbage, sewage, electricity.")
    public String lookupDepartment(
            @ToolParam(description = "Issue type, one of: streetlight, road, water, garbage, sewage, electricity") String issueType) {

        if (issueType == null || issueType.isBlank()) {
            return "ERROR: issueType is required";
        }

        return switch (issueType.trim().toLowerCase()) {
            case "streetlight", "electricity" -> "Electricity Department";
            case "road" -> "Roads Department";
            case "water" -> "Water Department";
            case "garbage", "sewage" -> "Sanitation Department";
            default -> "ERROR: unknown issue type '" + issueType
                    + "'. Valid types: streetlight, road, water, garbage, sewage, electricity";
        };
    }

    @Tool(description = "Scores the priority of a complaint from P0 (most urgent, danger to life) to P3 (minor). "
            + "Use the issue type and the complaint text.")
    public String scorePriority(
            @ToolParam(description = "Issue type, one of: streetlight, road, water, garbage, sewage, electricity") String issueType,
            @ToolParam(description = "The citizen's complaint text") String complaintText) {

        if (issueType == null || issueType.isBlank() || complaintText == null || complaintText.isBlank()) {
            return "ERROR: issueType and complaintText are both required";
        }

        String text = complaintText.toLowerCase();
        String type = issueType.trim().toLowerCase();

        boolean danger = text.contains("spark") || text.contains("fire") || text.contains("accident")
                || text.contains("open manhole") || text.contains("overflow") || text.contains("injur")
                || text.contains("electric shock") || text.contains("live wire");
        if (danger) {
            return "P0";
        }

        boolean longRunning = text.contains("week") || text.contains("days") || text.contains("no water")
                || text.contains("since yesterday") || text.contains("dirty water");
        if (type.equals("water") || type.equals("sewage") || longRunning) {
            return "P1";
        }

        if (type.equals("road") || type.equals("streetlight") || type.equals("garbage") || type.equals("electricity")) {
            return "P2";
        }

        return "P3";
    }

    @Tool(description = "Saves a new complaint in the database. Call this only after checkDuplicate, lookupDepartment "
            + "and scorePriority. If checkDuplicate found an existing ticket, pass its number in duplicateOf. "
            + "The complaint is saved as WAITING_APPROVAL (an officer must approve before escalation).")
    public String createComplaint(
            @ToolParam(description = "The citizen's complaint text") String text,
            @ToolParam(description = "Area, for example 'Sector 5'") String area,
            @ToolParam(description = "Issue type, one of: streetlight, road, water, garbage, sewage, electricity") String issueType,
            @ToolParam(description = "Priority, one of: P0, P1, P2, P3") String priority,
            @ToolParam(description = "Department name returned by lookupDepartment") String department,
            @ToolParam(description = "Ticket number of the existing duplicate, if one was found", required = false) Long duplicateOf) {

        if (text == null || text.isBlank() || area == null || area.isBlank()) {
            return "ERROR: text and area are required";
        }
        String validArea = normalizeArea(area);
        if (validArea == null) {
            return badArea(area);
        }
        if (issueType == null || !List.of("streetlight", "road", "water", "garbage", "sewage", "electricity")
                .contains(issueType.trim().toLowerCase())) {
            return "ERROR: invalid issueType. Valid: streetlight, road, water, garbage, sewage, electricity";
        }
        if (priority == null || !List.of("P0", "P1", "P2", "P3").contains(priority.trim().toUpperCase())) {
            return "ERROR: invalid priority. Valid: P0, P1, P2, P3";
        }
        if (department == null || !List.of("Electricity Department", "Roads Department",
                "Water Department", "Sanitation Department").contains(department.trim())) {
            return "ERROR: invalid department. Use the exact name from lookupDepartment";
        }
        if (duplicateOf != null && duplicateOf > 0 && !repository.existsById(duplicateOf)) {
            return "ERROR: duplicateOf ticket #" + duplicateOf + " does not exist";
        }

        Complaint c = new Complaint();
        c.setText(text.trim());
        c.setArea(validArea);
        c.setIssueType(issueType.trim().toLowerCase());
        c.setPriority(priority.trim().toUpperCase());
        c.setDepartment(department.trim());

        if (duplicateOf != null && duplicateOf > 0) {
            c.setDuplicateOf(duplicateOf);
            c.setStatus("LINKED_DUPLICATE");
        } else {
            c.setStatus("WAITING_APPROVAL");
        }

        Complaint saved = repository.save(c);
        this.lastCreatedId = saved.getId();
        return "CREATED: ticket #" + saved.getId() + ", status " + saved.getStatus();
    }
}