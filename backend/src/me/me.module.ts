import { Module } from '@nestjs/common';
import { MeService } from './me.service.js';
import { MeController } from './me.controller.js';

@Module({
  providers: [MeService],
  controllers: [MeController]
})
export class MeModule {}
