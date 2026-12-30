import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';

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

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateTournamentDto: UpdateTournamentDto) {
    return this.tournamentsService.update(+id, updateTournamentDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.tournamentsService.remove(+id);
  }
}
