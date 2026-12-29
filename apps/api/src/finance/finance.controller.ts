import { Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@cafe/shared-types';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { FinanceService } from './finance.service';
import { StockHistoryService } from './stock-history.service';

@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.OWNER)
@Controller('finance')
export class FinanceController {
  constructor(
    private finance: FinanceService,
    private history: StockHistoryService,
  ) {}

  @Get()
  report(@Query('from') from: string, @Query('to') to: string) {
    return this.finance.report(from, to);
  }

  /** After the first full stock count, so counting is not shown as profit. */
  @Post('starting-stock')
  restart(@Req() req: any) {
    return this.history.restart(req.user);
  }
}
