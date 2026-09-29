# Interview questions on BuildCRM

26 questions. Each technical answer points at a file and line you can open while you talk. Paths are relative to the repository root.

## Screening

**S1 (junior). Describe the data model you worked in.**
Postgres through Prisma. `backend/prisma/schema.prisma:83` starts `model Contact`: a uuid id, `firstName`/`lastName` required, `email`, `phone`, `jobTitle` and `companyId` nullable, `createdAt`/`updatedAt` timestamps, and `deletedAt DateTime?` at line 94 which is the soft-delete marker. A contact optionally belongs to a `Company` and owns `opportunities`, `notes`, `tasks` and `activities`. Three indexes exist: `companyId`, `email` and `lastName`, and the last one matters because list ordering is by last name. The user side has `User` with a role string and `RefreshToken` rows.

**S2 (junior). Walk a POST /api/contacts request from socket to response.**
`backend/src/app.ts:21` parses JSON, `app.ts:53` mounts `contactsRouter` at `/api/contacts`. In `backend/src/modules/contacts/contacts.routes.ts:33` the router applies `authMiddleware` to everything, then line 36 chains `requirePermission("contacts:write")`, `validateBody(createContactSchema)` and the controller. The controller at `contacts.controller.ts:17` calls the service and answers 201. `contacts.service.ts:47` runs `prisma.contact.create` with `select: contactSelect`. Anything thrown lands in the error handler at `app.ts:55`.

**S3 (junior). Which boundary validates, and what does it refuse?**
`validateBody` in `contacts.routes.ts:11` runs `schema.safeParse(req.body)` and replaces `req.body` with `result.data` on line 17, so downstream code sees parsed, trimmed, stripped input and never the raw body. The schema is `.strict()` (`contacts.schemas.ts:12`), so an unknown key such as `passwordHash` is a 400 rather than a silently ignored field.

**S4 (junior). What does a validation failure look like on the wire?**
400 with `{ message: "Validation failed", errors: <zod flatten()> }` from `contacts.routes.ts:15`. Query-string failures take a different path: the controller parses the query inline at `contacts.controller.ts:8`, so the `ZodError` is thrown, and `zodQueryErrors` at `contacts.routes.ts:23` converts it into the same 400 shape before the generic handler can turn it into a 500.

**S5 (mid). How is authorization modelled?**
Roles map to permission strings in `backend/src/auth/permissions.ts:17`. `SYSTEM_ADMIN` gets every permission by spread on line 18; `SALES_MANAGER`, `SALES_REP` and `ACCOUNT_MANAGER` each list `contacts:write` explicitly (lines 28, 36, 43); `EXECUTIVE_VIEWER` has only `dashboard:view` and `READ_ONLY` has an empty array at line 46. `hasPermission` at line 49 is a lookup plus `includes`, with `?? false` so an unknown role is denied rather than crashing.

**S6 (mid). Why does authorization run before body validation?**
Order in `contacts.routes.ts:36`: `requirePermission` is listed before `validateBody`. A READ_ONLY caller gets 403 without being told what a valid body looks like, so the endpoint is not a schema oracle for people who may not use it. The test at `contacts.test.ts:45` asserts exactly that shape, including `prismaMock.contact.create` never being called.

**S7 (mid). What is the authentication mechanism?**
Bearer access tokens. `backend/src/middleware/auth.middleware.ts:9` rejects a missing or non-`Bearer` header with a 401 `AUTH_REQUIRED`, verifies the JWT at line 16, and copies `sub`, `email` and `role` onto `req.user`. A verification failure becomes 401 `INVALID_ACCESS_TOKEN` at line 25. The role travels in the token, which is the trade-off worth naming: no database read per request, but a role change does not take effect until the access token expires.

## Deep dive

**D1 (mid). Describe the security bug this project fixed.**
Public registration accepted a `role` and handed it to `prisma.user.create`, so anyone could POST themselves a `SYSTEM_ADMIN` account. The fix is two independent defences. First the schema: `backend/src/modules/auth/auth.schemas.ts:9` is a `superRefine` that adds a custom issue on path `role` with the message "role cannot be set during registration" whenever the key is present and not undefined. Second the service: `backend/src/modules/auth/auth.service.ts:66` hardcodes `role: "READ_ONLY"` in the create call, so even a caller who reaches the service directly, bypassing the router, cannot choose a role.

**D2 (mid). Why keep both defences instead of just the schema?**
The schema protects the HTTP boundary; the service protects every caller, including a future internal job or a second route that forgets to validate. `backend/src/modules/auth/auth.test.ts` does not exist; the auth suite is `backend/src/app.test.ts`, and it tests both: line 43 asserts the refusal message, and the test starting at line 59 covers a direct service caller trying to restore a role by calling `authService.register` with an extra `role` and asserting the create still used `READ_ONLY`.

