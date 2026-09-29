import request from "supertest";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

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
import { signAccessToken } from "../../shared/utils/jwt.js";

const contact = {
  id: "1a2b3c4d-0000-4000-8000-000000000001", firstName: "Ada", lastName: "Lovelace", email: "ada@example.com",
  phone: null, jobTitle: "Analyst", companyId: null, createdAt: new Date("2026-01-01T00:00:00Z"), updatedAt: new Date("2026-01-01T00:00:00Z")
};
const bearer = (role: string) => `Bearer ${signAccessToken({ sub: "user-1", email: "u@example.com", role })}`;

describe("contacts CRUD: auth, role, validation, 404 vs 403, pagination", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("refuses anonymous callers with 401 before touching the database", async () => {
    const response = await request(app).get("/api/contacts");
    expect(response.status).toBe(401);
    expect(prismaMock.contact.findMany).not.toHaveBeenCalled();
  });

  it("lets READ_ONLY list with clamped pagination and hides deleted rows", async () => {
    prismaMock.contact.count.mockResolvedValue(1);
    prismaMock.contact.findMany.mockResolvedValue([contact]);
    const response = await request(app).get("/api/contacts?page=5&pageSize=500").set("authorization", bearer("READ_ONLY"));
    expect(response.status).toBe(400); // pageSize above the maximum is a validation error, not a silent clamp
    const ok = await request(app).get("/api/contacts?page=5&pageSize=10&q=ada").set("authorization", bearer("READ_ONLY"));
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ page: 5, pageSize: 10, total: 1, pageCount: 1, items: [{ id: contact.id, firstName: "Ada" }] });
    expect(prismaMock.contact.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ deletedAt: null }), skip: 40, take: 10
    }));
  });

  it("answers 403 to a READ_ONLY write and never calls create", async () => {
    const response = await request(app).post("/api/contacts").set("authorization", bearer("READ_ONLY"))
      .send({ firstName: "Ada", lastName: "Lovelace" });
    expect(response.status).toBe(403);
    expect(prismaMock.contact.create).not.toHaveBeenCalled();
  });

  it("validates the body before the service runs and creates with the output allowlist", async () => {
    const bad = await request(app).post("/api/contacts").set("authorization", bearer("SALES_REP"))
      .send({ firstName: "", lastName: "Lovelace", passwordHash: "x" });
    expect(bad.status).toBe(400);
    expect(prismaMock.contact.create).not.toHaveBeenCalled();

    prismaMock.contact.create.mockResolvedValue(contact);
    const good = await request(app).post("/api/contacts").set("authorization", bearer("SALES_REP"))
      .send({ firstName: "Ada", lastName: "Lovelace", email: "ada@example.com" });
    expect(good.status).toBe(201);
    expect(good.body.id).toBe(contact.id);
    expect(prismaMock.contact.create).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ id: true }) }));
  });

  it("maps a missing company (P2003) to a readable 400", async () => {
    prismaMock.contact.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("fk", { code: "P2003", clientVersion: "test" }));
    const response = await request(app).post("/api/contacts").set("authorization", bearer("SALES_MANAGER"))
      .send({ firstName: "Ada", lastName: "Lovelace", companyId: "1a2b3c4d-0000-4000-8000-000000000009" });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("COMPANY_NOT_FOUND");
  });

  it("updates through a conditional updateMany: count 0 is a 404, a hit re-reads the row", async () => {
    prismaMock.contact.updateMany.mockResolvedValue({ count: 0 });
    const missing = await request(app).patch(`/api/contacts/${contact.id}`).set("authorization", bearer("SALES_REP")).send({ jobTitle: "Lead" });
    expect(missing.status).toBe(404);

    prismaMock.contact.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.contact.findFirst.mockResolvedValue({ ...contact, jobTitle: "Lead" });
    const hit = await request(app).patch(`/api/contacts/${contact.id}`).set("authorization", bearer("SALES_REP")).send({ jobTitle: "Lead" });
    expect(hit.status).toBe(200);
    expect(hit.body.jobTitle).toBe("Lead");
    expect(prismaMock.contact.updateMany).toHaveBeenLastCalledWith({ where: { id: contact.id, deletedAt: null }, data: { jobTitle: "Lead" } });

    const empty = await request(app).patch(`/api/contacts/${contact.id}`).set("authorization", bearer("SALES_REP")).send({});
    expect(empty.status).toBe(400);
  });

  it("soft-deletes with 204 and a second delete is 404, not 403", async () => {
    prismaMock.contact.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const first = await request(app).delete(`/api/contacts/${contact.id}`).set("authorization", bearer("ACCOUNT_MANAGER"));
    expect(first.status).toBe(204);
    const second = await request(app).delete(`/api/contacts/${contact.id}`).set("authorization", bearer("ACCOUNT_MANAGER"));
    expect(second.status).toBe(404);
    expect(prismaMock.contact.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { deletedAt: expect.any(Date) } }));
  });
});
