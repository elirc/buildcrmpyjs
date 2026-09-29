# Take-home: contact ownership and restore

Time box: 3 to 4 hours. Work in `backend/`. This is set the way a company sets it, so the acceptance criteria are the specification and there is no hidden extra credit.

## Brief

BuildCRM currently lets any role holding `contacts:write` edit or delete any contact. Sales leadership wants reps confined to their own contacts, managers able to work across the team, and an administrator able to undo a deletion.

Implement two things on `/api/contacts`:

1. **Ownership.** Every contact records the user who created it. A `SALES_REP` may PATCH or DELETE only their own contacts. A caller holding `opportunities:edit:any` (today `SALES_MANAGER` and `SYSTEM_ADMIN`, see `backend/src/auth/permissions.ts:25` and the spread at line 18) may work on any contact. Reads are unchanged: anyone signed in may list and fetch.
2. **Restore.** `POST /api/contacts/:id/restore`, available only to a caller holding `users:manage`, undoes a soft delete.

## Acceptance criteria

1. `Contact` gains a non-null `ownerId` referencing `User`, with a migration under `backend/prisma/migrations/`. Existing rows must be handled; say in your notes how, and why your choice is safe on a table that already has data.
2. `POST /api/contacts` sets `ownerId` from `req.user.id`. The client cannot supply it: a body containing `ownerId` is rejected by the existing `.strict()` schema at `backend/src/modules/contacts/contacts.schemas.ts:12`, and your tests should prove that rather than assume it.
3. PATCH and DELETE keep the conditional-write shape at `contacts.service.ts:59` and `:66`. The ownership predicate belongs **inside** the `updateMany` where clause, not in a separate read. A caller who is not allowed to touch the row gets **404**, matching the existing choice documented at `contacts.service.ts:13`, not 403.
4. `POST /api/contacts/:id/restore` returns 200 with the contact when the row was soft-deleted, 409 when it is already live, 404 when the id is unknown, 403 for a caller without `users:manage`, and 401 with no token. Use a distinct `AppError` code for the 409.
5. `ownerId` is exposed in responses only if you add it to `contactSelect` at `contacts.service.ts:8`; decide and justify. Nothing else new may leak.
6. Existing behavior does not regress: the 16 tests already in the repository keep passing, including the pagination and P2003 assertions.
7. `npm run typecheck` and `npm run lint` exit zero in `backend/`.

## What to submit

- A branch or patch containing the migration, the source changes and the tests.
- New tests added to `backend/src/modules/contacts/contacts.test.ts`, following the existing hoisted-mock pattern at lines 5 to 15 of that file. Run them with `npx vitest run src/modules/contacts/contacts.test.ts` from `backend/`, or the whole suite with `npm test`.
- `NOTES.md` at the repository root, at most one page: the migration plan for a populated table, why 404 rather than 403 for a non-owner, and anything you knowingly left undone.

## Grading rubric

| Criterion | Strong submission | Weak submission |
|---|---|---|
| Ownership enforcement | The owner predicate is inside the `updateMany` where clause, so the database decides atomically and the returned count is still the authority for 404 | A `findFirst`, an `if (contact.ownerId !== req.user.id)` in the controller, then an unconditional `update`, reintroducing the read-then-write window the current code removed |
| Status-code discipline | Non-owner is 404, missing permission is 403, restoring a live row is 409, each with its own `AppError` code; existing codes untouched | Everything collapsed into 403 or 400, or a 500 escaping from an uncaught Prisma error |
| Migration safety | Backfill stated explicitly: add the column nullable, populate it from a seeded admin or the existing owner, then set NOT NULL, and the note says what happens to rows with no plausible owner | `ALTER TABLE ... ADD COLUMN ownerId TEXT NOT NULL` with no backfill, which fails on any populated table, or a `prisma db push` with no migration file |
| Tests | Covers owner allowed, non-owner 404, manager allowed, restore success, restore-when-live 409, restore without `users:manage` 403; asserts the actual arguments passed to `updateMany` the way line 84 does today | One happy-path test, or tests that assert only status codes and never the query shape, so an ownership predicate could be silently dropped |
| Validation boundary | The client cannot set `ownerId`; proven by a test posting it and expecting 400 from the strict schema | `ownerId` added to `createContactSchema`, handing the client the field the feature exists to control |
| Output discipline | `contactSelect` changed deliberately, with a one-line reason, and no other column added | New fields appear in responses because a query dropped `select`, or `ownerId` leaks without a decision |
| Notes and honesty | Names the remaining gaps, for example that the tests still run against a mocked Prisma client so the new foreign key is unproven | Claims coverage the mock cannot deliver |

## Reviewer's notes

The first thing read is the diff of `contacts.service.ts`. If the ownership check has moved out of the where clause into an `if`, the submission has undone the main property of the existing code and the rest is decoration; that alone decides most of the grade.

Second is the migration. A non-null column added to a table that already holds rows is the classic take-home failure, and the notes matter more than the SQL: a candidate who writes "add nullable, backfill, then tighten" has shown they think about deploys, even if they implement only the first step.

Third is the tests. The existing suite asserts call shapes, not just statuses, for example `contacts.test.ts:84` pins `{ where: { id, deletedAt: null }, data: { jobTitle: "Lead" } }`. New tests that only check numbers are a step down from the codebase they joined. Look for a test that would fail if the owner predicate were deleted.

Fourth are the error paths. `restore` on a live row is the interesting one: it needs a different signal from "not found", and the natural implementation, `updateMany({ where: { id, deletedAt: { not: null } } })`, returns a count of zero for both cases, so the candidate must find a way to tell them apart and say what it costs. A candidate who notices that the disambiguating read is not atomic and says so is ahead of one who silently ships it.

Last, honesty. `astraupskill/VERIFICATION.md` already records that the suite mocks Prisma. A submission whose notes repeat that caveat about its own new foreign key is trusted more than one that does not mention it.
