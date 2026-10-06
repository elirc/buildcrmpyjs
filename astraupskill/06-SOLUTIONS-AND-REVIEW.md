# 6. Solutions and review

The following solutions are runnable inside `backend/src/app.test.ts` because they use the real imports and hoisted fixture already present there. They are complete assertion blocks rather than pseudocode. Keep the existing `beforeEach` so queued mocks are isolated.

## Solutions 1–3: input, output, and outage

```ts
it("rejects strict registration extras", async () => {
  const response = await request(app).post("/api/auth/register").send({
    email: "extra@example.com", password: "password123", firstName: "Extra", lastName: "Key", nickname: "x"
  });
  expect(response.status).toBe(400);
  expect(prismaMock.user.create).not.toHaveBeenCalled();
});

it("keeps private create fields out of the response", async () => {
  prismaMock.user.findUnique.mockResolvedValue(null);
  prismaMock.user.create.mockResolvedValue({ ...user, internalNote: "private" });
  const response = await request(app).post("/api/auth/register").send({
    email: user.email, password: "password123", firstName: user.firstName, lastName: user.lastName
  });
  expect(response.status).toBe(201);
  expect(response.body.passwordHash).toBeUndefined();
  expect(response.body.internalNote).toBeUndefined();
  expect(response.body.role).toBe("READ_ONLY");
});

it("maps an unexpected create failure", async () => {
  prismaMock.user.findUnique.mockResolvedValue(null);
  prismaMock.user.create.mockRejectedValueOnce(new Error("database password"));
  const response = await request(app).post("/api/auth/register").send({
    email: "outage@example.com", password: "password123", firstName: "Out", lastName: "Age"
  });
  expect(response.status).toBe(500);
  expect(response.body).toEqual({ message: "Internal server error" });
  expect(response.text).not.toContain("database password");
});
```

The first assertion proves rejection occurs before Prisma. The second proves the service projection, not merely the input schema. The third distinguishes the P2002 branch from a generic repository outage and checks the public secrecy contract.

## Solutions 4–5: token and shape errors

```ts
it("normalizes a bad refresh token", async () => {
  const response = await request(app).post("/api/auth/refresh").send({ refreshToken: "garbage" });
  expect(response.status).toBe(401);
  expect(response.body).toEqual({ message: "Refresh token is invalid", code: "INVALID_REFRESH_TOKEN" });
});

it("stops invalid login shapes before persistence", async () => {
  const response = await request(app).post("/api/auth/login").send({ email: user.email });
  expect(response.status).toBe(400);
  expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
});
```

## Solution 6: real password hashing

```ts
it("logs in with the real password helper", async () => {
  const loginUser = { ...user, passwordHash: await hashPassword("password123") };
  prismaMock.user.findUnique.mockResolvedValue(loginUser);
  prismaMock.refreshToken.create.mockResolvedValue({});
  const response = await request(app).post("/api/auth/login").send({ email: user.email, password: "password123" });
  expect(response.status).toBe(200);
  expect(response.body.accessToken).toEqual(expect.any(String));
  expect(response.body.refreshToken).toEqual(expect.any(String));
  expect(response.body.user.passwordHash).toBeUndefined();
});
```

## Solutions 7–8: race and inactive account

Paste these complete cases inside the existing `describe("public auth boundary and error responses", ...)` block so its reset hook applies. These practice extensions are not additional tests claimed in the captured nine-test suite.

```ts
it("practice unique race retains least privilege", async () => {
  prismaMock.user.findUnique.mockResolvedValueOnce(null);
  prismaMock.user.create.mockRejectedValueOnce(
    new Prisma.PrismaClientKnownRequestError("unique",
      { code: "P2002", clientVersion: "5.14.0" }));
  const response = await request(app).post("/api/auth/register").send({
    email: user.email, password: "password123",
    firstName: user.firstName, lastName: user.lastName
  });
  expect(response.status).toBe(409);
  expect(response.body.code).toBe("EMAIL_ALREADY_IN_USE");
  expect(prismaMock.user.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ role: "READ_ONLY" })
  });
});

it("practice inactive and active me responses", async () => {
  const token = signAccessToken({ sub: user.id, email: user.email, role: user.role });
  prismaMock.user.findUnique.mockResolvedValueOnce({ ...user, isActive: false });
  const inactive = await request(app).get("/api/auth/me")
    .set("Authorization", `Bearer ${token}`);
  expect(inactive.status).toBe(404);
  expect(inactive.body.code).toBe("USER_NOT_FOUND");
  prismaMock.user.findUnique.mockResolvedValueOnce(user);
  const active = await request(app).get("/api/auth/me")
    .set("Authorization", `Bearer ${token}`);
  expect(active.status).toBe(200);
  expect(active.body.id).toBe(user.id);
});
```

The review answer for exercise 9 should say: Zod validates shape and forbids public role selection; the service fixes role, hashes secrets, checks active state, maps races, and projects output; Prisma/database enforces the unique constraint; JWT verifies token signature and expiry; the final handler maps errors safely. Mocked tests do not prove Postgres durability, multi-process concurrency, or browser login. That separation keeps a reviewer's confidence proportional to evidence.

For a code review, ask whether a proposed change preserves the distinction between omitted and rejected fields. Removing the declared `role` key while retaining `.strict()` still rejects incoming role fields — but as a generic unknown-key error. The delivered schema instead declares `role: z.unknown().optional()` and rejects any present value in `superRefine` with "role cannot be set during registration", which names the forbidden field and the reason. A permissive or stripping schema has a different public contract. Changing it to `role: z.string().optional()` would re-open the defect even if the service currently hardcodes `READ_ONLY`, because it would make the public contract misleading and could be copied into a future provisioning path.

A useful extension is a runnable response-shape assertion beside the outage test: `expect(Object.keys(response.body).sort()).toEqual(["message"]); expect(response.headers["content-type"]).toMatch(/json/);`. It verifies that an implementation did not accidentally add `stack`, `cause`, or database metadata. Do not assert console output because logging is an operational concern and may vary by runner. If structured logging is added later, redact authorization headers, passwords, refresh tokens, and password hashes.

The active test count is one file with nine passing tests. Evidence should say “nine passing tests in one Supertest/Vitest harness”; it should not imply nine independent databases or a production concurrency run. The refresh scenario covers a valid signed token, stored subject binding, matching hash, revoked and expired rejection, and logout scope, all through the actual HTTP routes.
