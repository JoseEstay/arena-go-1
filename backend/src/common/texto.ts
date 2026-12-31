import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

/**
 * Quita los caracteres invisibles y los espacios de más. Sin esto, "Kael#LAS" y "Kael #LAS"
 * pasan por jugadores distintos. También se cuelan al copiar un Riot ID desde el cliente del juego.
 */
export const limpiar = (texto: string) =>
  texto
    .normalize('NFC')
    .replace(/\uFEFF|(?!\s)[\p{C}\p{DI}]/gu, '')
    .replace(/[\s\u2800]+/g, ' ')
    .trim();

const siEsTexto = (cambio: (texto: string) => string) =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? cambio(value) : value));

/** Limpia el campo antes de validarlo. */
export const Limpio = () => siEsTexto(limpiar);

/** Riot ID con el formato Nombre#TAG, ya limpio. */
export const EsRiotId = () =>
  applyDecorators(
    siEsTexto((texto) => limpiar(texto).replace(/\s*#\s*/, '#')),
    Matches(/^[^#]{3,16}#[\p{L}\p{N}]{3,5}$/u, { message: 'riotId debe tener el formato Nombre#TAG' }),
  );
