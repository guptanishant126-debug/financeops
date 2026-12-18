import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  createInvoiceRecord,
  listBudgets,
  listInvoicesWithScan,
  listVendors,
} from '../services/workflowService';

export const createInvoiceSchema = z.object({
  vendorId: z.string().uuid('Valid vendorId UUID is required'),
  invoiceNumber: z.string().trim().min(2).max(100),
  amount: z.number().positive('Amount must be positive'),
  currency: z
    .string()
    .trim()
    .length(3, 'Currency must be a 3-letter ISO code')
    .default('USD'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'dueDate must be YYYY-MM-DD'),
  lineItems: z
    .array(
      z.object({
        description: z.string().trim().min(1),
        quantity: z.number().positive(),
        unit_price: z.number().nonnegative(),
        total: z.number().nonnegative(),
      })
    )
    .default([]),
  rawText: z.string().trim().min(1).max(10000),
});

export async function listInvoicesHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const invoices = await listInvoicesWithScan();
    res.status(200).json({ invoices });
  } catch (err) {
    next(err);
  }
}

export async function createInvoiceHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const invoice = await createInvoiceRecord({
      ...req.body,
      uploadedBy: req.user!.sub,
    });
    res.status(201).json({ invoice });
  } catch (err) {
    next(err);
  }
}

export async function listVendorsHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const vendors = await listVendors();
    res.status(200).json({ vendors });
  } catch (err) {
    next(err);
  }
}

export async function listBudgetsHandler(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const budgets = await listBudgets();
    res.status(200).json({ budgets });
  } catch (err) {
    next(err);
  }
}
