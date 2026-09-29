# 5. Practice exercises

These exercises use the existing backend fixture. Each task has a concrete assertion target and a matching solution in the next chapter. Work in a temporary test block or a scratch copy so the delivered regression remains readable.

## Exercise 1: reject unknown registration keys

Add a Supertest request containing `nickname: "extra"` and valid required registration fields. Assert 400 and assert `prismaMock.user.create` was not called. This checks `.strict()` rather than role-specific policy.

## Exercise 2: prove the output allowlist

Make `prismaMock.user.create` resolve to a user containing `passwordHash` and an extra `internalNote`. Register successfully and assert the response has the five public fields plus `isActive`, while `passwordHash` and `internalNote` are undefined.

## Exercise 3: map a non-duplicate repository error

Queue `prismaMock.user.create.mockRejectedValueOnce(new Error("database password"))`. Send a valid registration. Assert status 500, exact body `{ message: "Internal server error" }`, and that the response text does not contain `database password`.

## Exercise 4: test refresh token normalization

Send `POST /api/auth/refresh` with `{ refreshToken: "garbage" }`. Assert 401 and code `INVALID_REFRESH_TOKEN`. Do not mock `verifyRefreshToken`; the purpose is to cross the actual route, schema, service, and final handler.

## Exercise 5: test a missing required shape

Send login with only `{ email: "person@example.com" }`. Assert 400 and that `prismaMock.user.findUnique` was not called. This distinguishes parser validation from invalid credentials.

## Exercise 6: test a real login fixture

Use the actual `hashPassword` helper to create a stored hash for `password123`, return that user from `findUnique`, and resolve `refreshToken.create` with `{}`. Post valid login and assert 200, string access and refresh tokens, and a public user without `passwordHash`.

## Exercise 7: inspect the unique race

Queue `findUnique` with null and `create` with `new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "5.14.0" })`. Send registration and assert 409 with `EMAIL_ALREADY_IN_USE`. Also assert `create` was called with `role: "READ_ONLY"`; a race must not bypass the fixed policy.

## Exercise 8: trace inactive `/me`

Create an access token with `signAccessToken`, return an otherwise valid user with `isActive: false`, and call `/api/auth/me`. Assert 404 `USER_NOT_FOUND`. Then queue the same user active and assert 200. This verifies token identity and account state are separate checks.

## Exercise 9: review the boundary

Read the original snapshots and write five sentences identifying which guarantee belongs to Zod, the service, Prisma, JWT verification, and the final handler. Mark any claim about Postgres durability or browser login as unproven by these mocked tests.

