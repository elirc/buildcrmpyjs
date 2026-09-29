# Code reading drill: BuildCRM on a shared screen

Six drills. Work them cold, out loud, before opening the answers. Timings are what a real screen-share round allows.

## Drill 1: explain this function (4 minutes)

From `backend/src/modules/contacts/contacts.service.ts:19`:

```ts
  async list(query: ListContactsQuery) {
    const where: Prisma.ContactWhereInput = { deletedAt: null };
    if (query.q) {
      where.OR = [
        { firstName: { contains: query.q, mode: "insensitive" } },
        { lastName: { contains: query.q, mode: "insensitive" } },
        { email: { contains: query.q, mode: "insensitive" } }
      ];
    }
    const [total, items] = await Promise.all([
      prisma.contact.count({ where }),
      prisma.contact.findMany({
        where, select: contactSelect,
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize
      })
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total, pageCount: Math.max(1, Math.ceil(total / query.pageSize)) };
  }
```

Say what it returns, why `where` is built before the two queries, and one thing you would change.

<details>
<summary>Answer</summary>

It returns a page envelope: `items`, the echoed `page` and `pageSize`, the total row count, and a `pageCount`. `where` is built once and passed to both queries so the count and the page cannot disagree about the filter; without that, a search term applied to only one of them would produce a total that does not match the list. `deletedAt: null` is unconditional, so soft-deleted rows are invisible to both. The two queries run in one `Promise.all`, so it is one round trip rather than two sequential ones; the cost is that they are not a single snapshot, so `total` can be stale by a row under concurrent writes. `Math.max(1, ...)` keeps `pageCount` at 1 for an empty table instead of 0, so a client rendering "page 1 of 0" never happens.

Changes worth naming: the three `contains` predicates are ILIKE `%term%` and cannot use the b-tree indexes at `backend/prisma/schema.prisma:101`, so search degrades to a sequential scan; offset pagination with `skip` is fine here but duplicates or skips rows if the table is written between requests. A cursor on `(lastName, id)` is the documented upgrade in `astraupskill/08-CRUD-CONTACTS.md`.
</details>

## Drill 2: spot the bug (3 minutes)

This is a mutated copy of the update path. The real file is `backend/src/modules/contacts/contacts.service.ts:57`. Find the defect.

```ts
  async update(id: string, input: UpdateContactInput) {
    const existing = await prisma.contact.findFirst({ where: { id, deletedAt: null } });
    if (!existing) notFound();
    await prisma.contact.update({ where: { id }, data: input });
    return this.get(id);
  }
```

<details>
<summary>Answer</summary>

The mutation replaces the conditional `updateMany` with a `findFirst` check followed by an unconditional `update`. Two problems follow. First, the liveness check and the write are separate statements, so a concurrent `DELETE /api/contacts/:id` landing between them soft-deletes the row and the update then writes to a deleted row, effectively editing something the API says does not exist. Second, `update` with only `{ id }` in the where clause no longer carries `deletedAt: null` at all, so the check exists only in application code.

The real line 59 is `const result = await prisma.contact.updateMany({ where: { id, deletedAt: null }, data: input });` and line 60 is `if (result.count === 0) notFound();`. The predicate rides inside the single UPDATE, so the database decides atomically and the returned count is the answer. The test at `contacts.test.ts:84` asserts the exact call shape `{ where: { id, deletedAt: null }, data: { jobTitle: "Lead" } }`, so this mutation fails there.
</details>

## Drill 3: spot the bug (3 minutes)

A mutated copy of the register schema. The real file is `backend/src/modules/auth/auth.schemas.ts:3`.

```ts
export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(72),
  firstName: z.string().min(1).max(60),
  lastName: z.string().min(1).max(60),
  role: z.enum(["READ_ONLY", "SALES_REP"]).optional()
}).strict();
```

<details>
<summary>Answer</summary>

The mutation accepts a `role` from the public, merely narrowing the set. That is the original vulnerability in a quieter form: self-service privilege selection. Even restricted to `SALES_REP`, an anonymous caller grants themselves `leads:create`, `leads:convert`, `opportunities:create` and `contacts:write`, all listed at `backend/src/auth/permissions.ts:30`, which is exactly what the read-only default exists to prevent.

The real schema declares `role: z.unknown().optional()` at line 8 and then fails it in a `superRefine` at line 9 with the message "role cannot be set during registration" on the `role` path, and the service hardcodes `role: "READ_ONLY"` at `backend/src/modules/auth/auth.service.ts:66`. Note the secondary point: the mutation also removes the named message, so the assertion at `backend/src/app.test.ts:43` fails even for a request that is correctly refused.
</details>

## Drill 4: predict the status code (5 minutes)

The server is running with the contacts router mounted at `backend/src/app.ts:53`. For each request, give the status and one sentence of reasoning.

1. `GET /api/contacts` with no Authorization header.
2. `GET /api/contacts?page=5&pageSize=500` with a valid READ_ONLY token.
3. `POST /api/contacts` with a valid READ_ONLY token and body `{"firstName":"Ada","lastName":"Lovelace"}`.
4. `POST /api/contacts` with a valid SALES_REP token and body `{"firstName":"Ada","lastName":"Lovelace","nickname":"A"}`.
5. `PATCH /api/contacts/<live id>` with a valid SALES_REP token and body `{}`.
6. `DELETE /api/contacts/<id>` twice in a row with a valid ACCOUNT_MANAGER token.
7. `POST /api/contacts` with a SALES_MANAGER token and a `companyId` that names no company.

<details>
<summary>Answers</summary>

