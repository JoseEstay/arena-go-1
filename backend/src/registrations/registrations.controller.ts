import { Body, Controller, Param, Post } from '@nestjs/common';

import type { SessionUser } from '../auth/auth.js';
import { CurrentUser } from '../auth/decorators.js';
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
}