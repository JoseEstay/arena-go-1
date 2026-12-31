import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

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

  findAll(ownerId: string) {
    return this.prisma.tournament.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string, ownerId: string) {
    const torneo = await this.prisma.tournament.findFirst({
      where: { id },
      include: { registrations: { include: { members: true } } },
    });

    if (!torneo) throw new NotFoundException('Torneo no encontrado');
    if (torneo.ownerId !== ownerId) throw new ForbiddenException('Este torneo no es tuyo');

    return torneo;
  }

  /** Ficha para el jugador: sin datos bancarios y sin torneos en borrador. */
  async findByCode(code: string) {
    const torneo = await this.prisma.tournament.findFirst({
      where: { joinCode: code.toUpperCase(), status: { not: 'BORRADOR' } },
      select: {
        id: true,
        name: true,
        description: true,
        game: true,
        format: true,
        grandFinalReset: true,
        teamSize: true,
        substitutes: true,
        maxSlots: true,
        startsAt: true,
        paymentMode: true,
        entryFee: true,
        prize: true,
        status: true,
      },
    });

    if (!torneo) throw new NotFoundException('Código inválido');

    return torneo;
  }

  async open(id: string, ownerId: string) {
    const torneo = await this.findOne(id, ownerId);

    if (torneo.status !== 'BORRADOR') {
      throw new ConflictException({
        code: 'INVALID_STATE',
        message: 'Solo se puede abrir un torneo en borrador',
      });
    }

    return this.prisma.tournament.update({
      where: { id },
      data: { status: 'ABIERTO', version: { increment: 1 } },
    });
  }

  async close(id: string, ownerId: string) {
    const torneo = await this.findOne(id, ownerId);

    if (torneo.status !== 'ABIERTO') {
      throw new ConflictException({
        code: 'INVALID_STATE',
        message: 'Solo se puede cerrar un torneo abierto',
      });
    }

    return this.prisma.tournament.update({
      where: { id },
      data: { status: 'CERRADO', version: { increment: 1 } },
    });
  }

  async update(id: string, ownerId: string, dto: UpdateTournamentDto) {
    const torneo = await this.findOne(id, ownerId);

    if (torneo.status !== 'BORRADOR' && torneo.status !== 'ABIERTO') {
      throw new ConflictException({
        code: 'INVALID_STATE',
        message: 'Este torneo ya no se puede editar',
      });
    }

    const { maxSlots, ...datos } = dto;

    if (maxSlots !== undefined) {
      // En una sola sentencia: no baja de los aprobados aunque justo entre otra inscripción.
      const cambios = await this.prisma.$executeRaw`
        UPDATE "tournament" SET "max_slots" = ${maxSlots}
        WHERE "id" = ${id}
          AND (SELECT COUNT(*) FROM "registration"
               WHERE "tournament_id" = ${id} AND "status" = 'APROBADO') <= ${maxSlots}`;
      if (cambios === 0) {
        throw new ConflictException({
          code: 'SLOTS_BELOW_APPROVED',
          message: 'Hay más inscripciones aprobadas que esos cupos',
        });
      }
    }

    return this.prisma.tournament.update({
      where: { id },
      data: { ...datos, version: { increment: 1 } },
    });
  }

  async cancel(id: string, ownerId: string) {
    const torneo = await this.findOne(id, ownerId);

    if (torneo.status === 'FINALIZADO' || torneo.status === 'CANCELADO') {
      throw new ConflictException({
        code: 'INVALID_STATE',
        message: 'Este torneo ya no se puede cancelar',
      });
    }

    return this.prisma.tournament.update({
      where: { id },
      data: { status: 'CANCELADO', version: { increment: 1 } },
    });
  }
}
