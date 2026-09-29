# 08. The house behind the gate: contacts CRUD

[Course index](README.md)

The auth chapters build the gate. This chapter walks one owned resource through it, end to end, so you see every CRUD concern in one place: `backend/src/modules/contacts/`.

## The route table

| method | path | who | validation | success | failure |
|---|---|---|---|---|---|
| GET | `/api/contacts?page&pageSize&q` | any signed-in role | query schema (page >= 1, pageSize 1..100) | 200 `{ items, page, pageSize, total, pageCount }` | 400 bad query, 401 |
| GET | `/api/contacts/:id` | any signed-in role | none | 200 contact | 404 (also for soft-deleted) |
| POST | `/api/contacts` | `contacts:write` | `createContactSchema` (strict) | 201 contact | 400, 401, 403 |
| PATCH | `/api/contacts/:id` | `contacts:write` | `updateContactSchema` (partial, at least one field) | 200 contact | 400, 401, 403, 404 |
| DELETE | `/api/contacts/:id` | `contacts:write` | none | 204 | 401, 403, 404 |

## Decisions worth copying

1. **Authorization before validation.** `requirePermission` runs before `validateBody`, so a READ_ONLY caller gets 403 without learning what a valid body looks like.
2. **404 over 403 for hidden rows.** A soft-deleted or unknown id is 404 for everyone who can read contacts; there is no "exists but you may not see it" answer to enumerate.
3. **Conditional writes.** `updateMany({ where: { id, deletedAt: null } })` returns a count; 0 is the 404. No `findFirst` then `update` pair, so no window for a concurrent delete.
4. **Soft delete.** Notes, tasks and opportunities reference contacts; `deletedAt` keeps those references valid and the row out of every list.
5. **Output allowlist.** `contactSelect` decides what leaves the server, the same way `toPublicUser` does for users.
6. **Foreign key failures are 400 with a code.** `P2003` on `companyId` becomes `COMPANY_NOT_FOUND`, not a 500.

## Exercises

1. **Ownership.** Add `ownerId` to `Contact` (migration), set it from `req.user.id` on create, and make PATCH/DELETE require either ownership or `opportunities:edit:any`. Acceptance: a SALES_REP editing another rep's contact gets 404 (not 403), a SALES_MANAGER succeeds, and the test proves `updateMany` carried the owner predicate.
2. **Restore.** Add `POST /api/contacts/:id/restore` for `SYSTEM_ADMIN` only. Acceptance: restoring a live contact is 409; restoring a deleted one is 200 and it reappears in the list.
3. **Cursor pagination.** Replace page/pageSize with a `cursor` on `(lastName, id)`. Acceptance: inserting a row between two requests never duplicates or skips an item (write the test with three rows and a cursor in the middle).
4. **Red first.** Delete the `deletedAt: null` predicate from `get` and run the suite; write down which test fails and why, then restore it.
