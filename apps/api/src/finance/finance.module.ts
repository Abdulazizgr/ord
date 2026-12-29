import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { EventsGateway } from '../events/events.gateway';
import { InventoryModule } from '../inventory/inventory.module';
import { PayrollController } from './payroll.controller';
import { PayrollService } from './payroll.service';
import { PrismaService } from '../prisma.service';
import { CategoriesService } from './categories.service';
import { ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { MoneyService } from './money.service';
import { PurchasesService } from './purchases.service';
import { StockHistoryMiddleware, StockHistoryService } from './stock-history.service';
import { PurchasesController, SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';

@Module({
  imports: [InventoryModule],
  controllers: [ExpensesController, SuppliersController, PurchasesController, PayrollController, FinanceController],
  providers: [PrismaService, EventsGateway, MoneyService, CategoriesService, ExpensesService, SuppliersService, PurchasesService, PayrollService, FinanceService, StockHistoryService],
})
export class FinanceModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(StockHistoryMiddleware).forRoutes('*');
  }
}
