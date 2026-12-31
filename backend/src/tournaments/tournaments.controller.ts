import { Controller, Get, Post, Body, Patch, Param } from '@nestjs/common';

import type { SessionUser } from '../auth/auth.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import { TournamentsService } from './tournaments.service.js';
import { CreateTournamentDto } from './dto/create-tournament.dto.js';
import { UpdateTournamentDto } from './dto/update-tournament.dto.js';

@Controller('tournaments')
export class TournamentsController {
  constructor(private readonly tournamentsService: TournamentsService) {}

  @Post()
  @Roles('HOST')
  create(@CurrentUser() user: SessionUser, @Body() dto: CreateTournamentDto) {
    return this.tournamentsService.create(user.id, dto);
  }

  @Get()
  @Roles('HOST')
  findAll(@CurrentUser() user: SessionUser) {
    return this.tournamentsService.findAll(user.id);
  }

  @Get('by-code/:code')
  findByCode(@Param('code') code: string) {
    return this.tournamentsService.findByCode(code);
  }

  @Get(':id')
  @Roles('HOST')
  findOne(@Param('id') id: string, @CurrentUser() user: SessionUser) {
    return this.tournamentsService.findOne(id, user.id);
  }

  @Post(':id/open')
  @Roles('HOST')
  open(@Param('id') id: string, @CurrentUser() user: SessionUser) {
    return this.tournamentsService.open(id, user.id);
  }

  @Post(':id/close')
  @Roles('HOST')
  close(@Param('id') id: string, @CurrentUser() user: SessionUser) {
    return this.tournamentsService.close(id, user.id);
  }

  @Patch(':id')
  @Roles('HOST')
  update(@Param('id') id: string, @CurrentUser() user: SessionUser, @Body() dto: UpdateTournamentDto) {
    return this.tournamentsService.update(id, user.id, dto);
  }

  @Post(':id/cancel')
  @Roles('HOST')
  cancel(@Param('id') id: string, @CurrentUser() user: SessionUser) {
    return this.tournamentsService.cancel(id, user.id);
  }
}
