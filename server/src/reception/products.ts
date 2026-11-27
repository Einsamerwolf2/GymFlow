import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../auth/middleware.js';
import { hasPermission } from '../auth/permissions.js';
import { prisma } from '../db.js';
import {
  accountFromResponse,
  isRecord,
  parseId,
  parseMoney,
  reportApiError,
  writeAudit,
} from './common.js';
import { ApiError, runIdempotent } from './idempotency.js';

type ProductFields = {
  sku?: string | null;
  name?: string;
  description?: string | null;
  price?: Prisma.Decimal;
  stockQuantity?: number;
  isActive?: boolean;
};

function parseProductFields(body: unknown, partial = false): ProductFields {
  if (!isRecord(body)) {
    throw new ApiError(400, 'A JSON product body is required.');
  }
  const fields: ProductFields = {};

  if (!partial || 'sku' in body) {
    if (body.sku === undefined || body.sku === null || body.sku === '') {
      fields.sku = null;
    } else if (typeof body.sku === 'string') {
      const sku = body.sku.trim().toUpperCase();
      if (sku.length > 64 || !/^[A-Z0-9._-]+$/.test(sku)) {
        throw new ApiError(
          400,
          'SKU must use at most 64 letters, numbers, dots, underscores, or hyphens.',
        );
      }
      fields.sku = sku;
    } else {
      throw new ApiError(400, 'SKU is invalid.');
    }
  }
  if (!partial || 'name' in body) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 120) {
      throw new ApiError(400, 'Product name must contain 2 to 120 characters.');
    }
    fields.name = name;
  }
  if (!partial || 'description' in body) {
    if (
      body.description !== undefined &&
      body.description !== null &&
      typeof body.description !== 'string'
    ) {
      throw new ApiError(400, 'Product description is invalid.');
    }
    const description =
      typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length > 1000) {
      throw new ApiError(
        400,
        'Product description must be 1000 characters or fewer.',
      );
    }
    fields.description = description || null;
  }
  if (!partial || 'price' in body) {
    const price = parseMoney(body.price);
    if (!price) {
      throw new ApiError(
        400,
        'Enter a positive price with at most two decimal places.',
      );
    }
    fields.price = price;
  }
  if (!partial || 'stockQuantity' in body) {
    if (
      typeof body.stockQuantity !== 'number' ||
      !Number.isSafeInteger(body.stockQuantity) ||
      body.stockQuantity < 0 ||
      body.stockQuantity > 1_000_000
    ) {
      throw new ApiError(
        400,
        'Stock quantity must be an integer from 0 to 1000000.',
      );
    }
    fields.stockQuantity = body.stockQuantity;
  }
  if ('isActive' in body) {
    if (typeof body.isActive !== 'boolean') {
      throw new ApiError(400, 'Product active status must be true or false.');
    }
    fields.isActive = body.isActive;
  }
  return fields;
}

function presentProduct(product: {
  id: number;
  sku: string | null;
  name: string;
  description: string | null;
  price: Prisma.Decimal;
  stockQuantity: number;
  isActive: boolean;
  updatedAt: Date;
}) {
  return {
    ...product,
    price: product.price.toFixed(2),
  };
}

export const productsRouter = Router();

productsRouter.get('/', authenticate, async (_req, res) => {
  const actor = accountFromResponse(res);
  if (!actor || !hasPermission(actor.role, 'products:read')) {
    res
      .status(actor ? 403 : 401)
      .json({ error: 'You do not have permission to view products.' });
    return;
  }
  const products = await prisma.product.findMany({
    where: {
      gymId: actor.gymId,
      ...(hasPermission(actor.role, 'products:manage')
        ? {}
        : { isActive: true }),
    },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
  });
  res.json({ products: products.map(presentProduct) });
});

productsRouter.post(
  '/',
  authenticate,
  requirePermission('products:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const fields = parseProductFields(req.body);
      const { name, price, stockQuantity } = fields;
      if (
        name === undefined ||
        price === undefined ||
        stockQuantity === undefined
      ) {
        throw new Error('Validated product fields are incomplete.');
      }
      const result = await runIdempotent(
        actor,
        req.get('Idempotency-Key') ?? '',
        'product:create',
        fields,
        async (transaction) => {
          const created = await transaction.product.create({
            data: {
              gymId: actor.gymId,
              ...fields,
              name,
              price,
              stockQuantity,
            },
          });
          await writeAudit(
            transaction,
            actor,
            'PRODUCT_CREATED',
            'Product',
            created.id,
            {
              name: created.name,
              sku: created.sku,
              price: created.price.toFixed(2),
              stockQuantity: created.stockQuantity,
            },
          );
          return {
            statusCode: 201,
            body: { product: presentProduct(created) },
          };
        },
      );
      res.status(result.statusCode).json(result.body);
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        res
          .status(409)
          .json({ error: 'A product with this SKU already exists.' });
        return;
      }
      throw error;
    }
  },
);

productsRouter.patch(
  '/:id',
  authenticate,
  requirePermission('products:manage'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const id = parseId(req.params.id);
    if (!actor || !id) {
      res
        .status(400)
        .json({ error: 'A valid product identifier is required.' });
      return;
    }
    try {
      const fields = parseProductFields(req.body, true);
      if (Object.keys(fields).length === 0) {
        res
          .status(400)
          .json({ error: 'Provide at least one product field to update.' });
        return;
      }
      const product = await prisma.$transaction(async (transaction) => {
        const updated = await transaction.product.updateMany({
          where: { id, gymId: actor.gymId },
          data: fields,
        });
        if (updated.count !== 1) {
          throw new ApiError(404, 'Product not found.');
        }
        const saved = await transaction.product.findUniqueOrThrow({
          where: { id },
        });
        await writeAudit(transaction, actor, 'PRODUCT_UPDATED', 'Product', id, {
          changedFields: Object.keys(fields),
        });
        return saved;
      });
      res.json({ product: presentProduct(product) });
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        res
          .status(409)
          .json({ error: 'A product with this SKU already exists.' });
        return;
      }
      throw error;
    }
  },
);
