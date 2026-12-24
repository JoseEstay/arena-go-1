import { Controller, Get } from '@nestjs/common';

import { Public } from '../auth/decorators.js';

@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }
}
// Para saber si el sistema o servidor esta arrbia
