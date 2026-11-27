import {
  MembershipStatus,
  PaymentMethod,
  ProductSaleStatus,
  Prisma,
} from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../auth/middleware.js';
import { prisma } from '../db.js';
import {
  accountFromResponse,
  createPaymentReceipt,
  isRecord,
  listPageSize,
  paidAmount,
  paidPaymentsInclude,
  parseId,
  parsePageParam,
  reportApiError,
} from './common.js';
import { dateAtMidnight, dateOnly, gymDate } from './domain.js';
import { ApiError, runIdempotent } from './idempotency.js';

type SaleInput = {
  mode: 'PAY_NOW' | 'ON_ACCOUNT';
  memberId: number | null;
  customerName: string | null;
  items: { productId: number; quantity: number }[];
  method: PaymentMethod | null;
  receiptNumber: string | null;
  notes: string | null;
};

export function assertAccountChargeMembership(
  price: Prisma.Decimal,
  totalPaid: Prisma.Decimal,
): void {
  if (price.lessThanOrEqualTo(0)) {
    throw new ApiError(
      409,
      'A free membership does not allow products to be charged to the member account.',
      'FREE_MEMBERSHIP_CREDIT_NOT_ALLOWED',
    );
  }
  if (totalPaid.lessThan(price)) {
    throw new ApiError(
      409,
      'The active membership must be fully paid before charging products to the account.',
      'CURRENT_MEMBERSHIP_UNPAID',
    );
  }
}

function optionalText(
  value: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new ApiError(400, `${field} is invalid.`);
  }
  return value.trim() || null;
}

export function parseSaleInput(body: unknown): SaleInput {
  if (!isRecord(body)) {
    throw new ApiError(400, 'A JSON product-sale body is required.');
  }
  if (body.mode !== 'PAY_NOW' && body.mode !== 'ON_ACCOUNT') {
    throw new ApiError(
      400,
      'Choose whether to pay now or charge the member account.',
    );
  }
  const memberId =
    body.memberId === undefined ||
    body.memberId === null ||
    body.memberId === ''
      ? null
      : typeof body.memberId === 'number' &&
          Number.isSafeInteger(body.memberId) &&
          body.memberId > 0
        ? body.memberId
        : NaN;
  if (Number.isNaN(memberId)) {
    throw new ApiError(400, 'Choose a valid member.');
  }
  if (
    !Array.isArray(body.items) ||
    body.items.length < 1 ||
    body.items.length > 50
  ) {
    throw new ApiError(
      400,
      'A sale must contain between 1 and 50 product lines.',
    );
  }
  const seenProducts = new Set<number>();
  const items = body.items.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.productId !== 'number' ||
      !Number.isSafeInteger(item.productId) ||
      item.productId < 1 ||
      typeof item.quantity !== 'number' ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 1_000_000
    ) {
      throw new ApiError(
        400,
        'Each product line must have a valid product and quantity.',
      );
    }
    if (seenProducts.has(item.productId)) {
      throw new ApiError(400, 'A product may only appear once in the sale.');
    }
    seenProducts.add(item.productId);
    return { productId: item.productId, quantity: item.quantity };
  });

  if (body.mode === 'ON_ACCOUNT' && memberId === null) {
    throw new ApiError(400, 'Choose a member before charging their account.');
  }
  let method: PaymentMethod | null = null;
  if (body.mode === 'PAY_NOW') {
    method =
      Object.values(PaymentMethod).find(
        (candidate) => candidate === body.method,
      ) ?? null;
    if (!method) {
      throw new ApiError(400, 'Choose a supported payment method.');
    }
  } else if (
    body.method !== undefined &&
    body.method !== null &&
    body.method !== ''
  ) {
    throw new ApiError(
      400,
      'Account sales are paid when the charge is settled.',
    );
  }
  const customerName =
    memberId === null
      ? optionalText(body.customerName, 'Customer name', 150)
      : null;
  if (body.mode === 'PAY_NOW' && memberId === null && !customerName) {
    throw new ApiError(
      400,
      'Enter the customer name for a counter sale.',
      'CUSTOMER_NAME_REQUIRED',
    );
  }

  return {
    mode: body.mode,
    memberId,
    customerName,
    items,
    method,
    receiptNumber:
      body.mode === 'PAY_NOW'
        ? optionalText(body.receiptNumber, 'Receipt number', 100)
        : null,
    notes: optionalText(body.notes, 'Sale notes', 1000),
  };
}

