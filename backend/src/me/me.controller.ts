import { Body, Controller, Get, Inject, Patch } from '@nestjs/common';
import { CLOUDFLARE_ENV } from 'nestjs-cloudflare';

import type { Env } from '../env.js';
import { MeService } from './me.service.js';
import { CurrentUser } from '../auth/decorators.js';
import { mustVerifyEmail, type SessionUser } from '../auth/auth.js';
import { UpdateMeDto } from './dto/update-me.dto.js';

@Controller('me')
export class MeController {
    constructor(
        private readonly meService: MeService,
        @Inject(CLOUDFLARE_ENV) private readonly env: Env,
    ) { }

    @Get()
    findMe(@CurrentUser() user: SessionUser) {
        return {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            riotId: user.riotId,
            mustVerifyEmail: mustVerifyEmail(this.env, user),
        };
    }

    @Patch()
    async update(@CurrentUser() user: SessionUser, @Body() dto: UpdateMeDto) {
        const perfil = await this.meService.update(user.id, dto);
        return { ...perfil, mustVerifyEmail: mustVerifyEmail(this.env, user) };
    }
}

