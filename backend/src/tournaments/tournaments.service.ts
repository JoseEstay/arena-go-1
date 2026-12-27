import { BadRequestException, Injectable } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import { BracketFormat, PaymentMode } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateTournamentDto } from './dto/create-tournament.dto.js';
import { UpdateTournamentDto } from './dto/update-tournament.dto.js';
import { generarCodigo } from './join-code.js';

const MAX_INTENTOS = 5;

@Injectable()
export class TournamentsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Crea el torneo en BORRADOR, con su código de invitación. */
  async create(ownerId: string, dto: CreateTournamentDto) {
    // La tabla tiene un CHECK con esta regla: sin esta revisión respondería 500 en vez de 400.
    if (dto.grandFinalReset && dto.format !== BracketFormat.DOUBLE_ELIM) {
      throw new BadRequestException('grandFinalReset solo aplica a DOUBLE_ELIM');
    }

    const pagado = dto.paymentMode !== PaymentMode.FREE;

    for (let intento = 1; ; intento++) {
      try {
        return await this.prisma.tournament.create({
          data: {
            ...dto,
            ownerId,
            joinCode: generarCodigo(),
            entryFee: pagado ? dto.entryFee : 0,
            // La columna bank_details es texto: el objeto se guarda como JSON.
            bankDetails: pagado ? JSON.stringify(dto.bankDetails) : null,
          },
        });
      } catch (error) {
        // P2002 = valor repetido en un índice único: el código ya existe, se prueba con otro.
        const codigoRepetido =
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
        if (!codigoRepetido || intento === MAX_INTENTOS) throw error;
      }
    }
  }

  findAll() {
    return `This action returns all tournaments`;
  }

  findOne(id: number) {
    return `This action returns a #${id} tournament`;
  }

  update(id: number, updateTournamentDto: UpdateTournamentDto) {
    return `This action updates a #${id} tournament`;
  }

  remove(id: number) {
    return `This action removes a #${id} tournament`;
  }
}
