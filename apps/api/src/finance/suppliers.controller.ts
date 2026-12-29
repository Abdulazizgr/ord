import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@cafe/shared-types';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { Funding } from './finance.util';
import { PurchaseInput, PurchasesService } from './purchases.service';
import { SupplierInput, SuppliersService } from './suppliers.service';

// The owner passes every role check. The person acting always comes from the login token.
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.MANAGER)
@Controller('suppliers')
export class SuppliersController {
  constructor(private suppliers: SuppliersService) {}

  @Get()
  list() {
    return this.suppliers.list();
  }

  @Post()
  create(@Req() req: any, @Body() body: SupplierInput) {
    return this.suppliers.create(body, req.user);
  }

  @Post('payments/:id/cancel')
  cancelPayment(@Req() req: any, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.suppliers.cancelPayment(id, body.reason, req.user);
  }

  @Get(':id')
  profile(@Req() req: any, @Param('id') id: string) {
    return this.suppliers.profile(id, req.user);
  }

  @Patch(':id')
  update(@Req() req: any, @Param('id') id: string, @Body() body: SupplierInput) {
    return this.suppliers.update(id, body, req.user);
  }

  @Post(':id/payments')
  pay(@Req() req: any, @Param('id') id: string, @Body() body: { amount: number; funding: Funding; note?: string; date?: string }) {
    return this.suppliers.pay(id, body, req.user);
  }
}

@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.MANAGER)
@Controller('purchases')
export class PurchasesController {
  constructor(private purchases: PurchasesService) {}

  @Get()
  list(@Req() req: any, @Query('from') from: string, @Query('to') to: string) {
    return this.purchases.list(from, to, req.user);
  }

  @Get('items')
  items() {
    return this.purchases.items();
  }

  @Post()
  create(@Req() req: any, @Body() body: PurchaseInput) {
    return this.purchases.create(body, req.user);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.purchases.cancel(id, body.reason, req.user);
  }
}
