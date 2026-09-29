# Stories and resume material from BuildCRM

## Story 1: the registration privilege hole

**Situation.** BuildCRM is an Express 5 and Prisma backend with role-based access control: `backend/src/auth/permissions.ts:17` maps six roles to permission strings, with `SYSTEM_ADMIN` receiving all of them by spread. Public self-registration was open at `POST /api/auth/register`.

**Task.** Before adding any resource behind the auth gate, confirm the gate itself could not be walked around from the public side.

**Action.** I traced the register route from `backend/src/modules/auth/auth.routes.ts:28` into the service and found the request body's `role` reaching `prisma.user.create` untouched, which meant a single unauthenticated POST could mint a `SYSTEM_ADMIN`. I closed it at two independent layers instead of one. The schema now declares `role: z.unknown().optional()` and fails it in a `superRefine` with the message "role cannot be set during registration" (`backend/src/modules/auth/auth.schemas.ts:9`), so the HTTP boundary refuses the key with a named error on the `role` path. The service hardcodes `role: "READ_ONLY"` inside the create call (`backend/src/modules/auth/auth.service.ts:66`), so a caller who reaches the service directly still cannot choose a role.

**Result.** Two tests pin both layers: `backend/src/app.test.ts:43` asserts the exact refusal message and that `prismaMock.user.create` was never called, and the test at `app.test.ts:59` calls `authService.register` directly with a `role` and asserts the create ran with `READ_ONLY`. The backend suite finished at 16 tests across two files, with typecheck and lint at exit code zero.

## Story 2: the first owned resource behind the gate

**Situation.** The project had authentication and a permission table but no CRUD resource using them, so the RBAC design was untested by any real endpoint.

**Task.** Build `/api/contacts` as a complete vertical slice: validation, authorization, persistence, error mapping and tests.

**Action.** Four small files under `backend/src/modules/contacts/`. The router applies `authMiddleware` to everything (`contacts.routes.ts:33`) and puts `requirePermission("contacts:write")` ahead of `validateBody` on the write routes (line 36), so a read-only caller gets 403 without learning the body shape. Writes go through `.strict()` Zod schemas; PATCH additionally refuses an empty body (`contacts.schemas.ts:15`). Updates and deletes use a conditional `prisma.contact.updateMany({ where: { id, deletedAt: null } })` (`contacts.service.ts:59` and `:66`) so the liveness check travels inside the write and a count of zero is the 404, with no read-then-write window. Delete is soft, keeping notes, tasks and opportunity references valid. Every query passes `contactSelect` (`contacts.service.ts:8`) so the API cannot publish a column nobody chose.

**Result.** Seven Supertest tests in `backend/src/modules/contacts/contacts.test.ts` cover 401 before any database call, clamped pagination, 403 on a read-only write, validation before the service, the P2003 mapping to `COMPANY_NOT_FOUND`, the count-zero 404, and a second DELETE answering 404 rather than 403.

## Story 3: refusing to overstate the evidence

**Situation.** The delivered tests replace Prisma with a hoisted mock (`contacts.test.ts:5` and `:13`), so they exercise the real Express app and real JWT signing but never a database.

**Task.** Decide what the project may claim.

**Action.** I wrote the limits into `astraupskill/VERIFICATION.md` rather than into a footnote: a passing mock cannot prove PostgreSQL constraints, durability or multi-process races. I did the same for two product gaps, that there is no `users:manage` route so administrators are provisioned by `backend/prisma/seed.ts`, and that refresh rotation and access-token revocation are not implemented. The course chapter `astraupskill/08-CRUD-CONTACTS.md` separates implemented behavior from the four suggested extensions.

**Result.** The verification record states ten total tests at the time it was written and lists every command with its exit code, and the later contacts work brought the backend suite to 16. Anyone picking the repo up knows within a page which claims are proven and which are not.

## Resume bullets

- Closed a privilege-escalation hole in public registration of a Node/Express CRM by refusing a client-supplied `role` at the Zod boundary and pinning the role in the service, covered by two regression tests asserting the refusal message and the service-level default.
- Built the `/api/contacts` CRUD slice on Express 5, Prisma and Zod with role-gated writes, validated pagination bounds of 1 to 100, soft delete and an output allowlist, verified by 7 Supertest cases.
- Removed a read-then-write race from update and delete by moving the liveness predicate into a conditional `updateMany` and treating a zero row count as the 404.
- Mapped Prisma error code P2003 on an unknown company reference to a 400 with the code `COMPANY_NOT_FOUND`, replacing a 500 with an actionable client error.
- Documented test coverage limits, admin provisioning through the seed script and missing token revocation in a verification record, so the backlog was explicit rather than discovered later.

## 60-second spoken summary

BuildCRM is a CRM backend: Express 5, Prisma against Postgres, Zod at the edge, Vitest with Supertest for tests, plus a small Vite frontend shell. I did two things. First I audited the public surface and found that registration passed the caller's `role` straight into the user create, so a stranger could make themselves a system admin. I fixed it twice over, once in the schema so the request is refused with a specific message, and once in the service so the role is hardcoded regardless of caller. Then I built the first real resource behind that gate, `/api/contacts`: strict validation, permission check before validation so a read-only user never learns the body shape, pagination with enforced bounds, soft delete, and updates done as a conditional `updateMany` so the row's liveness is checked inside the write instead of in a separate read. Errors are mapped deliberately, a foreign-key failure on `companyId` is a 400 with a code rather than a 500. Sixteen tests pass across two files. The honest caveat is that Prisma is mocked in those tests, so they prove routing, permissions and error mapping but not a single database constraint, and that is the first thing I would change.

## What I would do next

1. A PostgreSQL integration test for the contacts module so P2003, the `email` uniqueness constraint and the `deletedAt` predicates are proven against a real engine rather than a mock.
2. Ownership on contacts, the first exercise in `astraupskill/08-CRUD-CONTACTS.md`: an `ownerId` column set from `req.user.id`, with PATCH and DELETE requiring ownership or `opportunities:edit:any`, and a test proving the owner predicate reached `updateMany`.
3. A `users:manage` route so administrators stop coming from `backend/prisma/seed.ts`, which currently seeds one user per role starting at line 29.
4. Refresh-token rotation and a revocation path, since `astraupskill/VERIFICATION.md` records that a demoted user keeps their old role until the access token expires.
5. Replace `contains` search with a trigram or `tsvector` index, because the three OR-ed ILIKE predicates at `contacts.service.ts:23` cannot use the b-tree indexes declared at `backend/prisma/schema.prisma:101`.
