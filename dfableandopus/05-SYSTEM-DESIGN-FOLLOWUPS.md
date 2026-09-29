# Now scale it: system-design follow-ups on BuildCRM

Seven questions an interviewer asks once your walkthrough of the contacts slice lands. Each answer starts from what the code does today.

## Today's shape

```
  client (Vite shell)
        |  Authorization: Bearer <access JWT>
        v
  express app  (backend/src/app.ts:12)
    helmet -> cors -> express.json -> morgan
        |
        +-- /api/auth      authRouter    (app.ts:52)
        |       register -> registerSchema superRefine (auth.schemas.ts:9)
        |                -> role hardcoded READ_ONLY   (auth.service.ts:66)
        |
        +-- /api/contacts  contactsRouter (app.ts:53)
                authMiddleware            (contacts.routes.ts:33)
                  -> requirePermission("contacts:write")   [writes only]
                    -> validateBody(zod .strict())
                      -> controller -> ContactsService
                                         count + findMany  (Promise.all)
                                         updateMany where {id, deletedAt:null}
        |
        v
  error handler (app.ts:55): SyntaxError -> 400, AppError -> its status, else 500
        |
        v
  PostgreSQL via Prisma  (single client, backend/src/db/prisma.ts)
```

## 1. Make it multi-tenant. What changes?

Today nothing is scoped to an organisation: `contacts.service.ts:20` filters on `deletedAt: null` and nothing else, so every signed-in user sees every contact. The two realistic routes are a `tenantId` column on every table with the predicate added to every query, or a schema per tenant.

I would take the column. It keeps one connection pool and one migration path, and it fits the existing code because the predicate can join the `where` object that is already built in one place per query. The risk is that it is opt-in: one query that forgets `tenantId` leaks across tenants forever. The mitigations are a repository layer that takes the tenant from a request context and builds `where` itself rather than trusting call sites, plus Postgres row-level security as a backstop so a forgotten predicate returns nothing instead of everything. The trade-off against schema-per-tenant is noisy-neighbour isolation and per-tenant restore: separate schemas give both, at the cost of migrations multiplied by tenant count.

## 2. Two people edit the same contact. What happens, and what should?

Today, last write wins per field. `contacts.service.ts:59` is a conditional `updateMany` keyed on `{ id, deletedAt: null }`, which makes the write atomic with respect to deletion but says nothing about staleness: two PATCHes sent a second apart both succeed and the second overwrites whatever the first set. The 404-on-count-zero contract stays correct throughout.

The fix that fits this code is optimistic concurrency: a `version Int` column on `Contact`, the client sending the version it read, and the where clause becoming `{ id, deletedAt: null, version }` with `data: { ...input, version: { increment: 1 } }`. Count zero then means one of three things, so you need a follow-up read to answer 404 versus 409, which is the honest cost. Pessimistic locking with `SELECT ... FOR UPDATE` avoids the ambiguity but holds a transaction across the user's think time, which is wrong for an HTTP API. I would ship optimistic and accept the extra read on the conflict path only.

## 3. A million contacts. Does the list endpoint hold?

Two separate problems. Offset pagination at `contacts.service.ts:33` computes `skip: (page - 1) * pageSize`, and Postgres must walk and discard every skipped row, so page 40,000 is slow no matter how good the index is. Worse, the `Promise.all` at line 28 runs `count` on every request, and an unfiltered count on a million-row table is a full scan or an index-only scan every time.

Fixes in order of value: cursor pagination keyed on `(lastName, id)` to match the `orderBy` at line 32, so each page is an index seek, which is exercise 3 in `astraupskill/08-CRUD-CONTACTS.md`; then drop the exact total in favour of "has more", or serve an approximate count from `pg_class.reltuples` when there is no filter. The trade-off is the UI: cursors cannot render "page 7 of 812" or jump to an arbitrary page. For a CRM contact list that is acceptable; for an export screen it is not, so keep an offset path behind an explicit limit.

## 4. The search box is the slow one. Why?

`contacts.service.ts:23` builds three `contains` predicates with `mode: "insensitive"`, OR-ed over `firstName`, `lastName` and `email`. Each becomes ILIKE `%term%`, and a leading wildcard means the b-tree indexes declared at `backend/prisma/schema.prisma:101` through `:103` are unusable. At a million rows every keystroke is a sequential scan of the whole table.