**D3 (mid). Why did the schema use `z.unknown().optional()` plus `superRefine` rather than simply omitting `role`?**
A `.strict()` object already refuses unknown keys, but the generic "Unrecognized key" message tells the caller nothing. Declaring `role: z.unknown().optional()` at `auth.schemas.ts:8` and then failing it explicitly produces a named, greppable message on the `role` path, which is what the test asserts at `app.test.ts:43`. It is an intentional choice of a clear error over a shorter schema.

**D4 (mid). Explain the update path and why there is no read-then-write race.**
`contacts.service.ts:59` runs `prisma.contact.updateMany({ where: { id, deletedAt: null }, data: input })`. The predicate travels inside the single UPDATE statement, so the database decides whether the row is both present and live at the moment of the write. `result.count === 0` on line 60 becomes the 404. The alternative, `findFirst` then `update`, leaves a window where a concurrent DELETE soft-deletes the row between the two statements and the update resurrects it.

**D5 (mid). Line 61 of the service calls `this.get(id)` after the update. Why, and what does it cost?**
`updateMany` returns only a count, never the row, so a second read is needed to return the updated contact through the `contactSelect` allowlist. The cost is a second round trip and a small window: if the row is soft-deleted between the update and the re-read, the PATCH answers 404 after having actually written. Naming that honestly is the strong answer; the cheap fix is a transaction, and the fully correct fix is `update` with an optimistic-concurrency predicate once the schema has a version column.

**D6 (mid). What breaks if you delete `deletedAt: null` from line 41 of the service?**
`get` starts returning soft-deleted contacts, so a DELETE followed by a GET answers 200 instead of 404. The remove path still works, so the bug is invisible in the list endpoint (which has its own predicate at `contacts.service.ts:20`) and visible only on direct fetch. The course sets this as a deliberate red-first exercise in `astraupskill/08-CRUD-CONTACTS.md`.

**D7 (mid). Why 404 and not 403 for a soft-deleted row?**
`notFound()` at `contacts.service.ts:13` is the single answer for unknown and deleted ids. Every caller who reaches the service already has read permission, so distinguishing the two states only lets a client enumerate which ids ever existed. The delete test at `contacts.test.ts:90` pins it: the first DELETE is 204, the second is 404, not 403.

**D8 (mid). How does a foreign-key failure become a client error?**
`contacts.service.ts:50` catches `Prisma.PrismaClientKnownRequestError` with `code === "P2003"` and rethrows `AppError("Company not found", 400, "COMPANY_NOT_FOUND")`. Without that, an unknown `companyId` would be a 500 and the caller could not tell a bad request from a broken server. `contacts.test.ts:66` constructs a real `PrismaClientKnownRequestError` with `code: "P2003"` and asserts `response.body.code === "COMPANY_NOT_FOUND"`.

**D9 (mid). Pagination: what are the bounds and what happens past the end?**
`contacts.schemas.ts:21` coerces `page` to an integer with a minimum of 1 and a default of 1; line 22 bounds `pageSize` to 1..100 with a default of 20. `pageSize=500` is a 400, not a silent clamp, and `contacts.test.ts:36` carries that assertion with a comment saying so. Past the end is different: `contacts.service.ts:37` returns an empty `items` array with `pageCount: Math.max(1, ...)`, so page 5 of a one-row table is 200 with nothing in it. Refusing out-of-range input but tolerating an empty page is a deliberate split.

**D10 (mid). Where can the API leak a column, and what stops it?**
`contactSelect` at `contacts.service.ts:8` lists the nine fields that may leave the server, and every query passes it. Adding a sensitive column to the Prisma model therefore does not publish it; you must add it to the allowlist on purpose. `contacts.test.ts:63` asserts that `create` was called with a `select` object, which keeps the allowlist from being dropped by a later edit.

**D11 (junior). What does `asyncHandler` do and why does every route use it?**
Express 5 route handlers are wrapped at `contacts.routes.ts:34` onward so a rejected promise reaches `next(error)` and lands in the handler at `app.ts:55`. Without it, an `AppError` thrown inside an async service call would become an unhandled rejection and the request would hang until the client timed out.

