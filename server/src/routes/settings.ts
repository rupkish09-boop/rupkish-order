import { Router } from 'express';
import { z } from 'zod';
import { getAppSettings } from '../models/Setting.js';
import { isTransactionSupported } from '../config/db.js';
import { AuthRequest } from '../middleware/auth.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const settings = await getAppSettings(req.userId!);
    res.json({
      success: true,
      data: {
        ...settings.toJSON(),
        transactionsSupported: isTransactionSupported(),
      },
    });
  })
);

router.put(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const schema = z.object({
      businessName: z.string().trim().min(1).optional(),
      currencySymbol: z.string().trim().min(1).optional(),
      allowInsufficientStockOrders: z.boolean().optional(),
      defaultLowStockThreshold: z.coerce.number().int().min(0).optional(),
      autoMarkOrderDelivered: z.boolean().optional(),
    });
    const parsed = schema.parse(req.body);
    const settings = await getAppSettings(req.userId!);

    if (parsed.businessName !== undefined) settings.businessName = parsed.businessName;
    if (parsed.currencySymbol !== undefined) settings.currencySymbol = parsed.currencySymbol;
    if (parsed.allowInsufficientStockOrders !== undefined) {
      settings.allowInsufficientStockOrders = parsed.allowInsufficientStockOrders;
    }
    if (parsed.defaultLowStockThreshold !== undefined) {
      settings.defaultLowStockThreshold = parsed.defaultLowStockThreshold;
    }
    if (parsed.autoMarkOrderDelivered !== undefined) {
      settings.autoMarkOrderDelivered = parsed.autoMarkOrderDelivered;
    }

    await settings.save();
    res.json({
      success: true,
      data: {
        ...settings.toJSON(),
        transactionsSupported: isTransactionSupported(),
      },
    });
  })
);

export default router;
