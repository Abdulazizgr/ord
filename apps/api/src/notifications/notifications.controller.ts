import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('vapid-public-key')
  getVapidPublicKey() {
    return this.notificationsService.getVapidPublicKey();
  }

  @Post('subscribe')
  subscribe(
    @Body() body: { userId: string; role: string; subscription: any },
  ) {
    return this.notificationsService.saveSubscription(
      body.userId,
      body.role,
      body.subscription,
    );
  }

  @Post('unsubscribe')
  unsubscribe(@Body() body: { endpoint: string }) {
    return this.notificationsService.removeSubscription(body.endpoint);
  }

  @Get()
  getForRole(
    @Query('role') role: string,
    @Query('userId') userId?: string,
    @Query('since') since?: string,
  ) {
    const parsedSince = since ? parseInt(since, 10) : undefined;
    return this.notificationsService.getNotificationsForRole(role, userId, parsedSince);
  }
}
