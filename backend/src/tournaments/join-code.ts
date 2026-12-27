// Sin I, O, 0 ni 1: se confunden al leer o dictar el código.
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Código de invitación de 6 caracteres al azar, por ejemplo "K7MPQ2". */
export function generarCodigo(): string {
  const azar = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(azar, (n) => LETRAS[n % LETRAS.length]).join('');
}
