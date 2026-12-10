package com.civicpulse.agent;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ComplaintRepository extends JpaRepository<Complaint, Long> {

    List<Complaint> findByAreaIgnoreCaseAndIssueTypeIgnoreCase(String area, String issueType);
    List<Complaint> findByStatus(String status);
}