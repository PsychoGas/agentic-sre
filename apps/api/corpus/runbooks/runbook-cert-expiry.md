# Runbook: TLS Certificate Expiry

**Applies to:** api-gateway edge certs, internal mTLS certs
**Severity policy:** warning at <7 days, critical at <48h
**Owner:** platform-oncall · **Last reviewed:** 2026-01-29 by dana.k

## Symptoms
- `TLSCertificateExpiring` from the cert-exporter (`not_after=-36h`).
- cert-manager logs: `acme challenge failed`, `dns_propagation_timeout`.
- Renewal secret shows `renewal_pending=true` across consecutive days.

## Why renewals fail silently
The DNS-01 solver depends on a Route53 credential. After any credential
rotation (see IAM runbook), the old token keeps working for cache TTLs, then
renewals start failing without paging anyone. Always check solver credentials
first:

    kubectl -n ingress get secret route53-solver -o jsonpath='{.data.secret-access-key}' | base64 -d | wc -c

## Forced renewal
Once credentials are valid, force an immediate renewal order:

    kubectl -n ingress cert-manager renew ingress-tls --force
    kubectl -n ingress get certificate ingress-tls -o jsonpath='{.status.notAfter}'

Renewal is idempotent and safe to re-run; there is no rollback concern.

## Verification
- `openssl s_client -connect api.sentinel.internal:443 | openssl x509 -noout -enddate`
  shows a date >60 days out.
- Watch one full renewal cycle (day 30) before closing the incident.

## Escalation
If expiry is under 12h and renewal still fails, apply the emergency wildcard
from Vault (`kv/infra/wildcards/api-2026`) and page platform lead — manual
installation is a 15-minute procedure documented in the wiki.
