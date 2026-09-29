# 4. Testing and debugging

The executable fixture is in `backend/src/app.test.ts`. Its mock must be hoisted because ESM imports are evaluated before ordinary test variables. The active pattern is:

```ts
const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    $queryRaw: vi.fn(),
    user: { findUnique: vi.fn(), create: vi.fn() },
    refreshToken: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() }
  }
}));
vi.mock("./db/prisma.js", () => ({ prisma: prismaMock }));
```

The mock shape follows the actual calls. If the service begins using `user.update`, add that method to the hoisted object; otherwise the test fails for the useful reason that the fixture no longer models the dependency. `beforeEach(() => { vi.resetAllMocks(); })` clears calls and queued implementations before each auth case. `clearAllMocks` alone clears call history but retains implementations and queued return values.

Debug failures from the outside inward. A 400 privilege case means inspect `registerSchema.safeParse` and the request body first. A 201 case should inspect the `prismaMock.user.create` call, not just the response, because a response could be fabricated by a stub. A 409 race case needs a real `PrismaClientKnownRequestError` with code `P2002`; a generic Error would test the 500 branch instead. A 500 outage case should assert the fixed body and that private repository text is absent.

Token failures have two independent causes. `Authorization` missing is `AUTH_REQUIRED`; malformed, expired, wrong-secret, or wrong-type access tokens are normalized to `INVALID_ACCESS_TOKEN` by `authMiddleware`. The JWT helper also rejects missing subjects, emails, invalid roles, and wrong algorithms. Refresh tokens are parsed by `refreshSchema`, then cryptographically verified by `readRefreshToken`, which maps JWT errors to `INVALID_REFRESH_TOKEN`. After verification, the service checks stored user ownership, token hash, revocation, expiry including equality, and active user. The suite covers valid refresh, wrong owner, revoked and expired records, and logout's scoped update; it does not claim rotation.

Run one focused file while iterating:

```powershell
cd backend
npm.cmd test -- --reporter=dot src/app.test.ts
```

Then run `npm.cmd run typecheck`, `npm.cmd run lint`, and `npm.cmd run build`. The test output logs AppError stacks because the app intentionally retains local `console.error`; that is expected when the assertions pass. Never silence the handler merely to make test output pretty. If lint flags a broad `unknown` access, narrow it with `instanceof` or an object guard instead of casting every error to `any`.

## How the harness works, line by line

```ts
const { prismaMock } = vi.hoisted(() => ({ prismaMock: { user: { findUnique: vi.fn(), create: vi.fn() }, ... } }));
vi.mock("./db/prisma.js", () => ({ prisma: prismaMock }));
import { app } from "./app.js";
```

- `vi.mock` calls are hoisted above every import by Vitest, so `app.js` (and through it `auth.service.js`) receives the fake. Anything the factory closes over must *also* be hoisted, which is what `vi.hoisted` provides; a plain `const prismaMock = ...` would be referenced before it exists.
- The mocked path is `"./db/prisma.js"` with the `.js` extension because this package uses NodeNext resolution: source files import each other by their emitted `.js` names, and the mock key must match the specifier the importing module uses, character for character.
- `mockResolvedValue` answers every call the same way until `vi.resetAllMocks()` in `beforeEach`; `mockResolvedValueOnce` queues answers in order, so the contacts delete test can say "first `updateMany` returns count 1, the second count 0" and the queue drains across the two requests.
- `supertest` drives the real Express app in process: middleware order, the error handler and the JSON shapes are all real; only Prisma is replaced.

Run one file: `npx vitest run src/modules/contacts/contacts.test.ts`.

