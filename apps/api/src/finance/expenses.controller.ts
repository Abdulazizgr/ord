import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@cafe/shared-types';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { CategoriesService } from './categories.service';
import { ExpenseInput, ExpensesService } from './expenses.service';

// The owner passes every role check. The person acting always comes from the login token.
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.MANAGER)
@Controller('expenses')
export class ExpensesController {
  constructor(
    private expenses: ExpensesService,
    private categories: CategoriesService,
  ) {}

  @Get()
  list(@Req() req: any, @Query('from') from: string, @Query('to') to: string) {
    return this.expenses.list(from, to, req.user);
  }

  @Get('cash')
  cashToCollect(@Query('date') date: string) {
    return this.expenses.cashToCollect(date);
  }

  @Get('categories')
  listCategories() {
    return this.categories.list();
  }

  @Roles(UserRole.OWNER)
  @Post('categories')
  addCategory(@Body() body: { name?: string }) {
    return this.categories.add(body);
  }

  @Roles(UserRole.OWNER)
  @Patch('categories/:id')
  renameCategory(@Param('id') id: string, @Body() body: { name?: string }) {
    return this.categories.rename(id, body);
  }

  @Roles(UserRole.OWNER)
  @Delete('categories/:id')
  removeCategory(@Param('id') id: string) {
    return this.categories.remove(id);
  }

  @Post()
  create(@Req() req: any, @Body() body: ExpenseInput) {
    return this.expenses.create(body, req.user);
  }

  @Patch(':id')
  update(@Req() req: any, @Param('id') id: string, @Body() body: ExpenseInput) {
    return this.expenses.update(id, body, req.user);
  }

  @Post(':id/cancel')
  cancel(@Req() req: any, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.expenses.cancel(id, body.reason, req.user);
  }
}
