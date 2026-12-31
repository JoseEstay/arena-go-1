import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

import { Limpio } from '../../common/texto.js';

export class CancelRegistrationDto {
  @Limpio() @IsString() @IsNotEmpty() @MaxLength(200)
  reason!: string;
}
