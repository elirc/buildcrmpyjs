# Interview preparation from BuildCRM

BuildCRM is an Express 5 and Prisma backend with a Vite frontend shell. The `astraupskill/` course walks the auth boundary and the contacts CRUD slice behind it. This folder is the hiring-facing version: the questions a backend panel asks about exactly this code, the stories worth telling, drills for a shared screen, a take-home, and the scaling conversation.

## The pitch

"I closed a privilege-escalation hole in public registration and then built the first owned resource behind the gate it protects. Registration used to accept a `role` enum and pass it into `prisma.user.create`, so a POST could mint a `SYSTEM_ADMIN`. It now refuses the key at the schema (`backend/src/modules/auth/auth.schemas.ts:9`) and pins the role in the service (`auth.service.ts:66`), two independent defences. On top of that I added `/api/contacts`: Zod validation, a permission middleware, validated pagination bounds, soft delete, conditional `updateMany` so there is no read-then-write race, and an output allowlist so the API never publishes a column it did not choose. 16 tests pass across two Vitest files."

## Which stack this maps to

Node, TypeScript, Express 5, Prisma 5.22, Zod, Vitest 2.1.9 with Supertest. That is a common shape for a CRUD web-app role, so the questions here are asked straight, with no translation. Two facts you must volunteer rather than hide: the tests replace the Prisma client with a hoisted mock, so they prove routing, validation and error mapping but not a single PostgreSQL constraint; and there is no `users:manage` route yet, so administrators are provisioned by `prisma/seed.ts`. `astraupskill/VERIFICATION.md` says both plainly, and an interviewer who catches you overstating a mocked suite has learned more about you than any answer would have told them.

## Two weeks

- Days 1-3: `01-INTERVIEW-QUESTIONS.md` with `backend/src` open in a second window.
- Days 4-5: `02-STORIES-AND-RESUME.md`; the 60-second summary should survive being interrupted.
- Days 6-8: `03-CODE-READING-DRILL.md`, cold and timed.
- Days 9-11: `04-TAKE-HOME.md`, then grade yourself with its own rubric.
- Days 12-13: `05-SYSTEM-DESIGN-FOLLOWUPS.md` at a whiteboard.
- Every day: `06-FLASHCARDS.md`.

Chapter 08 of the course, `astraupskill/08-CRUD-CONTACTS.md`, is the companion reading for most of the technical material here; its tests run with `npx vitest run src/modules/contacts/contacts.test.ts` from `backend/`.
