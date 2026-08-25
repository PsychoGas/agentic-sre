# Runbook: Generic Alert Triage

**Applies to:** any unclassified alert
**Owner:** platform-oncall · **Last reviewed:** 2026-06-15 by dana.k

## Purpose
First 10 minutes for any alert not covered by a specific runbook. Optimize for
scope containment before root-causing.

## Steps
1. **Acknowledge** the page. Silence duplicates via fingerprint, not manually.
2. **Scope**: one instance or fleet-wide? One region? Use the fleet dashboard.
3. **Blast radius**: check the SLO dashboard for user-facing impact.
4. **Recent changes**: deploys, config pushes, credential rotations in the
   last 4 hours explain most incidents (see postmortems 2026-03-14, 2026-05-02).
5. **Contain** first (scale, restart, shed load) — diagnose after stabilization.
6. **Communicate**: status page update if user-visible, then incident channel.

## Classification
- Hardware/infra → data-oncall
- App code behavior → app-oncall + owning team
- Edge/TLS/network → platform-oncall

## Anti-patterns
- Do not restart things at random. Each restart destroys forensic state.
- Do not chase metrics past 30 minutes of history before containing.
- Never disable an alert to stop noise during an active incident.
