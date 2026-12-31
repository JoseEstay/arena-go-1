import { Body, Controller, Param, Post } from '@nestjs/common';

import type { SessionUser } from '../auth/auth.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import { CancelRegistrationDto } from './dto/cancel-registration.dto.js';
import { CreateRegistrationDto } from './dto/create-registration.dto.js';
import { RegistrationsService } from './registrations.service.js';

@Controller()
export class RegistrationsController {
  constructor(private readonly registrationsService: RegistrationsService) {}

  @Post('tournaments/:id/registrations')
  create(
    @Param('id') id: string,
    @CurrentUser() user: SessionUser,
    @Body() dto: CreateRegistrationDto,
  ) {
    return this.registrationsService.create(id, user, dto);
  }

  @Post('registrations/:id/cancel')
  @Roles('HOST')
  cancel(
    @Param('id') id: string,
    @CurrentUser() user: SessionUser,
    @Body() dto: CancelRegistrationDto,
  ) {
    return this.registrationsService.cancel(id, user.id, dto.reason);
  }
}
