# 3. Worked change: closing public registration and error leaks

The original registration contract is preserved in [`snapshots/auth-schemas-before.ts.txt`](snapshots/auth-schemas-before.ts.txt) and [`snapshots/auth-service-before.ts.txt`](snapshots/auth-service-before.ts.txt). The schema accepted a role enum, and the service put `input.role` into `prisma.user.create`. A request such as:

```http
POST /api/auth/register
{"email":"admin@example.com","password":"password123","firstName":"A","lastName":"D","role":"SYSTEM_ADMIN"}
```

could therefore select an administrator. The repair uses this active schema excerpt:

```ts
export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(72),
  firstName: z.string().min(1).max(60),
  lastName: z.string().min(1).max(60),
  role: z.unknown().optional()
}).strict().superRefine((value, ctx) => {
  if ("role" in value && value.role !== undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["role"], message: "role cannot be set during registration" });
  }
});
```

Why declare `role` at all? Without the key, `.strict()` would still reject it — but as a generic "unrecognized key" error. Declaring it and refusing it in `superRefine` names the policy in the error message, and the `path: ["role"]` entry lets the frontend attach the message to the right field.

The service has a separate defense. Its public input has no role property and its Prisma data has `role: "READ_ONLY"`. This is an executable policy, not a comment: the test casts a runtime object containing `SYSTEM_ADMIN` into the method input and still asserts the Prisma create call receives `READ_ONLY`. The cast is confined to a regression test that models an untyped JavaScript caller; application TypeScript callers cannot normally supply the field.

The create operation is also subject to a race. Two requests can both observe no existing user, then one loses the database unique constraint. The repaired catch maps Prisma error code `P2002` to `AppError("Email is already in use", 409, "EMAIL_ALREADY_IN_USE")`. A pre-check remains useful for a fast ordinary response, but it is not the concurrency guarantee. The database constraint remains that guarantee.

The second half of the change repairs error transport. The original app handler had three formal parameters, so Express treated it as ordinary middleware. The active handler is:

```ts
app.use((error: unknown, _req, res, next) => {
  if (res.headersSent) return next(error);
  console.error(error);
  if (error instanceof SyntaxError && "body" in error) {
    return res.status(400).json({ message: "Malformed JSON", code: "MALFORMED_JSON" });
  }
  if (error instanceof AppError) {
    return res.status(error.statusCode).json({ message: error.message, code: error.code });
  }
  return res.status(500).json({ message: "Internal server error" });
});
```

This excerpt omits the explicit Express parameter types for readability; copy the fully typed handler from `backend/src/app.ts` when implementing it. The tests send malformed JSON through Supertest, an invalid and expired access token through `/me`, an invalid refresh token through `/refresh`, and a mocked repository rejection through `/me`. They assert status and JSON, including the absence of the synthetic word `secret`. The console stack shown by Vitest is local diagnostic logging; it is not sent to the caller.

A deliberate boundary remains: no privileged provisioning route was invented. Administrators must be established through the existing local seed/bootstrap process, and the course does not claim that public signup can create them. The many CRM Prisma models are future data shape, not implemented CRUD endpoints.

When reviewing this diff, follow the value rather than the file names. The route's parsed object is still an ordinary JavaScript object, so the service is the place where policy becomes durable data. Conversely, the service does not know whether a request arrived over HTTP, so it cannot rely on route validation for the role guarantee. This two-layer arrangement is why both the HTTP test and the direct-call test matter. A future refactor that moves registration behind a queue should retain the service assertion even if the queue validates its own payload.

The expected success response is intentionally small: `{ "id": "user-1", "email": "person@example.com", "firstName": "Test", "lastName": "Person", "role": "READ_ONLY", "isActive": true }`. It does not include access tokens because registration and login are separate operations in this codebase. If product requirements later combine them, the contract should be changed explicitly and tested with the same output allowlist. Avoid fixing the leak by deleting only `passwordHash` at the controller; the service projection protects every caller and makes the policy visible beside persistence.

## The operational consequence: who makes the first admin?

Hardcoding `role: "READ_ONLY"` at registration means nobody can register as an administrator, which is the point. It also means the first `SYSTEM_ADMIN` must come from somewhere else. This project's answer is `backend/prisma/seed.ts` (`npx prisma db seed`, wired in `package.json` under `"prisma": { "seed": "tsx prisma/seed.ts" }`): it upserts one `SYSTEM_ADMIN` and one user per other role with known credentials for local development. In production the same job is a one-off CLI or migration that reads the admin password from a secret, never a public route. Promotion after that goes through a `users:manage` route that an existing admin calls, which is exercise material: the permission exists in `src/auth/permissions.ts` and no route uses it yet.

