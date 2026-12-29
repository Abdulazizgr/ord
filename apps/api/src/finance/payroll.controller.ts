import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@cafe/shared-types';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { Funding } from './finance.util';
import { PayrollService } from './payroll.service';

@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.OWNER)
@Controller('payroll')
export class PayrollController {
  constructor(private payroll: PayrollService) {}

  @Get()
  people(@Query('month') month: string) {
    return this.payroll.people(month);
  }

  @Patch(':month/people/:employeeId')
  adjust(@Param('month') month: string, @Param('employeeId') id: string, @Body() body: { bonus?: number; deduction?: number; note?: string }) {
    return this.payroll.adjust(month, id, body);
  }

  @Post(':month/pay')
  pay(@Req() req: any, @Param('month') month: string, @Body() body: { employeeIds: string[]; funding: Funding; date?: string }) {
    return this.payroll.pay(month, body, req.user);
  }

  @Post('payments/:id/cancel')
  cancelPayment(@Param('id') id: string, @Body() body: { reason?: string }) {
    return this.payroll.cancelPayment(id, body.reason);
  }
}
