import { Type } from 'class-transformer';
import {
    IsString, IsNotEmpty, MaxLength, IsOptional, IsEnum, IsBoolean,
    IsInt, IsIn, IsDate, Min, Max, ValidateIf,
    ValidateNested, IsObject, IsEmail,
} from 'class-validator';
import { BracketFormat, Game, PaymentMode } from '../../generated/prisma/enums.js';

/** Datos para la transferencia. Se guardan como texto JSON en tournament.bank_details. */
export class BankDetailsDto {
    @IsString() @IsNotEmpty() @MaxLength(60)
    bank!: string;

    @IsString() @IsNotEmpty() @MaxLength(40)
    accountType!: string;

    @IsString() @IsNotEmpty() @MaxLength(30)
    accountNumber!: string;

    @IsString() @IsNotEmpty() @MaxLength(100)
    holderName!: string;

    @IsString() @IsNotEmpty() @MaxLength(15)
    rut!: string;

    @IsEmail()
    email!: string;
}

/** Valida el campo si viene. @IsOptional también dejaría pasar null, y estas columnas no lo aceptan. */
const SiViene = () => ValidateIf((_, valor) => valor !== undefined);

export class CreateTournamentDto {
    @IsString() @IsNotEmpty() @MaxLength(80)
    name!: string;

    @IsOptional() @IsString() @MaxLength(1000)
    description?: string;

    @IsEnum(Game)
    game!: Game;

    @IsEnum(BracketFormat)
    format!: BracketFormat;

    @SiViene() @IsBoolean()
    grandFinalReset?: boolean;

    @IsIn([1, 5])
    teamSize!: number;

    // Una inscripción acepta 7 integrantes: 5 titulares y 2 suplentes.
    @SiViene() @IsInt() @Min(0) @Max(2)
    substitutes?: number;

    @IsInt() @Min(2) @Max(64)
    maxSlots!: number;

    @IsOptional() @Type(() => Date) @IsDate()
    startsAt?: Date;

    @IsEnum(PaymentMode)
    paymentMode!: PaymentMode;

    @ValidateIf((dto) => dto.paymentMode !== PaymentMode.FREE)
    @IsInt() @Min(1) @Max(1_000_000)
    entryFee?: number;

    @ValidateIf((dto) => dto.paymentMode !== PaymentMode.FREE)
    @IsObject() @ValidateNested() @Type(() => BankDetailsDto)
    bankDetails?: BankDetailsDto;

    @IsOptional() @IsString() @MaxLength(200)
    prize?: string;
}