**D12 (mid). What is the honest limit of the test suite?**
Prisma is replaced by a hoisted mock: `contacts.test.ts:5` builds `prismaMock` inside `vi.hoisted`, and line 13 does `vi.mock("../../db/prisma.js", ...)` with the `.js` specifier that the ESM build requires. Sixteen tests across two files prove routing, permission order, validation, error mapping and the exact Prisma arguments. They prove nothing about PostgreSQL: not the foreign key that produces P2003, not the uniqueness of `User.email`, not durability, and not a real concurrent update. `astraupskill/VERIFICATION.md` says so in its "Meaning and limits" section, and saying it first in an interview is stronger than being caught.

## Behavioral

**B1. Tell me about a security issue you found and fixed.**
Situation: the CRM backend had auth and RBAC in place and a public registration route. Task: audit the public boundary before building CRUD on top of it. Action: I traced register from `auth.routes.ts:28` into the service and found the request's `role` flowing into `prisma.user.create`. I fixed it at two layers, a `superRefine` in `auth.schemas.ts:9` with a named message and a hardcoded `role: "READ_ONLY"` at `auth.service.ts:66`, then wrote tests for both the rejected request and the direct service call. Result: the suite asserts the exact refusal message at `app.test.ts:43` and that `prismaMock.user.create` is never reached; the full backend run is 16 tests green across two files.

**B2. Tell me about a time you chose the boring option.**
Situation: the contacts list needed pagination. Task: ship something correct in one slice. Action: I used offset pagination with validated bounds (`contacts.schemas.ts:21`) rather than cursors, and wrote down in `astraupskill/08-CRUD-CONTACTS.md` exercise 3 exactly why cursors would be needed later: with offsets, a row inserted between two requests can duplicate or skip an item, and deep offsets scan. Result: the slice shipped with tests pinning `skip: 40, take: 10` at `contacts.test.ts:41`, and the upgrade path is written down instead of argued about.

**B3. Describe a time you documented a limitation rather than hiding it.**
Situation: the delivered suite runs entirely against a mocked Prisma client. Task: decide what to claim. Action: I wrote the limits into `astraupskill/VERIFICATION.md`, naming what a mock cannot prove, and left the admin-provisioning gap explicit: there is no `users:manage` route, so administrators come from `backend/prisma/seed.ts`, which seeds six roles starting at line 29. Result: every reader gets a true picture of coverage, and the next person knows the first two tasks (a Postgres integration test and an admin route) without reading the code.

**B4. When did feedback change your implementation?**
Review feedback asked for a real owned resource behind the auth gate rather than more auth documentation. I built `backend/src/modules/contacts/` as four small files, schemas, service, controller, routes, so each concern is reviewable alone, and added chapter 08 to the course with a route table that matches `contacts.routes.ts` line for line. Result: seven new tests, and the route table can be diffed against the router instead of trusted.

## Follow-ups an interviewer asks next

**F1. You said the role is in the JWT. How do you revoke a demotion?**
Today you cannot: `auth.middleware.ts:20` trusts the token's role until it expires, and `VERIFICATION.md` states that refresh rotation and access-token revocation are not implemented. The options are a short access-token lifetime, a per-request role read, or a revocation list keyed by `sub` checked in the middleware. I would start with a short lifetime because the refresh records already exist in the `RefreshToken` table.

**F2. Your `updateMany` is race-free. Is the PATCH as a whole?**
No, and I would not claim it. The write is atomic but the re-read at `contacts.service.ts:61` is a separate statement, and two concurrent PATCHes still last-write-wins field by field. A version column plus `where: { id, version }` would make that visible as a 409.

**F3. `q` search uses `contains` with `mode: "insensitive"`. What happens at scale?**
`contacts.service.ts:23` produces three ILIKE `%term%` predicates OR-ed together. None of them can use the b-tree indexes declared at `schema.prisma:101`, so this is a sequential scan once the table is large. The answer is a trigram index or a `tsvector` column, and that is a migration, not a code change.

**F4. Why is `count` in the same `Promise.all` as `findMany`?**
`contacts.service.ts:28` issues both queries concurrently on the same connection pool, so the total is one round trip instead of two. The trade-off is that the count and the page are not from a single snapshot unless they run in a transaction, so `total` can disagree with `items` by a row under concurrent writes.

**F5. If I gave you one day on this codebase, what would you do?**
One PostgreSQL integration test for the contacts module, using a real database so P2003 and the `deletedAt` predicates are proven rather than asserted against a mock, then the `users:manage` route so admin provisioning stops depending on `prisma/seed.ts`.

**F6. What would you delete?**
The duplicated `validateBody` helper. It exists twice, at `contacts.routes.ts:11` and `auth.routes.ts:10`, with the same body. It should be one shared middleware, and the second copy is the kind of drift that produces two different 400 shapes six months later.
