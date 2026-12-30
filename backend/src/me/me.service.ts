import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateMeDto } from './dto/update-me.dto.js';

@Injectable()
export class MeService {
  constructor(private readonly prisma: PrismaService) {}

  async update(userId: string, dto: UpdateMeDto) {
    try {
      // COALESCE: usa el valor nuevo y, si no viene, deja el que estaba.
      await this.prisma.$executeRaw`
        UPDATE "user"
        SET "name" = COALESCE(${dto.name ?? null}, "name"),
            "riotId" = COALESCE(${dto.riotId ?? null}, "riotId"),
            "updatedAt" = ${new Date().toISOString()}
        WHERE "id" = ${userId}`;
    } catch (error) {
      const repetido =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.message.includes('UNIQUE constraint failed');

      if (repetido) {
        throw new ConflictException({
          code: 'RIOT_ID_IN_USE',
          message: 'Ese Riot ID ya está en uso',
        });
      }
      throw error;
    }

    const [perfil] = await this.prisma.$queryRaw<unknown[]>`
      SELECT "id", "name", "email", "role", "riotId"
      FROM "user"
      WHERE "id" = ${userId}`;
    return perfil;
  }
}