import { PaymentStatus, Prisma } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requirePermission } from '../auth/middleware.js';
import { prisma } from '../db.js';
import {
  accountFromResponse,
  createPaymentReceipt,
  parseId,
  parsePageParam,
  listPageSize,
} from './common.js';
import { dateOnly } from './domain.js';

export const paymentsRouter = Router();

paymentsRouter.get(
  '/',
  authenticate,
  requirePermission('payments:read'),
  async (req, res) => {
    const actor = accountFromResponse(res);
    if (!actor) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const search =
      typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search.length > 120) {
      res
        .status(400)
        .json({ error: 'Search text must be 120 characters or fewer.' });
      return;
    }
    const where: Prisma.PaymentWhereInput = {
      member: { is: { goer: { is: { gymId: actor.gymId } } } },
    };
    if (search) {
      where.member = {
        is: {
          goer: {
            is: {
              gymId: actor.gymId,
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search, mode: 'insensitive' } },
                {
                  member: {
                    is: {
                      memberCode: { contains: search, mode: 'insensitive' },
                    },
                  },
                },
              ],
            },
          },
        },
      };
    }
    const page = parsePageParam(req.query.page);
    if (!page) {
      res.status(400).json({ error: 'A valid page number is required.' });
      return;
    }
    const [total, payments] = await Promise.all([
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where,
        orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * listPageSize,
        take: listPageSize,
        include: {
          member: {
            select: {
              id: true,
              memberCode: true,
              goer: {
                select: {
                  name: true,
                  gymId: true,
                  gym: { select: { name: true } },
                },
              },
            },
          },
          membership: {
            select: {
              planName: true,
              months: true,
              startDate: true,
              endDate: true,
            },
          },
        },
      }),
    ]);
    res.json({
      payments: payments.map((payment) => ({
        id: payment.id,
        amount: payment.amount.toFixed(2),
        method: payment.method,
        status: payment.status,
        isHistoricalImport: payment.isHistoricalImport,
        paidAt: payment.paidAt,
        receiptNumber: payment.receiptNumber,
        reference: payment.reference,
        member: {
          id: payment.member.id,
          memberCode: payment.member.memberCode,
          name: payment.member.goer.name,
        },
        receipt:
          payment.status === PaymentStatus.PAID && !payment.isHistoricalImport
            ? createPaymentReceipt({
                gymId: payment.member.goer.gymId,
                entityId: payment.id,
                kind: 'M',
                gymName: payment.member.goer.gym.name,
                customerName: payment.member.goer.name,
                customerCode: payment.member.memberCode,
                service: payment.membership
                  ? `Mensalidade${payment.membership.planName ? ` ${payment.membership.planName}` : ''} · ${payment.membership.months} ${payment.membership.months === 1 ? 'mês' : 'meses'}`
                  : 'Pagamento',
                amount: payment.amount.toFixed(2),
                paymentMethod: payment.method,
                paidAt: payment.paidAt,
                externalReference: payment.receiptNumber ?? payment.reference,
                periodStart: payment.membership
                  ? dateOnly(payment.membership.startDate)
                  : null,
                periodEnd: payment.membership
                  ? dateOnly(payment.membership.endDate)
                  : null,
              })
            : null,
      })),
      page,
      pageSize: listPageSize,
      total,
    });
  },
);
