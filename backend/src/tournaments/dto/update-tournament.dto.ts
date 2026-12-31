import { IsDate, IsInt, IsNotEmpty, IsOptional, MaxLength, Min, IsString, Max, ValidateIf } from "class-validator";
import { Type } from "class-transformer";


export class UpdateTournamentDto {
     @ValidateIf((_, valor) => valor !== undefined)
  @IsString() @IsNotEmpty() @MaxLength(80)
  name?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  description?: string;

  @IsOptional() @Type(() => Date) @IsDate()
  startsAt?: Date;

  @IsOptional() @IsString() @MaxLength(200)
  prize?: string;

  @ValidateIf((_, valor) => valor !== undefined)
  @IsInt() @Min(2) @Max(64)
  maxSlots?: number;
}