import { Type } from 'class-transformer';
import {
    IsString, IsNotEmpty, MaxLength, IsOptional, IsEnum, IsBoolean,
    IsInt, IsIn, IsDate, Min, Max, ValidateIf,
    ValidateNested, IsDefined, IsEmail,
} from 'class-validator';
import { BracketFormat, Game, PaymentMode } from '../../generated/prisma/enums.js';

/** Datos para la transferencia. Se guardan como texto JSON en tournament.bank_details. */
export class BankDetailsDto {
    @IsString() @IsNotEmpty()
    bank!: string;

    @IsString() @IsNotEmpty()
    accountType!: string;

    @IsString() @IsNotEmpty()
    accountNumber!: string;

    @IsString() @IsNotEmpty()
    holderName!: string;

    @IsString() @IsNotEmpty()
    rut!: string;

    @IsEmail()
    email!: string;
}

export class CreateTournamentDto {
    @IsString() @IsNotEmpty() @MaxLength(80)
    name!: string;

    @IsOptional() @IsString() @MaxLength(1000)
    description?: string;

    @IsEnum(Game)
    game!: Game;

    @IsEnum(BracketFormat)
    format!: BracketFormat;

    @IsOptional() @IsBoolean()
    grandFinalReset?: boolean;

    @IsIn([1, 5])
    teamSize!: number;

    @IsOptional() @IsInt() @Min(0)
    substitutes?: number;

    @IsInt() @Min(2) @Max(64)
    maxSlots!: number;

    @IsOptional() @Type(() => Date) @IsDate()
    startsAt?: Date;

    @IsEnum(PaymentMode)
    paymentMode!: PaymentMode;

    @ValidateIf((dto) => dto.paymentMode !== PaymentMode.FREE)
    @IsInt() @Min(1)
    entryFee?: number;

    @ValidateIf((dto) => dto.paymentMode !== PaymentMode.FREE)
    @IsDefined() @ValidateNested() @Type(() => BankDetailsDto)
    bankDetails?: BankDetailsDto;

    @IsString() @IsOptional()
    prize?: string;
}