function presentSale(sale: {
  id: number;
  total: Prisma.Decimal;
  status: ProductSaleStatus;
  paymentMethod: PaymentMethod | null;
  paidAt: Date | null;
  dueAt: Date | null;
  receiptNumber: string | null;
  customerName: string | null;
  createdAt: Date;
  gymId: number;
  gym: { name: string };
  member: {
    id: number;
    memberCode: string;
    goer: { name: string };
  } | null;
  items: {
    id: number;
    productName: string;
    sku: string | null;
    unitPrice: Prisma.Decimal;
    quantity: number;
    lineTotal: Prisma.Decimal;
  }[];
}) {
  return {
    id: sale.id,
    total: sale.total.toFixed(2),
    status: sale.status,
    paymentMethod: sale.paymentMethod,
    paidAt: sale.paidAt,
    dueAt: sale.dueAt ? dateOnly(sale.dueAt) : null,
    receiptNumber: sale.receiptNumber,
    createdAt: sale.createdAt,
    customerName: sale.member?.goer.name ?? sale.customerName,
    receipt:
      sale.status === ProductSaleStatus.PAID &&
      sale.paymentMethod &&
      sale.paidAt
        ? createPaymentReceipt({
            gymId: sale.gymId,
            entityId: sale.id,
            kind: 'V',
            gymName: sale.gym.name,
            customerName:
              sale.member?.goer.name ??
              sale.customerName ??
              'Cliente de balcão',
            customerCode: sale.member?.memberCode ?? null,
            service: 'Venda de produtos',
            amount: sale.total.toFixed(2),
            paymentMethod: sale.paymentMethod,
            paidAt: sale.paidAt,
            externalReference: sale.receiptNumber,
            items: sale.items.map((item) => ({
              name: item.productName,
              quantity: item.quantity,
              amount: item.lineTotal.toFixed(2),
            })),
          })
        : null,
    member: sale.member
      ? {
          id: sale.member.id,
          memberCode: sale.member.memberCode,
          name: sale.member.goer.name,
        }
      : null,
    items: sale.items.map((item) => ({
      id: item.id,
      productName: item.productName,
      sku: item.sku,
      unitPrice: item.unitPrice.toFixed(2),
      quantity: item.quantity,
      lineTotal: item.lineTotal.toFixed(2),
    })),
  };
}

const saleInclude = {
  gym: { select: { name: true } },
  member: {
    select: {
      id: true,
      memberCode: true,
      goer: { select: { name: true } },
    },
  },
  items: {
    orderBy: { id: 'asc' as const },
  },
};

export const productSalesRouter = Router();

productSalesRouter.get(
  '/',
  authenticate,
  requirePermission('product-sales:read'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const page = parsePageParam(req.query.page);
    if (!page) {
      res.status(400).json({ error: 'A valid page number is required.' });
      return;
    }
    const where = { gymId: actor.gymId };
    const [total, sales] = await Promise.all([
      prisma.productSale.count({ where }),
      prisma.productSale.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * listPageSize,
        take: listPageSize,
        include: saleInclude,
      }),
    ]);
    res.json({
      sales: sales.map(presentSale),
      page,
      pageSize: listPageSize,
      total,
    });
  },
);

productSalesRouter.get(
  '/accounts/:memberId',
  authenticate,
  requirePermission('account-charges:read'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const memberId = parseId(req.params.memberId);
    if (!actor || !memberId) {
      res.status(400).json({ error: 'A valid member identifier is required.' });
      return;
    }
    const member = await prisma.member.findFirst({
      where: { id: memberId, goer: { is: { gymId: actor.gymId } } },
      select: { id: true },
    });
    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    const sales = await prisma.productSale.findMany({
      where: {
        gymId: actor.gymId,
        memberId,
        status: ProductSaleStatus.ON_ACCOUNT,
      },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
      include: saleInclude,
    });
    res.json({ charges: sales.map(presentSale) });
  },
);