The grounded answer is a `pg_trgm` GIN index on the three columns, which makes ILIKE `%term%` an index scan, or a generated `tsvector` column with a GIN index if the requirement is word search rather than substring. Both are migrations plus raw SQL, since Prisma does not model trigram indexes natively, so the query would move to `$queryRaw` and that is the real cost: the search path leaves the type-safe query builder and needs its own parameterisation care. I would not reach for Elasticsearch until the search requirement grows beyond names and email.

## 5. Where do background jobs enter, and what is the first one?

There are none today; every code path in `contacts.service.ts` is synchronous with the request. The first real ones are hard deletion of rows soft-deleted past a retention window, refresh-token cleanup for the `RefreshToken` rows created at `auth.service.ts:105`, and any email or webhook fired on contact changes.

The design question the interviewer is really asking is whether the job is triggered inside the request. The answer is no: a write and a queue push are two systems, and doing them in that order gives you a job for a transaction that later rolled back. The pattern that fits is an outbox, a row written in the same transaction as the contact change and drained by a worker, which trades a small amount of latency for exactly-once-ish delivery with at-least-once retries. For the retention job no outbox is needed at all, a scheduled worker running one bounded `deleteMany` per tick is enough, and bounding the batch is the part people forget.

## 6. Auth at scale: what breaks first?

`auth.middleware.ts:20` copies the role out of the JWT payload onto `req.user`, and `requirePermission` at `requirePermission.middleware.ts:12` decides from that. No database read per request, which is why this scales well, and exactly why revocation does not exist: demote a user and their current access token keeps its old role until expiry. `astraupskill/VERIFICATION.md` records that refresh rotation and access-token revocation are not implemented, and refresh records use a fixed seven-day expiry regardless of configured JWT lifetime.

At scale I would keep stateless verification and add three things: a short access-token lifetime, measured in minutes, so the revocation window is bounded; refresh rotation with reuse detection, so a stolen refresh token that is replayed invalidates the family; and a small denylist keyed by user id in Redis, consulted only on a cache hit path, for immediate lockout. That last one reintroduces a network call per request, so it is worth it for lockout and not for ordinary role changes. The alternative, reading the user row on every request, is simple and correct and costs a query per request; at low traffic it is the right call, and the interviewer will respect you naming the crossover point rather than reflexively choosing tokens.

## 7. Observability: what would you add before the first incident?

Today there is `morgan("dev")` at `app.ts:22` and `console.error(error)` at line 57, which is enough for a laptop and nothing else. Neither carries a request id, so two interleaved failures cannot be told apart, and `console.error` logs the whole error object including anything a Prisma exception attached, which can put row data into logs.

The first three changes: structured JSON logging with a per-request correlation id propagated to the response header; logging the `AppError` code rather than the message, so `CONTACT_NOT_FOUND` and `COMPANY_NOT_FOUND` become countable dimensions instead of free text; and a RED metric set per route, rate, errors and duration, split by status class so a rise in 403s is visible separately from a rise in 500s. The specific alert worth having early is on 500s, because every deliberate failure in this codebase is a mapped 4xx from `AppError`, so a 500 means something reached `app.ts:70` that nobody anticipated. Health is already split usefully: `/health` at line 24 answers without touching the database, `/health/db` at line 32 runs `SELECT 1`, and pointing a load balancer at the wrong one is a classic outage.

## 8. Port this to .NET. What survives?

The shape transfers almost intact, which is the point worth making. Zod becomes FluentValidation or a record with data annotations, and the `.strict()` refusal of unknown keys becomes `JsonSerializerOptions` with `UnmappedMemberHandling.Disallow` rather than a validator concern. `requirePermission("contacts:write")` becomes a policy registered in `AddAuthorization` with an `[Authorize(Policy = "contacts:write")]` attribute, and the ordering property from `contacts.routes.ts:36`, authorization before model binding, is the framework default there rather than something you arrange by hand. The service becomes EF Core, and the conditional write becomes `ExecuteUpdateAsync` on a filtered query, which returns the same affected-row count that the 404 decision at `contacts.service.ts:60` depends on. `AppError` becomes an exception filter or a `ProblemDetails` mapping. The things that do not transfer are the Prisma-specific error codes: `P2003` at `contacts.service.ts:50` becomes a `DbUpdateException` whose inner `PostgresException.SqlState` is `23503`, and that mapping is uglier in .NET because the provider detail leaks through.
