# BuildCRM auth boundary course

This short course follows one real change in this repository: public registration now creates a `READ_ONLY` user, while the HTTP boundary and Express error boundary return predictable safe responses. The implementation is deliberately narrow. The Prisma schema contains many future CRM models, but this project currently exposes the auth router and a small frontend login flow. Read the chapters in order, then run the checks in `VERIFICATION.md`.

The navigation is:

1. [Codebase map](01-CODEBASE-MAP.md) traces a request from JSON parsing to Prisma.
2. [Concepts](02-CONCEPTS.md) explains trust boundaries, Zod, roles, JWTs, and error mapping.
3. [Worked change](03-WORKED-CHANGE.md) compares the original source snapshot with the repaired files.
4. [Testing and debugging](04-TESTING-AND-DEBUGGING.md) explains the actual Supertest fixture and failure diagnosis.
5. [Practice](05-PRACTICE.md) gives exercises with complete starting material.
6. [Solutions and review](06-SOLUTIONS-AND-REVIEW.md) gives matching runnable solutions and review reasoning.
7. [Trace lab](07-TRACE-LAB.md) provides a request trace and boundary checklist.
8. [Verification](VERIFICATION.md) records finite commands and honest test limits.

Useful source links are [`backend/src/app.ts`](../backend/src/app.ts), [`auth.routes.ts`](../backend/src/modules/auth/auth.routes.ts), [`auth.schemas.ts`](../backend/src/modules/auth/auth.schemas.ts), [`auth.service.ts`](../backend/src/modules/auth/auth.service.ts), and the executable regression file [`backend/src/app.test.ts`](../backend/src/app.test.ts). The `snapshots` folder contains byte-exact copies of the original app, route, schema, service, and test files. Those copies are evidence of the starting point; the active source is the parent `backend` folder.

The tests mock `./db/prisma.js`, so they prove route and service behavior without contacting Postgres. Prisma validation and client generation are separate checks. A successful build proves TypeScript and module wiring; it does not prove a live database, token revocation, refresh rotation, browser login, or provisioning of administrators. The existing `docs/upskill` material remains available as broader project context, while this course concentrates on the repaired auth seam.

Practice answers use Vitest syntax already installed in the backend. Copy an example into `backend/src/app.test.ts` only when the surrounding fixture and imports are present. Every code sample labels whether it is executable in this repository or an intentionally reduced sketch.

## Chapter 8: the house behind the gate

[08-CRUD-CONTACTS.md](08-CRUD-CONTACTS.md) implements one owned resource (`/api/contacts`) end to end through the auth gate: validation, role check, 404-vs-403, pagination, soft delete, conditional writes. Run its tests with `npx vitest run src/modules/contacts/contacts.test.ts` from `backend/`.
