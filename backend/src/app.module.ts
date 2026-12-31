import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CloudflareModule } from 'nestjs-cloudflare';

import { AuthGuard } from './auth/auth.guard.js';
import { HealthController } from './health/health.controller.js';
import { MailModule } from './mail/mail.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { StorageModule } from './storage/storage.module.js';
import { TournamentsModule } from './tournaments/tournaments.module.js';
import { MeModule } from './me/me.module.js';
import { RegistrationsModule } from './registrations/registrations.module.js';

@Module({
  imports: [
    CloudflareModule.forRoot(),
    PrismaModule,
    RealtimeModule,
    StorageModule,
    MailModule,
    TournamentsModule,
    MeModule,
    RegistrationsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
