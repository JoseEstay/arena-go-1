import { Controller, Get, Patch, Body } from '@nestjs/common';
import { MeService } from './me.service.js';
import { CurrentUser } from '../auth/decorators.js';
import { SessionUser } from '../auth/auth.js';
import { UpdateMeDto } from './dto/update-me.dto.js';

@Controller('me')
export class MeController {
    constructor(private readonly meService: MeService) { }

    @Get()
    findMe(@CurrentUser() user: SessionUser) {
        return { id: user.id, name: user.name, email: user.email, role: user.role, riotId: user.riotId };
    }

    @Patch()
    update(@CurrentUser() user: SessionUser, @Body() dto: UpdateMeDto) {
        return this.meService.update(user.id, dto);
    }
}

