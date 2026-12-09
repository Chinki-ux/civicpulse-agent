package com.civicpulse.agent;

import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;

@Component
public class SeedData implements CommandLineRunner {

    private final ComplaintRepository repository;

    public SeedData(ComplaintRepository repository) {
        this.repository = repository;
    }

    @Override
    public void run(String... args) {
        if (repository.count() > 0) {
            return;
        }
        add("Streetlight not working for 3 days", "Sector 5", "streetlight", "P2", "Electricity Department");
        add("Big pothole near the market causing accidents", "Sector 5", "road", "P1", "Roads Department");
        add("No water supply since yesterday morning", "Sector 7", "water", "P1", "Water Department");
        add("Garbage heap not cleared for a week", "Sector 3", "garbage", "P2", "Sanitation Department");
        add("Sewage overflowing on main road", "Sector 7", "sewage", "P0", "Sanitation Department");
        add("Transformer sparking near the park", "Sector 2", "electricity", "P0", "Electricity Department");
        add("Road completely broken after rain", "Sector 3", "road", "P2", "Roads Department");
        add("Low water pressure in the morning", "Sector 5", "water", "P3", "Water Department");
        add("Streetlights off on the entire lane", "Sector 8", "streetlight", "P2", "Electricity Department");
        add("Dustbins overflowing near school", "Sector 8", "garbage", "P2", "Sanitation Department");
        add("Open manhole on the footpath", "Sector 2", "road", "P0", "Roads Department");
        add("Dirty water coming from taps", "Sector 3", "water", "P1", "Water Department");
    }

    private void add(String text, String area, String issueType, String priority, String department) {
        Complaint c = new Complaint();
        c.setText(text);
        c.setArea(area);
        c.setIssueType(issueType);
        c.setPriority(priority);
        c.setDepartment(department);
        c.setStatus("OPEN");
        repository.save(c);
    }
}