import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class UpdateMeDto {
    @IsOptional() @IsString() @IsNotEmpty() @MaxLength(60)
    name?: string;

    @IsOptional()
    @Matches(/^[^#]{3,16}#[\p{L}\p{N}]{3,5}$/u, { message: 'riotId debe tener el formato Nombre#TAG' })
    riotId?: string;
}