1. **401.** `authMiddleware` is applied to the whole router at `contacts.routes.ts:33` and rejects a missing `Bearer` prefix at `auth.middleware.ts:9` with code `AUTH_REQUIRED`. The test at `contacts.test.ts:26` also asserts `findMany` was never called.
2. **400.** `pageSize` is bounded to a maximum of 100 at `contacts.schemas.ts:22`. The controller parses the query at `contacts.controller.ts:8`, the `ZodError` is caught by `zodQueryErrors` at `contacts.routes.ts:23`, and the response is the standard `Validation failed` envelope. Note that `page=5` on its own is fine: past the end is an empty list, not an error.
3. **403.** `requirePermission("contacts:write")` runs before `validateBody` on line 36, and `READ_ONLY` has an empty permission array at `permissions.ts:46`. The body is never parsed.
4. **400.** `createContactSchema` is `.strict()` at `contacts.schemas.ts:12`, so the unknown key `nickname` is a validation failure rather than a silently dropped field.
5. **400.** `updateContactSchema` refines the partial to require at least one defined field, message "At least one field must be provided" (`contacts.schemas.ts:15`). The assertion is at `contacts.test.ts:86`.
6. **204 then 404.** The first soft delete sets `deletedAt` through `updateMany` and returns no body (`contacts.controller.ts:26`); the second matches zero rows because of the `deletedAt: null` predicate at `contacts.service.ts:66`, and `notFound()` answers 404, deliberately not 403.
7. **400 with `code: "COMPANY_NOT_FOUND"`.** Prisma raises `P2003`, caught at `contacts.service.ts:50` and rethrown as an `AppError` with status 400, so the caller learns their input was wrong rather than seeing a 500.
</details>

## Drill 5: review this diff (6 minutes)

A teammate proposes this. Find the defects before you approve.

```diff
--- a/backend/src/modules/contacts/contacts.routes.ts
+++ b/backend/src/modules/contacts/contacts.routes.ts
@@
-contactsRouter.post("/", requirePermission("contacts:write"), validateBody(createContactSchema), asyncHandler(contactsController.create.bind(contactsController)));
+contactsRouter.post("/", validateBody(createContactSchema), requirePermission("contacts:write"), asyncHandler(contactsController.create.bind(contactsController)));
@@
-contactsRouter.delete("/:id", requirePermission("contacts:write"), asyncHandler(contactsController.remove.bind(contactsController)));
+contactsRouter.delete("/:id", requirePermission("contacts:write"), contactsController.remove.bind(contactsController));

--- a/backend/src/modules/contacts/contacts.service.ts
+++ b/backend/src/modules/contacts/contacts.service.ts
@@
-    const result = await prisma.contact.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: now } });
-    if (result.count === 0) notFound();
+    const result = await prisma.contact.updateMany({ where: { id }, data: { deletedAt: now } });
+    if (result.count === 0) throw new AppError("Contact already deleted", 403, "ALREADY_DELETED");
```

<details>
<summary>Answer: three defects</summary>

**1. Middleware order reversed on POST.** Validation now runs before the permission check, so a READ_ONLY caller submitting a bad body gets a 400 listing the valid field names before ever being told they may not write. The endpoint becomes a schema oracle for unauthorized callers, and the assertion at `contacts.test.ts:45` that `create` is never reached still passes, which is why order needs a reviewer rather than a test alone. Original order is at `contacts.routes.ts:36`.

**2. `asyncHandler` dropped on DELETE.** `contactsController.remove` is async and the service throws `AppError` for a missing row. Without the wrapper the rejection never reaches `next`, so instead of the 404 defined at `contacts.service.ts:13` the request hangs until the client times out and the process logs an unhandled rejection. Every other route keeps the wrapper (`contacts.routes.ts:34` onward).

**3. Soft delete loses its liveness predicate and changes the contract.** Dropping `deletedAt: null` from the where clause means a second DELETE matches the already-deleted row, `count` is 1, and the response is 204 forever; the row's `deletedAt` is also rewritten to a later timestamp, destroying the original deletion time. The new 403 branch is unreachable in practice and, if it were reached, would leak that the id exists, which is the distinction `notFound()` at `contacts.service.ts:13` exists to avoid. The test at `contacts.test.ts:90` expects 204 then 404 and fails.
</details>

## Drill 6: explain the test harness (4 minutes)

From `backend/src/modules/contacts/contacts.test.ts:5`:

```ts
const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    $queryRaw: vi.fn(),
    user: { findUnique: vi.fn(), create: vi.fn() },
    refreshToken: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    contact: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), updateMany: vi.fn() }
  }
}));
vi.mock("../../db/prisma.js", () => ({ prisma: prismaMock }));
import { app } from "../../app.js";
```

Why `vi.hoisted`, why the `.js` in the specifier, and what does this suite not prove?

<details>
<summary>Answer</summary>

`vi.mock` calls are hoisted above the imports, so a factory referencing a plain `const` declared below would explode on a temporal dead zone. `vi.hoisted` lifts the mock object to the same level, which is why `prismaMock` can be both defined here and referenced inside the factory and later in every test.

The `.js` specifier is required because the source is ESM-style TypeScript that imports `../../db/prisma.js` (see `contacts.service.ts:3`). A mock path must match the specifier the module under test actually uses, not the file name on disk, or the mock silently does not apply and the real client tries to connect.

What it does not prove: anything the database enforces. `contacts.test.ts:67` constructs a `PrismaClientKnownRequestError` with `code: "P2003"` by hand, which proves the mapping at `contacts.service.ts:50` but not that Postgres would actually raise P2003 for that `companyId`. Likewise the `deletedAt` predicates are asserted as call arguments, not as behavior. `astraupskill/VERIFICATION.md` states this limit directly. `beforeEach` calls `vi.resetAllMocks()` at line 24, so a queued `mockResolvedValueOnce` does not leak between tests, which matters for the double-DELETE case at line 91.
</details>
