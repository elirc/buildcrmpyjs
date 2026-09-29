# 7. Trace lab

Trace this request without running a server:

```http
POST /api/auth/register
Content-Type: application/json

{"email":"new@example.com","password":"password123","firstName":"New","lastName":"User"}
```

Express receives the bytes, Helmet/CORS run, `express.json()` creates an object, and Morgan records the request. The auth router invokes `validateBody(registerSchema)`. `safeParse` checks email format, password length, names, strict keys, and the forbidden optional role. It replaces `req.body` with parsed data, then `asyncHandler` invokes the controller.

The controller delegates to `AuthService.register`. The service asks `prisma.user.findUnique` whether the email exists. If it finds one, an `AppError` becomes 409. Otherwise `hashPassword` produces a bcrypt hash and `prisma.user.create` receives email, hash, names, and a literal `READ_ONLY`. If the database reports P2002, the catch converts it to the same 409. On success, `toPublicUser` selects six safe response properties and the controller returns 201 JSON.

Now change the body to include `"role":"SYSTEM_ADMIN"`. The trace stops in Zod with 400; no find or create call is made. Change the JSON to `{"email":`. The route is never reached: body-parser throws a syntax error and the four-argument final handler returns 400 `MALFORMED_JSON`. Make the repository reject with `new Error("private database detail")`; `asyncHandler` calls `next`, the handler logs locally, and the caller receives only the fixed 500 body.

For `/api/auth/me`, the access middleware first requires a Bearer header and verifies the access secret, expiry, and token type. The controller then calls `getCurrentUser`, which loads the token subject and checks `isActive`. A missing or inactive user becomes 404; an active user is projected without a password hash. A refresh request uses a different JWT secret and stored hash. Invalid cryptographic input is normalized to a 401 before Prisma lookup.

Use this checklist during review:

- Is every public input parsed by the schema actually used by the service?
- Is privilege selected by trusted policy rather than caller data?
- Does the service remain safe when called without HTTP validation?
- Does the database unique constraint race have a mapped response?
- Are private fields excluded on every success response?
- Are rejected promises wrapped before reaching Express?
- Does the final middleware have four formal parameters?
- Are unknown details absent from HTTP JSON?
- Does each test exercise the actual app route and mock the imported Prisma module?

One useful experiment is to temporarily change only the service line `role: "READ_ONLY"` to `role: input.role` and run the suite. The public privilege test should still pass because the strict schema rejects its body, while the direct service test should fail because it intentionally bypasses the schema. Since the input type has no role field, this mutation also produces a TypeScript error; in a disposable mutation experiment use an explicit runtime cast if you want to observe the behavioral test failure. That pair shows why a passing HTTP-only test would be insufficient. Restore the literal and rerun before reviewing any other change.

Another experiment is to change the error handler back to three formal parameters. The code may still look like it handles `AppError`, but Express will not route rejected promises to it as an error handler. The outage and malformed JSON assertions expose that wiring mistake. Likewise, replacing `toPublicUser(user)` with `{ ...user }` should make the password-hash assertion fail. These small mutation experiments teach which assertions protect policy, framework wiring, and secrecy.

When you finish the lab, write the contract in plain language: public input chooses identity fields; trusted service policy chooses role; Prisma chooses the winner in a duplicate race; JWT chooses whether a token is cryptographically acceptable; the user row chooses whether the account is active; and the response mapper chooses what leaves the process. That sentence is a compact review aid for future auth or CRM routes.
