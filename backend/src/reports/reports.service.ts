import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import {
  Order,
  OrderStatus,
  OrderType,
  PaymentMethod,
} from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { ReportPaymentFilter, ReportPeriod } from './dto/report-period.dto';

@Injectable()
export class ReportsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async getDashboard(
    period: ReportPeriod = ReportPeriod.DAY,
    date?: string,
    startDate?: string,
    endDate?: string,
    paymentMethod: ReportPaymentFilter = ReportPaymentFilter.ALL,
  ) {
    const { start, end } = this.periodRange(period, date, startDate, endDate);
    const orderRepository = this.dataSource.getRepository(Order);

    const summaryQuery = orderRepository
      .createQueryBuilder('purchaseOrder')
      .select('COALESCE(SUM(purchaseOrder.total_amount), 0)', 'totalRevenue')
      .addSelect('COUNT(purchaseOrder.id)', 'completedOrders')
      .addSelect(
        'COALESCE(SUM(CASE WHEN purchaseOrder.payment_method = :cash THEN purchaseOrder.total_amount ELSE 0 END), 0)',
        'cashRevenue',
      )
      .addSelect(
        'COALESCE(SUM(CASE WHEN purchaseOrder.payment_method = :transfer THEN purchaseOrder.total_amount ELSE 0 END), 0)',
        'transferRevenue',
      )
      .where('purchaseOrder.status = :status', {
        status: OrderStatus.COMPLETED,
      })
      .setParameters({
        cash: PaymentMethod.CASH,
        transfer: PaymentMethod.TRANSFER,
      })
      .andWhere('purchaseOrder.created_at >= :start', { start })
      .andWhere('purchaseOrder.created_at < :end', { end });
    if (paymentMethod !== ReportPaymentFilter.ALL) {
      summaryQuery.andWhere('purchaseOrder.payment_method = :paymentMethod', {
        paymentMethod,
      });
    }
    const summary = await summaryQuery.getRawOne<{
      totalRevenue: string;
      completedOrders: string;
      cashRevenue: string;
      transferRevenue: string;
    }>();

    const categoryQuery = this.dataSource
      .getRepository(OrderItem)
      .createQueryBuilder('orderItem')
      .innerJoin('orderItem.order', 'purchaseOrder')
      .innerJoin('orderItem.product', 'product')
      .innerJoin('product.category', 'category')
      .select('category.id', 'categoryId')
      .addSelect('category.name', 'categoryName')
      .addSelect(
        'COALESCE(SUM(orderItem.quantity * orderItem.price), 0)',
        'revenue',
      )
      .where('purchaseOrder.status = :status', {
        status: OrderStatus.COMPLETED,
      })
      .andWhere('purchaseOrder.created_at >= :start', { start })
      .andWhere('purchaseOrder.created_at < :end', { end });
    if (paymentMethod !== ReportPaymentFilter.ALL) {
      categoryQuery.andWhere('purchaseOrder.payment_method = :paymentMethod', {
        paymentMethod,
      });
    }
    const categoryRows = await categoryQuery
      .groupBy('category.id')
      .addGroupBy('category.name')
      .orderBy('revenue', 'DESC')
      .getRawMany<{
        categoryId: string;
        categoryName: string;
        revenue: string;
      }>();

    const topProductQuery = this.dataSource
      .getRepository(OrderItem)
      .createQueryBuilder('orderItem')
      .innerJoin('orderItem.order', 'purchaseOrder')
      .innerJoin('orderItem.product', 'product')
      .select('product.id', 'productId')
      .addSelect('product.name', 'productName')
      .addSelect('SUM(orderItem.quantity)', 'quantitySold')
      .addSelect(
        'COALESCE(SUM(orderItem.quantity * orderItem.price), 0)',
        'revenue',
      )
      .where('purchaseOrder.status = :status', {
        status: OrderStatus.COMPLETED,
      })
      .andWhere('purchaseOrder.created_at >= :start', { start })
      .andWhere('purchaseOrder.created_at < :end', { end });
    if (paymentMethod !== ReportPaymentFilter.ALL) {
      topProductQuery.andWhere(
        'purchaseOrder.payment_method = :paymentMethod',
        {
          paymentMethod,
        },
      );
    }
    const topProductRows = await topProductQuery
      .groupBy('product.id')
      .addGroupBy('product.name')
      .orderBy('quantitySold', 'DESC')
      .addOrderBy('revenue', 'DESC')
      .limit(5)
      .getRawMany<{
        productId: string;
        productName: string;
        quantitySold: string;
        revenue: string;
      }>();

    const latestOrdersQuery = orderRepository
      .createQueryBuilder('purchaseOrder')
      .select([
        'purchaseOrder.id',
        'purchaseOrder.orderNumber',
        'purchaseOrder.totalAmount',
        'purchaseOrder.paymentMethod',
        'purchaseOrder.createdAt',
      ])
      .where('purchaseOrder.status = :status', {
        status: OrderStatus.COMPLETED,
      })
      .andWhere('purchaseOrder.created_at >= :start', { start })
      .andWhere('purchaseOrder.created_at < :end', { end });
    if (paymentMethod !== ReportPaymentFilter.ALL) {
      latestOrdersQuery.andWhere(
        'purchaseOrder.payment_method = :paymentMethod',
        { paymentMethod },
      );
    }
    const latestOrders = await latestOrdersQuery
      .orderBy('purchaseOrder.created_at', 'DESC')
      .limit(10)
      .getMany();

    const totalRevenue = Number(summary?.totalRevenue ?? 0);
    const completedOrders = Number(summary?.completedOrders ?? 0);
    const cashRevenue = Number(summary?.cashRevenue ?? 0);
    const transferRevenue = Number(summary?.transferRevenue ?? 0);

    return {
      summary: {
        period,
        totalRevenue,
        cashRevenue,
        transferRevenue,
        completedOrders,
        averageOrderValue:
          completedOrders > 0 ? totalRevenue / completedOrders : 0,
      },
      categoryRevenue: categoryRows.map((row) => ({
        categoryId: Number(row.categoryId),
        categoryName: row.categoryName,
        revenue: Number(row.revenue),
      })),
      topProducts: topProductRows.map((row) => ({
        productId: Number(row.productId),
        productName: row.productName,
        quantitySold: Number(row.quantitySold),
        revenue: Number(row.revenue),
      })),
      latestOrders,
    };
  }

  async exportOrders(
    period: ReportPeriod,
    date: string | undefined,
    startDate: string | undefined,
    endDate: string | undefined,
    paymentMethod: ReportPaymentFilter,
  ): Promise<Buffer> {
    const { start, end } = this.periodRange(period, date, startDate, endDate);
    const ordersQuery = this.dataSource
      .getRepository(Order)
      .createQueryBuilder('purchaseOrder')
      .leftJoinAndSelect('purchaseOrder.cashier', 'cashier')
      .where('purchaseOrder.status = :status', {
        status: OrderStatus.COMPLETED,
      })
      .andWhere('purchaseOrder.created_at >= :start', { start })
      .andWhere('purchaseOrder.created_at < :end', { end });
    if (paymentMethod !== ReportPaymentFilter.ALL) {
      ordersQuery.andWhere('purchaseOrder.payment_method = :paymentMethod', {
        paymentMethod,
      });
    }
    const orders = await ordersQuery
      .orderBy('purchaseOrder.created_at', 'DESC')
      .getMany();

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Canteen POS';
    const worksheet = workbook.addWorksheet('Danh sách đơn hàng');
    worksheet.columns = [
      { header: 'Mã đơn', key: 'orderNumber', width: 14 },
      { header: 'Ngày / giờ', key: 'createdAt', width: 22 },
      { header: 'Thu ngân', key: 'cashier', width: 26 },
      { header: 'Loại đơn', key: 'orderType', width: 18 },
      { header: 'Thanh toán', key: 'paymentMethod', width: 18 },
      { header: 'Tổng tiền', key: 'totalAmount', width: 18 },
      { header: 'Trạng thái', key: 'status', width: 16 },
    ];
    worksheet.addRows(
      orders.map((order) => ({
        orderNumber: `#${order.orderNumber}`,
        createdAt: order.createdAt,
        cashier: order.cashier?.fullName ?? '',
        orderType:
          order.orderType === OrderType.EAT_IN ? 'Ăn tại chỗ' : 'Mang đi',
        paymentMethod:
          order.paymentMethod === PaymentMethod.CASH
            ? 'Tiền mặt'
            : 'Chuyển khoản',
        totalAmount: Number(order.totalAmount),
        status: 'Hoàn thành',
      })),
    );
    worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    worksheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF97316' },
    };
    worksheet.autoFilter = {
      from: 'A1',
      to: `G${Math.max(1, worksheet.rowCount)}`,
    };
    worksheet.views = [{ state: 'frozen', ySplit: 1 }];

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  private periodRange(
    period: ReportPeriod,
    date?: string,
    startDate?: string,
    endDate?: string,
  ) {
    if (Boolean(startDate) !== Boolean(endDate)) {
      throw new BadRequestException('Cần chọn đầy đủ từ ngày và đến ngày');
    }

    if (startDate && endDate) {
      const start = this.parseDate(startDate);
      const end = this.parseDate(endDate);
      if (end < start) {
        throw new BadRequestException(
          'Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu',
        );
      }
      end.setDate(end.getDate() + 1);
      return { start, end };
    }

    if (date) {
      const start = this.parseDate(date);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      return { start, end };
    }

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    if (period === ReportPeriod.WEEK) {
      const day = start.getDay();
      const daysSinceMonday = day === 0 ? 6 : day - 1;
      start.setDate(start.getDate() - daysSinceMonday);
    } else if (period === ReportPeriod.MONTH) {
      start.setDate(1);
    }

    const end = new Date(start);
    if (period === ReportPeriod.MONTH) end.setMonth(end.getMonth() + 1);
    else if (period === ReportPeriod.WEEK) end.setDate(end.getDate() + 7);
    else end.setDate(end.getDate() + 1);
    return { start, end };
  }

  private parseDate(value: string) {
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);
    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      throw new BadRequestException('Ngày báo cáo không hợp lệ');
    }
    return parsed;
  }
}
