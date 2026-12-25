import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { UserRole } from '@cafe/shared-types';
import { Roles, RolesGuard } from '../auth/roles.guard';
import { AuthGuard } from '@nestjs/passport';
import { AnalyticsService } from './analytics.service';

// Profit is for the owner only. The role comes from the login token, not from the request.
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.OWNER)
@Controller('analytics')
export class AnalyticsController {
  constructor(private analyticsService: AnalyticsService) {}

  @Get('dashboard')
  async getDashboard(
    @Query('timeframe') timeframe?: 'day' | 'week' | 'month' | 'year',
  ) {
    return this.analyticsService.getExecutiveDashboard(timeframe);
  }
}
