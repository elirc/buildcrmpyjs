import jwt, { type SignOptions } from "jsonwebtoken";

import type { Role } from "@prisma/client";
import { env } from "../../config/env.js";

type AccessTokenPayload = {
  sub: string;
  email: string;
  role: string;
  type: "access";
};

const ACCESS_ROLES = new Set<Role>([
  "SYSTEM_ADMIN",
  "SALES_MANAGER",
  "SALES_REP",
  "ACCOUNT_MANAGER",
  "EXECUTIVE_VIEWER",
  "READ_ONLY"
]);

function asObject(value: string | jwt.JwtPayload) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("JWT payload must be an object");
  }
  return value;
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`JWT ${name} claim is invalid`);
  }
  return value;
}

function parseAccessPayload(value: string | jwt.JwtPayload): AccessTokenPayload {
  const payload = asObject(value);
  const role = requiredString(payload.role, "role");
  if (!ACCESS_ROLES.has(role as Role)) {
    throw new Error("JWT role claim is invalid");
  }
  if (payload.type !== "access") {
    throw new Error("JWT type claim is invalid");
  }
  return {
    sub: requiredString(payload.sub, "sub"),
    email: requiredString(payload.email, "email"),
    role,
    type: "access"
  };
}

function parseRefreshPayload(value: string | jwt.JwtPayload): RefreshTokenPayload {
  const payload = asObject(value);
  if (payload.type !== "refresh") {
    throw new Error("JWT type claim is invalid");
  }
  return {
    sub: requiredString(payload.sub, "sub"),
    tokenId: requiredString(payload.tokenId, "tokenId"),
    type: "refresh"
  };
}

type RefreshTokenPayload = {
  sub: string;
  tokenId: string;
  type: "refresh";
};

export function signAccessToken(payload: Omit<AccessTokenPayload, "type">) {
  const options: SignOptions = {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions["expiresIn"],
    algorithm: "HS256"
  };

  return jwt.sign(
    {
      ...payload,
      type: "access"
    },
    env.JWT_ACCESS_SECRET,
    options
  );
}

export function signRefreshToken(payload: Omit<RefreshTokenPayload, "type">) {
  const options: SignOptions = {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions["expiresIn"],
    algorithm: "HS256"
  };

  return jwt.sign(
    {
      ...payload,
      type: "refresh"
    },
    env.JWT_REFRESH_SECRET,
    options
  );
}

export function verifyAccessToken(token: string) {
  return parseAccessPayload(jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ["HS256"] }));
}

export function verifyRefreshToken(token: string) {
  return parseRefreshPayload(jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ["HS256"] }));
}
