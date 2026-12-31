import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';

type Respuesta = { status(codigo: number): { json(cuerpo: unknown): void } };

/** Código por defecto cuando el error no trae uno propio. */
const CODIGOS: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
};

/** Da el mismo formato a todos los errores: { statusCode, code, message, details? } */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Respuesta>();

    // Falla que nadie esperaba: se registra completa, pero al usuario no se le muestra el detalle.
    if (!(error instanceof HttpException)) {
      this.logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
      res.status(500).json({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Error interno' });
      return;
    }

    const statusCode = error.getStatus();
    const cuerpo = error.getResponse() as { code?: string; message?: string | string[]; details?: unknown };
    const lista = Array.isArray(cuerpo.message) ? cuerpo.message : undefined;

    res.status(statusCode).json({
      statusCode,
      code: cuerpo.code ?? CODIGOS[statusCode] ?? 'ERROR',
      message: lista ? 'Datos inválidos' : (cuerpo.message ?? error.message),
      details: lista ?? cuerpo.details,
    });
  }
}
