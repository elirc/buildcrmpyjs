import request from "supertest";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    $queryRaw: vi.fn(),
    user: { findUnique: vi.fn(), create: vi.fn() },
    refreshToken: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() }
  }
}));
vi.mock("./db/prisma.js", () => ({ prisma: prismaMock }));
import { app } from "./app.js";
import { authService } from "./modules/auth/auth.service.js";
import { signAccessToken, signRefreshToken } from "./shared/utils/jwt.js";
import { hashPassword } from "./shared/utils/password.js";

describe("app health", () => {
  it("responds with ok status", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });
});

const user = {
  id: "user-1", email: "person@example.com", passwordHash: "hash",
  firstName: "Test", lastName: "Person", role: "READ_ONLY" as const, isActive: true
};

describe("public auth boundary and error responses", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("rejects public privilege selection before creating a user", async () => {
    const response = await request(app).post("/api/auth/register").send({
      email: "admin@example.com", password: "password123", firstName: "A", lastName: "D",
      role: "SYSTEM_ADMIN"
    });
    expect(response.status).toBe(400);
    expect(JSON.stringify(response.body.errors)).toContain("role cannot be set during registration");
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("assigns READ_ONLY and omits password hash on public registration", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue(user);
    const response = await request(app).post("/api/auth/register").send({
      email: user.email, password: "password123", firstName: user.firstName, lastName: user.lastName
    });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, role: "READ_ONLY", isActive: true });
    expect(response.body.passwordHash).toBeUndefined();
    expect(prismaMock.user.create).toHaveBeenCalledWith({ data: expect.objectContaining({ role: "READ_ONLY" }) });
  });

  it("keeps direct service callers from restoring a requested role", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue(user);
    await authService.register({ email: user.email, password: "password123", firstName: "Test", lastName: "Person", role: "SYSTEM_ADMIN" } as unknown as Parameters<typeof authService.register>[0]);
    expect(prismaMock.user.create).toHaveBeenCalledWith({ data: expect.objectContaining({ role: "READ_ONLY" }) });
  });

  it("returns one duplicate conflict for existing and concurrent unique emails", async () => {
    prismaMock.user.findUnique.mockResolvedValue(user);
    const existing = await request(app).post("/api/auth/register").send({ email: user.email, password: "password123", firstName: "Test", lastName: "Person" });
    expect(existing.status).toBe(409);
    prismaMock.user.findUnique.mockResolvedValueOnce(null);
    prismaMock.user.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "5.14.0" }));
    const race = await request(app).post("/api/auth/register").send({ email: "race@example.com", password: "password123", firstName: "Race", lastName: "User" });
    expect(race.status).toBe(409);
    expect(race.body.code).toBe("EMAIL_ALREADY_IN_USE");
  });

  it("maps malformed JSON and auth token failures safely", async () => {
    const malformed = await request(app).post("/api/auth/register").set("Content-Type", "application/json").send('{"email":');
    expect(malformed.status).toBe(400);
    expect(malformed.body.code).toBe("MALFORMED_JSON");
    expect((await request(app).get("/api/auth/me")).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set("Authorization", "Bearer invalid")).body.code).toBe("INVALID_ACCESS_TOKEN");
    const expired = jwt.sign({ sub: user.id, email: user.email, role: user.role, type: "access" }, "test-access-secret-12345", { expiresIn: -1 });
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${expired}`)).body.code).toBe("INVALID_ACCESS_TOKEN");
    const wrongKind = jwt.sign({ sub: user.id, email: user.email, role: user.role, type: "refresh" }, "test-access-secret-12345");
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${wrongKind}`)).body.code).toBe("INVALID_ACCESS_TOKEN");
    const malformedClaims = jwt.sign({ sub: user.id, email: user.email, role: "ROOT", type: "access" }, "test-access-secret-12345");
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${malformedClaims}`)).body.code).toBe("INVALID_ACCESS_TOKEN");
    const refresh = await request(app).post("/api/auth/refresh").send({ refreshToken: "invalid" });
    expect(refresh.status).toBe(401);
    expect(refresh.body).toEqual({ message: "Refresh token is invalid", code: "INVALID_REFRESH_TOKEN" });
  });

  it("keeps login usable while refusing inactive or incorrect credentials", async () => {
    const loginUser = { ...user, passwordHash: await hashPassword("password123") };
    prismaMock.user.findUnique.mockResolvedValueOnce(loginUser);
    const wrong = await request(app).post("/api/auth/login").send({ email: user.email, password: "wrong-password" });
    expect(wrong.status).toBe(401);
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
    prismaMock.user.findUnique.mockResolvedValueOnce(loginUser);
    prismaMock.refreshToken.create.mockResolvedValueOnce({});
    const valid = await request(app).post("/api/auth/login").send({ email: user.email, password: "password123" });
    expect(valid.status).toBe(200);
    expect(valid.body.user.role).toBe("READ_ONLY");
    expect(valid.body.accessToken).toEqual(expect.any(String));

    prismaMock.user.findUnique.mockResolvedValueOnce({ ...loginUser, isActive: false });
    const inactive = await request(app).post("/api/auth/login").send({ email: user.email, password: "password123" });
    expect(inactive.status).toBe(401);
    expect(inactive.body.code).toBe("INVALID_CREDENTIALS");
  });

  it("validates refresh storage, ownership, expiry, and logout scope", async () => {
    const refreshToken = signRefreshToken({ sub: user.id, tokenId: "refresh-1" });
    const tokenHash = crypto.createHash("sha256").update(refreshToken).digest("hex");
    prismaMock.refreshToken.findUnique.mockResolvedValueOnce({ id: "refresh-1", userId: user.id, tokenHash, revokedAt: null, expiresAt: new Date(Date.now() + 60_000) });
    prismaMock.user.findUnique.mockResolvedValueOnce(user);
    const valid = await request(app).post("/api/auth/refresh").send({ refreshToken });
    expect(valid.status).toBe(200);
    expect(valid.body.user.id).toBe(user.id);

    prismaMock.refreshToken.findUnique.mockResolvedValueOnce({ id: "refresh-1", userId: "other-user", tokenHash, revokedAt: null, expiresAt: new Date(Date.now() + 60_000) });
    const wrongOwner = await request(app).post("/api/auth/refresh").send({ refreshToken });
    expect(wrongOwner.status).toBe(401);
    expect(wrongOwner.body.code).toBe("INVALID_REFRESH_TOKEN");

    prismaMock.refreshToken.findUnique.mockResolvedValueOnce({ id: "refresh-1", userId: user.id, tokenHash, revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) });
    expect((await request(app).post("/api/auth/refresh").send({ refreshToken })).body.code).toBe("INVALID_REFRESH_TOKEN");
    prismaMock.refreshToken.findUnique.mockResolvedValueOnce({ id: "refresh-1", userId: user.id, tokenHash, revokedAt: null, expiresAt: new Date(0) });
    expect((await request(app).post("/api/auth/refresh").send({ refreshToken })).body.code).toBe("INVALID_REFRESH_TOKEN");

    prismaMock.refreshToken.updateMany.mockResolvedValueOnce({ count: 1 });
    const logout = await request(app).post("/api/auth/logout").send({ refreshToken });
    expect(logout.status).toBe(204);
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({ where: { id: "refresh-1", userId: user.id, revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it("preserves active checks, me behavior, and safe unexpected failures", async () => {
    prismaMock.user.findUnique.mockResolvedValueOnce({ ...user, isActive: false });
    const token = signAccessToken({ sub: user.id, email: user.email, role: user.role });
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`)).status).toBe(404);
    prismaMock.user.findUnique.mockResolvedValueOnce(user);
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.passwordHash).toBeUndefined();
    prismaMock.user.findUnique.mockRejectedValueOnce(new Error("database secret details"));
    const outage = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`);
    expect(outage.status).toBe(500);
    expect(outage.body).toEqual({ message: "Internal server error" });
    expect(JSON.stringify(outage.body)).not.toContain("secret");
  });
});
