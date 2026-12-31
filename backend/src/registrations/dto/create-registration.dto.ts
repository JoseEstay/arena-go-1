import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';

import { EsRiotId, Limpio } from '../../common/texto.js';

/** Un jugador del equipo. */
export class MemberDto {
  @EsRiotId()
  riotId!: string;

  @IsOptional() @IsBoolean()
  isSubstitute?: boolean;
}

/** Lo que manda el capitán. En un torneo individual va vacío: {} */
export class CreateRegistrationDto {
  @Limpio() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(40)
  teamName?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(7)
  @ValidateNested({ each: true }) @Type(() => MemberDto)
  members?: MemberDto[];
}