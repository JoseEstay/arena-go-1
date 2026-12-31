import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';

/** Un jugador del equipo. */
export class MemberDto {
  @Matches(/^[^#]{3,16}#[\p{L}\p{N}]{3,5}$/u, { message: 'riotId debe tener el formato Nombre#TAG' })
  riotId!: string;

  @IsOptional() @IsBoolean()
  isSubstitute?: boolean;
}

/** Lo que manda el capitán. En un torneo individual va vacío: {} */
export class CreateRegistrationDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(40)
  teamName?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(7)
  @ValidateNested({ each: true }) @Type(() => MemberDto)
  members?: MemberDto[];
}