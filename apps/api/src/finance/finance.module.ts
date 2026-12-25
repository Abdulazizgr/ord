import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { EventsGateway } from '../events/events.gateway';
import { CashService } from './cash.service';
import { ExpensesService } from './expenses.service';
import { FinanceController, OwnerFinanceController } from './finance.controller';
import { MoneyService } from './money.service';
import { PayrollService } from './payroll.service';
import { ReportsService } from './reports.service';
import { SuppliersService } from './suppliers.service';

@Module({
  controllers: [FinanceController, OwnerFinanceController],
  providers: [
    PrismaService,
    EventsGateway,
    MoneyService,
    SuppliersService,
    ExpensesService,
    CashService,
    PayrollService,
    ReportsService,
  ],
  exports: [ReportsService],
})
export class FinanceModule {}
