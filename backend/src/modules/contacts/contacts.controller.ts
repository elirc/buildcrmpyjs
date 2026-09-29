import type { Request, Response } from "express";

import { contactsService } from "./contacts.service.js";
import { listContactsQuerySchema } from "./contacts.schemas.js";

export class ContactsController {
  async list(req: Request, res: Response) {
    const query = listContactsQuerySchema.parse(req.query);
    res.json(await contactsService.list(query));
  }

  async get(req: Request, res: Response) {
    res.json(await contactsService.get(String(req.params.id)));
  }

  async create(req: Request, res: Response) {
    res.status(201).json(await contactsService.create(req.body));
  }

  async update(req: Request, res: Response) {
    res.json(await contactsService.update(String(req.params.id), req.body));
  }

  async remove(req: Request, res: Response) {
    await contactsService.remove(String(req.params.id));
    res.status(204).send();
  }
}

export const contactsController = new ContactsController();
