# Flashcards: BuildCRM

Cover the right column. Paths are relative to the repository root.

| Question | Answer |
|---|---|
| Which file mounts the contacts router, and at what path? | `backend/src/app.ts:53`, `app.use("/api/contacts", contactsRouter)` |
| What is the soft-delete column on `Contact`? | `deletedAt DateTime?`, `backend/prisma/schema.prisma:94` |
| Which three columns are indexed on `Contact`? | `companyId`, `email`, `lastName`, `schema.prisma:101` to `:103` |
| What message does the register schema use to refuse a role? | "role cannot be set during registration", `backend/src/modules/auth/auth.schemas.ts:11` |
| Which Zod construct produces that refusal? | `superRefine` adding a custom issue on path `["role"]`, `auth.schemas.ts:9` |
| What is the second defence against privilege escalation? | `role: "READ_ONLY"` hardcoded in the create call at `backend/src/modules/auth/auth.service.ts:66` |
| Which test asserts the refusal message? | `backend/src/app.test.ts:43` |
| Which test proves a direct service caller cannot pick a role? | `app.test.ts:59`, calling `authService.register` with an extra `role` |
| Permission string gating contact writes | `contacts:write`, declared at `backend/src/auth/permissions.ts:12` |
| Which roles hold `contacts:write`? | `SALES_MANAGER`, `SALES_REP`, `ACCOUNT_MANAGER` explicitly, plus `SYSTEM_ADMIN` by spread at `permissions.ts:18` |
| What permissions does `READ_ONLY` have? | None; empty array at `permissions.ts:46` |
| What does `hasPermission` return for an unknown role? | `false`, via `?? false` at `permissions.ts:50` |
| Status and code when the Authorization header is missing | 401 `AUTH_REQUIRED`, `backend/src/middleware/auth.middleware.ts:10` |
| Status and code when the JWT fails verification | 401 `INVALID_ACCESS_TOKEN`, `auth.middleware.ts:25` |
| Status and code from `requirePermission` on a denied role | 403 `FORBIDDEN`, `backend/src/middleware/requirePermission.middleware.ts:13` |
| Order of middleware on `POST /api/contacts` | `authMiddleware`, `requirePermission`, `validateBody`, controller, `contacts.routes.ts:36` |
| Why authorization before validation? | A denied caller gets 403 without learning the valid body shape |
| What does `validateBody` do after a successful parse? | Replaces `req.body` with `result.data`, `contacts.routes.ts:17` |
| Shape of a validation failure response | `{ message: "Validation failed", errors: <flatten()> }`, `contacts.routes.ts:15` |
| Which handler turns a query-string `ZodError` into a 400? | `zodQueryErrors`, `contacts.routes.ts:23` |
| Where is the list query parsed? | `listContactsQuerySchema.parse(req.query)` in `backend/src/modules/contacts/contacts.controller.ts:8` |
| Bounds on `pageSize` | Integer 1 to 100, default 20, `contacts.schemas.ts:22` |
| Bounds and default on `page` | Integer minimum 1, default 1, `contacts.schemas.ts:21` |
| `pageSize=500`: clamp or error? | 400 validation error, asserted at `contacts.test.ts:36` |
| Requesting a page past the end | 200 with an empty `items`; `pageCount` floors at 1 via `Math.max`, `contacts.service.ts:37` |
| Keys returned by the list endpoint | `items`, `page`, `pageSize`, `total`, `pageCount` |
| What makes PATCH with `{}` a 400? | The `.refine` requiring at least one defined field, `contacts.schemas.ts:15` |
| Why is `createContactSchema` `.strict()`? | An unknown key is a 400 instead of a silently dropped field, `contacts.schemas.ts:12` |
| Name of the output allowlist and its location | `contactSelect`, `contacts.service.ts:8` |
| How many fields does `contactSelect` publish? | Nine: id, firstName, lastName, email, phone, jobTitle, companyId, createdAt, updatedAt |
| Prisma call used by update and delete | `prisma.contact.updateMany` with `where: { id, deletedAt: null }`, `contacts.service.ts:59` and `:66` |
| What does a count of 0 from `updateMany` mean? | 404 via `notFound()`, `contacts.service.ts:60` |
| Why `updateMany` rather than `findFirst` then `update`? | The liveness predicate rides inside the single UPDATE, so no read-then-write window |
| Status and code for an unknown or deleted contact | 404 `CONTACT_NOT_FOUND`, `contacts.service.ts:15` |
| Why 404 and not 403 for a deleted row? | Every caller reaching the service may read contacts; splitting the cases would let a client enumerate ids |
| Prisma error code for a bad `companyId`, and its mapping | `P2003` becomes 400 `COMPANY_NOT_FOUND`, `contacts.service.ts:50` |
| Status returned by a successful DELETE | 204 with no body, `contacts.controller.ts:26` |
| Status returned by a successful POST | 201, `contacts.controller.ts:17` |
| How does search work, and what is its cost? | Three OR-ed `contains` with `mode: "insensitive"` (`contacts.service.ts:23`), which is ILIKE `%term%` and cannot use the b-tree indexes |
| Why are `count` and `findMany` in one `Promise.all`? | One round trip instead of two; the cost is that they are not a single snapshot, `contacts.service.ts:28` |
| What does `asyncHandler` prevent? | A rejected promise becoming an unhandled rejection instead of reaching the error handler at `app.ts:55` |
| How does the error handler treat malformed JSON? | 400 `MALFORMED_JSON`, `app.ts:59` |
| Fallback when an unmapped error reaches the handler | 500 `{ message: "Internal server error" }`, `app.ts:70` |
| How is Prisma replaced in tests? | `vi.hoisted` builds `prismaMock`, then `vi.mock("../../db/prisma.js", ...)`, `contacts.test.ts:5` and `:13` |
| Why the `.js` suffix in the mock specifier? | It must match the specifier the source imports, `contacts.service.ts:3` |
| Total tests in the backend suite | 16 across two files: 9 in `app.test.ts`, 7 in `contacts.test.ts` |
| Command to run only the contacts tests | `npx vitest run src/modules/contacts/contacts.test.ts` from `backend/` |
| What the test suite cannot prove | Any PostgreSQL behavior: constraints, real P2003, durability, concurrent writes; stated in `astraupskill/VERIFICATION.md` |
| How are administrators created? | `backend/prisma/seed.ts`, which seeds one user per role starting at line 29; there is no `users:manage` route |
| Which auth features are not implemented? | Refresh rotation and access-token revocation; refresh records use a fixed seven-day expiry, `auth.service.ts:105` onward |
| Two health endpoints and their difference | `/health` answers without the database (`app.ts:24`); `/health/db` runs `SELECT 1` (`app.ts:32`) |
