import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

import { EsRiotId, Limpio } from '../../common/texto.js';

export class UpdateMeDto {
    @Limpio() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(60)
    name?: string;

    @IsOptional() @EsRiotId()
    riotId?: string;
}
