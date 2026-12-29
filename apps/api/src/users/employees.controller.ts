import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@cafe/shared-types';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { EmployeeInput, EmployeesService, PayInput } from './employees.service';
import { CreateUserDto } from './users.service';

// The owner passes every role check. Salaries are checked again in the service.
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.MANAGER)
@Controller('employees')
export class EmployeesController {
  constructor(private employees: EmployeesService) {}

  @Get()
  list(@Req() req: any) {
    return this.employees.list(req.user);
  }

  @Post()
  create(@Req() req: any, @Body() body: EmployeeInput) {
    return this.employees.create(body, req.user);
  }

  @Patch('pay')
  setPay(@Req() req: any, @Body() body: PayInput & { employeeId?: string; userId?: string }) {
    return this.employees.setPay(body, body, req.user);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() body: EmployeeInput) {
    return this.employees.update(id, body);
  }

  @Patch(':id/toggle-status')
  toggleStatus(@Param('id') id: string) {
    return this.employees.toggleStatus(id);
  }

  @Post(':id/login')
  giveLogin(@Req() req: any, @Param('id') id: string, @Body() body: CreateUserDto) {
    return this.employees.giveLogin(id, body, req.user);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.employees.remove(id);
  }
}
