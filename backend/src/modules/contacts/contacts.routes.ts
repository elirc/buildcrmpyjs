import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import { ZodError, type ZodTypeAny } from "zod";

import { authMiddleware } from "../../middleware/auth.middleware.js";
import { requirePermission } from "../../middleware/requirePermission.middleware.js";
import { asyncHandler } from "../../shared/utils/asyncHandler.js";
import { contactsController } from "./contacts.controller.js";
import { createContactSchema, updateContactSchema } from "./contacts.schemas.js";

function validateBody(schema: ZodTypeAny) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ message: "Validation failed", errors: result.error.flatten() });
    }
    req.body = result.data;
    return next();
  };
}

// Query-string validation failures thrown by the controller become the same 400 shape.
function zodQueryErrors(error: unknown, _req: Request, res: Response, next: NextFunction) {
  if (error instanceof ZodError) {
    return res.status(400).json({ message: "Validation failed", errors: error.flatten() });
  }
  return next(error);
}

export const contactsRouter = Router();

// Every route requires a valid access token; the READ_ONLY role can read, writers need contacts:write.
contactsRouter.use(authMiddleware);
contactsRouter.get("/", asyncHandler(contactsController.list.bind(contactsController)));
contactsRouter.get("/:id", asyncHandler(contactsController.get.bind(contactsController)));
contactsRouter.post("/", requirePermission("contacts:write"), validateBody(createContactSchema), asyncHandler(contactsController.create.bind(contactsController)));
contactsRouter.patch("/:id", requirePermission("contacts:write"), validateBody(updateContactSchema), asyncHandler(contactsController.update.bind(contactsController)));
contactsRouter.delete("/:id", requirePermission("contacts:write"), asyncHandler(contactsController.remove.bind(contactsController)));
contactsRouter.use(zodQueryErrors);
