package com.civicpulse.agent;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/complaints")
public class ComplaintController {

    private final ComplaintRepository repository;

    public ComplaintController(ComplaintRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Complaint> list() {
        return repository.findAll();
    }

    @GetMapping("/pending")
    public List<Complaint> pending() {
        return repository.findByStatus("WAITING_APPROVAL");
    }

    @PostMapping("/{id}/approve")
    public ResponseEntity<?> approve(@PathVariable Long id) {
        return changeStatus(id, "ESCALATED");
    }

    @PostMapping("/{id}/reject")
    public ResponseEntity<?> reject(@PathVariable Long id) {
        return changeStatus(id, "REJECTED");
    }

    private ResponseEntity<?> changeStatus(Long id, String newStatus) {
        Complaint c = repository.findById(id).orElse(null);
        if (c == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body("Ticket #" + id + " not found");
        }
        if (!"WAITING_APPROVAL".equals(c.getStatus())) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body("Ticket #" + id + " is " + c.getStatus() + ", only WAITING_APPROVAL can be changed");
        }
        c.setStatus(newStatus);
        return ResponseEntity.ok(repository.save(c));
    }
}