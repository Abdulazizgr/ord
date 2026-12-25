import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@cafe/shared-types';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { CashService } from './cash.service';
import { CategoryInput, ExpenseInput, ExpensesService } from './expenses.service';
import { Funding } from './finance.util';
import { EmployeeInput, PayrollService } from './payroll.service';
import { ReportsService } from './reports.service';
import { DeliveryInput, SupplierInput, SuppliersService } from './suppliers.service';

// The owner passes every role check. The person acting always comes from the login token.
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.MANAGER)
@Controller('finance')
export class FinanceController {
  constructor(
    private suppliers: SuppliersService,
    private expenses: ExpensesService,
    private cash: CashService,
  ) {}

  @Get('suppliers')
  listSuppliers() {
    return this.suppliers.list();
  }

  @Post('suppliers')
  createSupplier(@Req() req: any, @Body() body: SupplierInput) {
    return this.suppliers.create(body, req.user);
  }

  @Get('suppliers/:id')
  supplierProfile(@Req() req: any, @Param('id') id: string) {
    return this.suppliers.profile(id, req.user);
  }

  @Patch('suppliers/:id')
  updateSupplier(@Req() req: any, @Param('id') id: string, @Body() body: SupplierInput) {
    return this.suppliers.update(id, body, req.user);
  }

  @Post('suppliers/:id/payments')
  paySupplier(
    @Req() req: any,
    @Param('id') id: string,
    @Body() body: { funding: Funding; purchaseOrderId?: string | null; notes?: string; date?: string },
  ) {
    return this.suppliers.pay(id, body, req.user);
  }

  @Post('supplier-payments/:id/cancel')
  cancelSupplierPayment(@Req() req: any, @Param('id') id: string, @Body() body: { reason: string }) {
    return this.suppliers.cancelPayment(id, body.reason, req.user);
  }

  @Get('purchases')
  purchaseHistory(@Query('month') month?: string) {
    return this.suppliers.purchaseHistory(month);
  }

  @Get('items')
  purchasableItems() {
    return this.suppliers.purchasableItems();
  }

  @Post('deliveries')
  receiveDelivery(@Req() req: any, @Body() body: DeliveryInput) {
    return this.suppliers.receiveDelivery(body, req.user);
  }

  @Post('deliveries/:id/cancel')
  cancelDelivery(@Req() req: any, @Param('id') id: string, @Body() body: { reason: string }) {
    return this.suppliers.cancelDelivery(id, body.reason, req.user);
  }

  @Get('expenses')
  listExpenses(@Req() req: any, @Query('month') month?: string) {
    return this.expenses.list(month, req.user);
  }

  @Get('expense-categories')
  expenseCategories() {
    return this.expenses.categories();
  }

  @Roles(UserRole.OWNER)
  @Post('expense-categories')
  addExpenseCategory(@Body() body: CategoryInput) {
    return this.expenses.addCategory(body);
  }

  @Roles(UserRole.OWNER)
  @Patch('expense-categories/:id')
  updateExpenseCategory(@Param('id') id: string, @Body() body: CategoryInput) {
    return this.expenses.updateCategory(id, body);
  }

  @Roles(UserRole.OWNER)
  @Delete('expense-categories/:id')
  removeExpenseCategory(@Param('id') id: string) {
    return this.expenses.removeCategory(id);
  }

  @Post('expenses')
  createExpense(@Req() req: any, @Body() body: ExpenseInput) {
    return this.expenses.create(body, req.user);
  }

  @Patch('expenses/:id')
  updateExpense(@Req() req: any, @Param('id') id: string, @Body() body: ExpenseInput) {
    return this.expenses.update(id, body, req.user);
  }

  @Post('expenses/:id/cancel')
  cancelExpense(@Req() req: any, @Param('id') id: string, @Body() body: { reason: string }) {
    return this.expenses.cancel(id, body.reason, req.user);
  }

  @Get('cash')
  cashDay(@Req() req: any, @Query('date') date?: string) {
    return this.cash.getDay(date, req.user);
  }

  @Post('cash/opening')
  setOpening(@Req() req: any, @Body() body: { date?: string; openingCash: number }) {
    return this.cash.setOpening(body, req.user);
  }

  @Post('cash/close')
  closeDay(@Req() req: any, @Body() body: { date?: string; countedCash: number; notes?: string }) {
    return this.cash.close(body, req.user);
  }

  @Roles(UserRole.OWNER)
  @Post('cash/reopen')
  reopenDay(@Req() req: any, @Body() body: { date: string }) {
    return this.cash.reopen(body.date, req.user);
  }

  @Post('cash/tips')
  payTips(@Req() req: any, @Body() body: { amount: number; notes?: string }) {
    return this.cash.payTips(body, req.user);
  }

  @Post('cash/tips/:id/cancel')
  cancelTips(@Req() req: any, @Param('id') id: string, @Body() body: { reason: string }) {
    return this.cash.cancelTips(id, body.reason, req.user);
  }
}

@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.OWNER)
@Controller('finance')
export class OwnerFinanceController {
  constructor(
    private payroll: PayrollService,
    private reports: ReportsService,
  ) {}

  @Get('report')
  monthlyReport(@Query('month') month?: string) {
    return this.reports.monthly(month);
  }

  @Get('employees')
  listEmployees() {
    return this.payroll.listEmployees();
  }

  @Post('employees')
  createEmployee(@Body() body: EmployeeInput) {
    return this.payroll.createEmployee(body);
  }

  @Patch('employees/:id')
  updateEmployee(@Param('id') id: string, @Body() body: EmployeeInput) {
    return this.payroll.updateEmployee(id, body);
  }

  @Post('advances')
  giveAdvance(
    @Req() req: any,
    @Body() body: { employeeId: string; amount: number; date?: string; notes?: string; funding: Funding },
  ) {
    return this.payroll.giveAdvance(body, req.user);
  }

  @Post('advances/:id/cancel')
  cancelAdvance(@Param('id') id: string, @Body() body: { reason: string }) {
    return this.payroll.cancelAdvance(id, body.reason);
  }

  @Get('payroll')
  payrollMonth(@Query('month') month?: string) {
    return this.payroll.getMonth(month);
  }

  @Post('payroll/:month/prepare')
  prepare(@Param('month') month: string) {
    return this.payroll.prepare(month);
  }

  @Post('payroll/:month/approve')
  approve(@Req() req: any, @Param('month') month: string) {
    return this.payroll.approve(month, req.user);
  }

  @Post('payroll/:month/reopen')
  reopen(@Param('month') month: string) {
    return this.payroll.reopen(month);
  }

  @Post('payroll/:month/pay-all')
  payAll(@Req() req: any, @Param('month') month: string, @Body() body: { source: 'DAILY_CASH' | 'OWNER' }) {
    return this.payroll.payAll(month, body.source, req.user);
  }

  @Patch('payroll-items/:id')
  updateItem(@Param('id') id: string, @Body() body: { bonus?: number; deduction?: number; notes?: string }) {
    return this.payroll.updateItem(id, body);
  }

  @Post('payroll-items/:id/pay')
  payItem(@Req() req: any, @Param('id') id: string, @Body() body: { funding: Funding }) {
    return this.payroll.payItem(id, body.funding, req.user);
  }

  @Post('payroll-items/:id/undo')
  undoPayment(@Param('id') id: string, @Body() body: { reason: string }) {
    return this.payroll.undoPayment(id, body.reason);
  }
}
