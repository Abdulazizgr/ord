import { Controller, Get } from '@nestjs/common';

@Controller()
export class AppController {
  @Get()
  getHealth() {
    return {
      status: 'ok',
      service: '5G Chicken API',
      message: '☕ 5G Chicken API is running on Vercel Serverless',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('api')
  getApiHealth() {
    return this.getHealth();
  }

  @Get('health')
  getHealthCheck() {
    return {
      status: 'healthy',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }
}