productSalesRouter.post(
  '/',
  authenticate,
  requirePermission('product-sales:write'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const input = parseSaleInput(req.body);
      const result = await runIdempotent(
        actor,
        req.get('Idempotency-Key') ?? '',
        'product-sale:create',
        input,
        async (transaction) => {
          let dueAt: Date | null = null;
          let member: {
            id: number;
            memberCode: string;
            goer: { name: string };
          } | null = null;
          if (input.memberId !== null) {
            member = await transaction.member.findFirst({
              where: {
                id: input.memberId,
                goer: { is: { gymId: actor.gymId } },
              },
              select: {
                id: true,
                memberCode: true,
                goer: { select: { name: true } },
              },
            });
            if (!member) {
              throw new ApiError(404, 'Member not found.');
            }
          }

          if (input.mode === 'ON_ACCOUNT' && member) {
            const today = dateAtMidnight(gymDate());
            const membership = await transaction.membership.findFirst({
              where: {
                memberId: member.id,
                status: MembershipStatus.ACTIVE,
                startDate: { lte: today },
                endDate: { gt: today },
              },
              orderBy: { endDate: 'desc' },
              include: paidPaymentsInclude,
            });
            if (!membership) {
              throw new ApiError(
                409,
                'Only a member with an active membership can charge products to their account.',
                'ACTIVE_MEMBERSHIP_REQUIRED',
              );
            }
            assertAccountChargeMembership(
              membership.price,
              paidAmount(membership),
            );
            dueAt = dateAtMidnight(dateOnly(membership.endDate));
          }

          const items: {
            productId: number;
            productName: string;
            sku: string | null;
            unitPrice: Prisma.Decimal;
            quantity: number;
            lineTotal: Prisma.Decimal;
          }[] = [];
          let total = new Prisma.Decimal(0);
          for (const requested of [...input.items].sort(
            (left, right) => left.productId - right.productId,
          )) {
            const stockChange = await transaction.product.updateMany({
              where: {
                id: requested.productId,
                gymId: actor.gymId,
                isActive: true,
                stockQuantity: { gte: requested.quantity },
              },
              data: { stockQuantity: { decrement: requested.quantity } },
            });
            if (stockChange.count !== 1) {
              throw new ApiError(
                409,
                'A product is unavailable or has insufficient stock.',
                'INSUFFICIENT_STOCK',
              );
            }
            const product = await transaction.product.findFirst({
              where: { id: requested.productId, gymId: actor.gymId },
              select: {
                id: true,
                sku: true,
                name: true,
                price: true,
              },
            });
            if (!product) {
              throw new ApiError(409, 'A product is no longer available.');
            }
            const lineTotal = product.price.mul(requested.quantity);
            total = total.add(lineTotal);
            items.push({
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              unitPrice: product.price,
              quantity: requested.quantity,
              lineTotal,
            });
          }
          if (total.greaterThan('99999999.99')) {
            throw new ApiError(
              400,
              'The sale total exceeds the supported amount.',
            );
          }
          const created = await transaction.productSale.create({
            data: {
              gymId: actor.gymId,
              memberId: member?.id ?? null,
              customerName: member?.goer.name ?? input.customerName,
              createdByAccountId: actor.accountId,
              total,
              status:
                input.mode === 'PAY_NOW'
                  ? ProductSaleStatus.PAID
                  : ProductSaleStatus.ON_ACCOUNT,
              paymentMethod: input.method,
              paidAt: input.mode === 'PAY_NOW' ? new Date() : null,
              dueAt,
              receiptNumber: input.receiptNumber,
              notes: input.notes,
              items: { create: items },
            },
            include: saleInclude,
          });
          await transaction.auditLog.create({
            data: {
              gymId: actor.gymId,
              actorAccountId: actor.accountId,
              action: 'PRODUCT_SALE_CREATED',
              entityType: 'ProductSale',
              entityId: created.id,
              metadata: {
                status: created.status,
                total: created.total.toFixed(2),
                memberId: created.memberId,
                itemCount: items.length,
              },
            },
          });
          return {
            statusCode: 201,
            body: { sale: presentSale(created) },
          };
        },
      );
      res.status(result.statusCode).json(result.body);
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      throw error;
    }
  },
);

productSalesRouter.post(
  '/:id/settle',
  authenticate,
  requirePermission('product-sales:write'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    const saleId = parseId(req.params.id);
    if (!actor || !saleId || !isRecord(req.body)) {
      res.status(400).json({
        error: 'A valid sale identifier and payment body are required.',
      });
      return;
    }
    const method = Object.values(PaymentMethod).find(
      (candidate) => candidate === req.body.method,
    );
    if (!method) {
      res.status(400).json({ error: 'Choose a supported payment method.' });
      return;
    }
    const receiptNumber = optionalText(
      req.body.receiptNumber,
      'Receipt number',
      100,
    );
    try {
      const result = await runIdempotent(
        actor,
        req.get('Idempotency-Key') ?? '',
        'product-sale:settle',
        { saleId, method, receiptNumber },
        async (transaction) => {
          const sale = await transaction.productSale.findFirst({
            where: { id: saleId, gymId: actor.gymId },
            select: { id: true, status: true, total: true, memberId: true },
          });
          if (!sale) {
            throw new ApiError(404, 'Product sale not found.');
          }
          if (sale.status !== ProductSaleStatus.ON_ACCOUNT) {
            throw new ApiError(409, 'This product charge is no longer open.');
          }
          const settledAt = new Date();
          const updated = await transaction.productSale.updateMany({
            where: {
              id: sale.id,
              gymId: actor.gymId,
              status: ProductSaleStatus.ON_ACCOUNT,
            },
            data: {
              status: ProductSaleStatus.PAID,
              paymentMethod: method,
              paidAt: settledAt,
              receiptNumber,
            },
          });
          if (updated.count !== 1) {
            throw new ApiError(
              409,
              'This product charge has already been settled.',
            );
          }
          await transaction.auditLog.create({
            data: {
              gymId: actor.gymId,
              actorAccountId: actor.accountId,
              action: 'PRODUCT_ACCOUNT_CHARGE_SETTLED',
              entityType: 'ProductSale',
              entityId: sale.id,
              metadata: {
                total: sale.total.toFixed(2),
                memberId: sale.memberId,
                method,
              },
            },
          });
          const settledSale = await transaction.productSale.findUniqueOrThrow({
            where: { id: sale.id },
            include: saleInclude,
          });
          return {
            statusCode: 200,
            body: { sale: presentSale(settledSale) },
          };
        },
      );
      res.status(result.statusCode).json(result.body);
    } catch (error) {
      if (reportApiError(error, res)) {
        return;
      }
      throw error;
    }
  },
);
