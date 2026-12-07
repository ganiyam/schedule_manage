# Security Review

Review date: 2026-12-07

## Remediation status

Updated: 2026-12-07

- Finding 1: Login throttling now keys off Vercel's validated
  `x-vercel-forwarded-for` header. The in-memory limiter is still best-effort
  and is not shared across serverless instances.
- Finding 2: Sessions now have server-checked expiry and are stored in
  `work_auth_sessions` so logout can revoke them. Run
  [supabase/auth_sessions.sql](./supabase/auth_sessions.sql) once in Supabase;
  production authentication fails closed until the table is available.
- Finding 3: CSV formula-leading values are prefixed with a text marker before
  CSV quoting.

## Scope

Reviewed authentication and session handling, API input and authorization paths,
data storage references, CSV export, and deployment configuration. Secret values
in local environment files were not inspected.

## Findings before remediation

### 1. Forwarded client IP can be spoofed for login throttling

**Severity:** Medium
**Confidence:** 8/10
**Location:** [app/api/login/route.ts:20](./app/api/login/route.ts#L20)

The login failure counter uses the first `X-Forwarded-For` value as its key.
If the production proxy accepts a client-supplied value without replacing or
sanitizing it, an attacker can rotate that value to obtain separate counters
and evade the per-key attempt limit.

**Recommendation:** Use a client IP value that the hosting platform or trusted
ingress explicitly sanitizes. Verify the deployed proxy behavior rather than
trusting an arbitrary forwarded header.

### 2. Logout does not revoke copied session cookies

**Severity:** Medium
**Confidence:** 9/10
**Location:** [app/api/logout/route.ts:8](./app/api/logout/route.ts#L8),
[middleware.ts:32](./middleware.ts#L32), [auth.ts:3](./auth.ts#L3)

The session cookie is a deterministic HMAC derived from the shared password.
Logout only expires the cookie in the current browser; the server has no
revocation record or server-checked expiration. A copied cookie can therefore
be replayed until the password changes.

**Recommendation:** Use random session identifiers backed by revocable
server-side session state, with server-enforced expiration and rotation.

### 3. CSV export can carry spreadsheet formulas

**Severity:** Medium
**Confidence:** 8/10
**Location:** [app/lib.ts:118](./app/lib.ts#L118),
[app/page.tsx:210](./app/page.tsx#L210)

CSV fields are quoted and embedded quotes are escaped, but values beginning
with spreadsheet formula characters such as `=`, `+`, `-`, or `@` are not
neutralized. Opening a crafted export in spreadsheet software may evaluate
those cells as formulas.

**Recommendation:** Neutralize formula-leading cell values before CSV quoting
and validate the behavior in the spreadsheet applications users rely on.

## Additional hardening recommendations

These are defense-in-depth suggestions, not confirmed exploitable findings:

- Add and validate appropriate security headers, including Content Security
  Policy, HSTS, `X-Content-Type-Options`, frame protection, and Referrer Policy.
- Base the cookie `Secure` attribute on a trusted HTTPS/proxy signal; do not
  rely on an untrusted forwarded-protocol header.
