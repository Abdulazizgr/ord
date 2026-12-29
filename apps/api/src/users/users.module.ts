import { Module } from '@nestjs/common';
import { EmployeesController } from './employees.controller';
import { EmployeesService } from './employees.service';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { PrismaService } from '../prisma.service';
import { EventsGateway } from '../events/events.gateway';

@Module({
  controllers: [UsersController, EmployeesController],
  providers: [UsersService, EmployeesService, PrismaService, EventsGateway],
  exports: [UsersService],
})
export class UsersModule {}
