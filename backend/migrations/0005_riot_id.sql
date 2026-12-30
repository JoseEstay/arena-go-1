-- Riot ID del jugador. Se llena en el perfil, por eso puede estar vacío.
-- El CHECK exige el formato Nombre#TAG.
ALTER TABLE "user" ADD COLUMN "riotId" TEXT CHECK ("riotId" LIKE '%_#_%');

-- Identificador interno de Riot. Queda vacío hasta el issue #24.
ALTER TABLE "user" ADD COLUMN "riotPuuid" TEXT;

-- Dos cuentas no pueden usar el mismo Riot ID, aunque cambien las mayúsculas.
CREATE UNIQUE INDEX "user_riotId_key" ON "user" (lower("riotId")) WHERE "riotId" IS NOT NULL;