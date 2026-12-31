import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CLOUDFLARE_ENV } from 'nestjs-cloudflare';

import { mustVerifyEmail, type SessionUser } from '../auth/auth.js';
import type { Env } from '../env.js';
import type { Tournament } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateRegistrationDto } from './dto/create-registration.dto.js';

type Equipo = { teamName: string | null; members: { riotId: string; isSubstitute: boolean }[] };

@Injectable()
export class RegistrationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOUDFLARE_ENV) private readonly env: Env,
  ) {}

  async create(tournamentId: string, user: SessionUser, dto: CreateRegistrationDto) {
    // 1. El torneo existe y está abierto
    const torneo = await this.prisma.tournament.findFirst({ where: { id: tournamentId } });

    if (!torneo || torneo.status === 'BORRADOR') {
      throw new NotFoundException('Torneo no encontrado');
    }
    if (torneo.status !== 'ABIERTO') {
      throw new ConflictException({
        code: 'TOURNAMENT_NOT_OPEN',
        message: 'Las inscripciones están cerradas',
      });
    }

    // 2. El jugador confirmó su correo y tiene Riot ID
    if (mustVerifyEmail(this.env, user)) {
      throw new UnprocessableEntityException({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Confirma tu correo antes de inscribirte',
      });
    }
    if (!user.riotId) {
      throw new UnprocessableEntityException({
        code: 'RIOT_ID_REQUIRED',
        message: 'Completa tu Riot ID en tu perfil',
      });
    }

    // 3. El HOST no lo sacó antes de este torneo
    const expulsado = await this.prisma.registration.findFirst({
      where: { tournamentId, captainId: user.id, status: 'CANCELADO', rejectReason: { not: null } },
    });
    if (expulsado) {
      throw new ForbiddenException({
        code: 'REMOVED_BY_HOST',
        message: 'El organizador anuló tu inscripción en este torneo',
      });
    }

    // 4. El equipo está completo
    const equipo = this.armarEquipo(torneo, user.riotId, dto);

    // 5. Se guarda todo junto
    const id = crypto.randomUUID();
    await this.guardar(id, torneo, user.id, equipo);

    return this.prisma.registration.findFirst({ where: { id }, include: { members: true } });
  }

  /** Devuelve el nombre y los integrantes, o lanza un error si algo no cuadra. */
  private armarEquipo(torneo: Tournament, riotId: string, dto: CreateRegistrationDto) {
    // Individual: el equipo es solo él, con el Riot ID de su perfil.
    if (torneo.teamSize === 1) {
      return { teamName: null, members: [{ riotId, isSubstitute: false }] };
    }

    if (!dto.teamName) throw new BadRequestException('Falta el nombre del equipo');

    const members = (dto.members ?? []).map((m) => ({
      riotId: m.riotId,
      isSubstitute: m.isSubstitute ?? false,
    }));
    const suplentes = members.filter((m) => m.isSubstitute).length;
    const titulares = members.length - suplentes;

    if (titulares !== torneo.teamSize || suplentes > torneo.substitutes) {
      throw new UnprocessableEntityException({
        code: 'WRONG_TEAM_SIZE',
        message: `Deben ser ${torneo.teamSize} titulares y máximo ${torneo.substitutes} suplentes`,
      });
    }

    const distintos = new Set(members.map((m) => m.riotId.toLowerCase()));
    if (distintos.size !== members.length) {
      throw new UnprocessableEntityException({
        code: 'DUPLICATED_RIOT_ID',
        message: 'Hay un Riot ID repetido en tu equipo',
      });
    }

    // Nadie inscribe a un equipo ajeno: ocuparía los Riot ID de otros jugadores.
    if (!distintos.has(riotId.toLowerCase())) {
      throw new UnprocessableEntityException({
        code: 'CAPTAIN_NOT_IN_TEAM',
        message: 'Tu Riot ID tiene que estar en el equipo',
      });
    }

    return { teamName: dto.teamName, members };
  }

  /**
   * El HOST saca una inscripción: libera su cupo y los Riot ID de sus integrantes.
   * En un torneo gratis, ese cupo pasa al primero de la lista de espera.
   */
  async cancel(id: string, ownerId: string, reason: string) {
    const inscripcion = await this.prisma.registration.findFirst({
      where: { id },
      include: { tournament: true },
    });

    if (!inscripcion) throw new NotFoundException('Inscripción no encontrada');
    const torneo = inscripcion.tournament;
    if (torneo.ownerId !== ownerId) throw new ForbiddenException('Este torneo no es tuyo');

    const ahora = new Date().toISOString();
    const [anulada] = await this.env.DB.batch([
      this.env.DB.prepare(
        `UPDATE "registration"
         SET "status" = 'CANCELADO', "reject_reason" = ?1, "reviewed_at" = ?2, "updated_at" = ?2
         WHERE "id" = ?3 AND "status" <> 'CANCELADO'
           AND (SELECT "status" FROM "tournament" WHERE "id" = ?4) = 'ABIERTO'`,
      ).bind(reason, ahora, id, torneo.id),
      // Si la anterior no cambió nada, esta tampoco: la inscripción sigue sin estar CANCELADO.
      this.env.DB.prepare(
        `DELETE FROM "registration_member"
         WHERE "registration_id" = ?1
           AND (SELECT "status" FROM "registration" WHERE "id" = ?1) = 'CANCELADO'`,
      ).bind(id),
      this.env.DB.prepare(
        `UPDATE "registration"
         SET "status" = 'APROBADO', "reviewed_at" = ?1, "updated_at" = ?1
         WHERE "id" = (SELECT "id" FROM "registration"
                       WHERE "tournament_id" = ?2 AND "status" = 'EN_REVISION'
                       ORDER BY "created_at", "id" LIMIT 1)
           AND (SELECT "status" FROM "tournament" WHERE "id" = ?2) = 'ABIERTO'
           AND (SELECT "payment_mode" FROM "tournament" WHERE "id" = ?2) = 'FREE'
           AND (SELECT COUNT(*) FROM "registration"
                WHERE "tournament_id" = ?2 AND "status" = 'APROBADO')
             < (SELECT "max_slots" FROM "tournament" WHERE "id" = ?2)`,
      ).bind(ahora, torneo.id),
    ]);

    if (anulada.meta.changes === 0) {
      throw new ConflictException({
        code: 'INVALID_STATE',
        message: 'Solo se puede anular una inscripción activa mientras el torneo está abierto',
      });
    }

    return this.prisma.registration.findFirst({ where: { id }, include: { members: true } });
  }

  /** Guarda la inscripción, sus integrantes y el cupo en un solo lote: todo o nada. */
  private async guardar(id: string, torneo: Tournament, captainId: string, equipo: Equipo) {
    const db = this.env.DB;
    const ahora = new Date().toISOString();

    // La inscripción
    const lote = [
      db
        .prepare(
          `INSERT INTO "registration"
             ("id", "tournament_id", "captain_id", "team_name", "created_at", "updated_at")
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, torneo.id, captainId, equipo.teamName, ahora, ahora),
    ];

    // Cada integrante
    for (const m of equipo.members) {
      lote.push(
        db
          .prepare(
            `INSERT INTO "registration_member"
               ("id", "registration_id", "tournament_id", "riot_id", "is_substitute")
             VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(crypto.randomUUID(), id, torneo.id, m.riotId, m.isSubstitute ? 1 : 0),
      );
    }

    // Gratis: se aprueba solo si queda cupo. Si no, sigue EN_REVISION (lista de espera).
    if (torneo.paymentMode === 'FREE') {
      lote.push(
        db
          .prepare(
            `UPDATE "registration"
             SET "status" = 'APROBADO', "reviewed_at" = ?1
             WHERE "id" = ?2
               AND (SELECT COUNT(*) FROM "registration"
                    WHERE "tournament_id" = ?3 AND "status" = 'APROBADO')
                 < (SELECT "max_slots" FROM "tournament" WHERE "id" = ?3)`,
          )
          .bind(ahora, id, torneo.id),
      );
    }

    try {
      await db.batch(lote);
    } catch (error) {
      const mensaje = String(error);

      if (mensaje.includes('registration.captain_id')) {
        throw new ConflictException({ code: 'ALREADY_REGISTERED', message: 'Ya estás inscrito' });
      }
      if (mensaje.includes('registration_team_name_key')) {
        throw new ConflictException({ code: 'TEAM_NAME_TAKEN', message: 'Ese nombre ya está en uso' });
      }
      if (mensaje.includes('registration_member_riot_id_key')) {
        throw new ConflictException({
          code: 'RIOT_ID_IN_USE',
          message: 'Un Riot ID ya está en otro equipo',
        });
      }
      throw error;
    }
  }
}