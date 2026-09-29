import { Prisma } from "@prisma/client";

import { prisma } from "../../db/prisma.js";
import { AppError } from "../../shared/errors/AppError.js";
import type { CreateContactInput, ListContactsQuery, UpdateContactInput } from "./contacts.schemas.js";

// Output allowlist: the API never leaks columns it did not decide to publish (same idea as toPublicUser).
export const contactSelect = {
  id: true, firstName: true, lastName: true, email: true, phone: true, jobTitle: true,
  companyId: true, createdAt: true, updatedAt: true
} satisfies Prisma.ContactSelect;

function notFound(): never {
  // 404, not 403: a caller who is allowed to read contacts learns nothing extra from "it exists but is deleted".
  throw new AppError("Contact not found", 404, "CONTACT_NOT_FOUND");
}

export class ContactsService {
  async list(query: ListContactsQuery) {
    const where: Prisma.ContactWhereInput = { deletedAt: null };
    if (query.q) {
      where.OR = [
        { firstName: { contains: query.q, mode: "insensitive" } },
        { lastName: { contains: query.q, mode: "insensitive" } },
        { email: { contains: query.q, mode: "insensitive" } }
      ];
    }
    const [total, items] = await Promise.all([
      prisma.contact.count({ where }),
      prisma.contact.findMany({
        where, select: contactSelect,
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize
      })
    ]);
    // Clamp: asking for a page past the end returns an empty list, never an error.
    return { items, page: query.page, pageSize: query.pageSize, total, pageCount: Math.max(1, Math.ceil(total / query.pageSize)) };
  }

  async get(id: string) {
    const contact = await prisma.contact.findFirst({ where: { id, deletedAt: null }, select: contactSelect });
    return contact ?? notFound();
  }

  async create(input: CreateContactInput) {
    try {
      return await prisma.contact.create({ data: input, select: contactSelect });
    } catch (error) {
      // A foreign-key failure (P2003) means the companyId names a company that does not exist.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new AppError("Company not found", 400, "COMPANY_NOT_FOUND");
      }
      throw error;
    }
  }

  async update(id: string, input: UpdateContactInput) {
    // updateMany carries the "not deleted" predicate; a count of 0 is the 404, with no read-then-write race.
    const result = await prisma.contact.updateMany({ where: { id, deletedAt: null }, data: input });
    if (result.count === 0) notFound();
    return this.get(id);
  }

  async remove(id: string, now = new Date()) {
    // Soft delete: notes, tasks and opportunities keep their reference; the row simply stops being listed.
    const result = await prisma.contact.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: now } });
    if (result.count === 0) notFound();
  }
}

export const contactsService = new ContactsService();
