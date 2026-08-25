# Post-mortem: Near-Miss Cert Expiry — 2025-11-19

**Impact:** none customer-facing (caught 36h before expiry); 4h of on-call toil.
**Severity:** SEV-3 · **Incident:** INC-2025-1119 · **Author:** ravi.p

## Summary
The edge wildcard certificate nearly expired the week before Black Friday.
cert-manager renewals had failed silently for 9 days after a Route53
credential rotation invalidated the DNS-01 solver secret. The expiry alert
fired at T-36h and was caught by a human; automated renewal recovery was
manual: fix the solver credential, force renewal, verify chain.

## Root cause
Credential rotation replaced the Route53 access key but did not update the
cert-manager solver secret. Renewal errors were logged by cert-manager only —
no alert existed on `CertificateRequest` failure counts.

## Lessons
- Any credential rotation needs a downstream-dependency checklist.
- Silent-failure loops need their own alerts, not log lines.
- Forced renewal (`cert-manager renew --force`) is idempotent and safe; the
  "TLS Certificate Expiry" runbook captures this correctly.

## Action items
| # | Item | Status |
|---|------|--------|
| 1 | Alert on cert-manager challenge failures >2 in 1h | done |
| 2 | Rotation runbook includes solver-secret update step | done |
| 3 | Quarterly cert-expiry game day | recurring |
