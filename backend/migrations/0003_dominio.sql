-- Generado con pnpm db:diff dominio
-- CreateTable
CREATE TABLE "tournament" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "owner_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "game" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "grand_final_reset" BOOLEAN NOT NULL DEFAULT false,
    "team_size" INTEGER NOT NULL,
    "substitutes" INTEGER NOT NULL DEFAULT 0,
    "max_slots" INTEGER NOT NULL,
    "starts_at" DATETIME,
    "payment_mode" TEXT NOT NULL DEFAULT 'FREE',
    "entry_fee" INTEGER NOT NULL DEFAULT 0,
    "bank_details" TEXT,
    "prize" TEXT,
    "join_code" TEXT,
    "status" TEXT NOT NULL DEFAULT 'BORRADOR',
    "final_bracket_image_key" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "tournament_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "user" ("id") ON DELETE RESTRICT,
    CHECK ("team_size" IN (1, 5)),
    CHECK ("max_slots" BETWEEN 2 AND 64),
    CHECK ("payment_mode" = 'FREE' OR ("entry_fee" > 0 AND "bank_details" IS NOT NULL)),
    CHECK ("format" = 'DOUBLE_ELIM' OR "grand_final_reset" = false)
);

-- CreateTable
CREATE TABLE "registration" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tournament_id" TEXT NOT NULL,
    "captain_id" TEXT NOT NULL,
    "team_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'EN_REVISION',
    "payment_proof_key" TEXT,
    "reject_reason" TEXT,
    "seed" INTEGER,
    "reviewed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "registration_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournament" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "registration_captain_id_fkey" FOREIGN KEY ("captain_id") REFERENCES "user" ("id") ON DELETE RESTRICT
);

-- CreateTable
CREATE TABLE "registration_member" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "registration_id" TEXT NOT NULL,
    "tournament_id" TEXT NOT NULL,
    "riot_id" TEXT NOT NULL,
    "is_substitute" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "registration_member_registration_id_fkey" FOREIGN KEY ("registration_id") REFERENCES "registration" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "registration_member_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournament" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "match" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tournament_id" TEXT NOT NULL,
    "bracket" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "best_of" INTEGER NOT NULL DEFAULT 1,
    "slot_a_id" TEXT,
    "slot_b_id" TEXT,
    "score_a" INTEGER,
    "score_b" INTEGER,
    "winner_id" TEXT,
    "is_bye" BOOLEAN NOT NULL DEFAULT false,
    "is_walkover" BOOLEAN NOT NULL DEFAULT false,
    "next_match_id" TEXT,
    "next_slot" TEXT,
    "loser_next_match_id" TEXT,
    "loser_next_slot" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "decided_at" DATETIME,
    CONSTRAINT "match_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "tournament" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "match_slot_a_id_fkey" FOREIGN KEY ("slot_a_id") REFERENCES "registration" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "match_slot_b_id_fkey" FOREIGN KEY ("slot_b_id") REFERENCES "registration" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "match_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "registration" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "match_next_match_id_fkey" FOREIGN KEY ("next_match_id") REFERENCES "match" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "match_loser_next_match_id_fkey" FOREIGN KEY ("loser_next_match_id") REFERENCES "match" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CHECK ("best_of" IN (1, 3, 5)),
    CHECK ("winner_id" IS NULL OR "winner_id" IS "slot_a_id" OR "winner_id" IS "slot_b_id"),
    CHECK ("score_a" <= "best_of" / 2 + 1 AND "score_b" <= "best_of" / 2 + 1)
);

-- CreateTable
CREATE TABLE "match_game" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "match_id" TEXT NOT NULL,
    "game_number" INTEGER NOT NULL,
    "winner_id" TEXT,
    "map_name" TEXT,
    "rounds_a" INTEGER,
    "rounds_b" INTEGER,
    "duration_min" INTEGER,
    CONSTRAINT "match_game_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "match" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "match_game_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "registration" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CHECK ("game_number" BETWEEN 1 AND 5)
);

-- CreateIndex
CREATE INDEX "tournament_owner_id_status_idx" ON "tournament"("owner_id", "status");

-- CreateIndex
CREATE INDEX "registration_tournament_id_status_created_at_idx" ON "registration"("tournament_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "match_tournament_id_status_idx" ON "match"("tournament_id", "status");

-- CreateIndex
CREATE INDEX "match_tournament_id_decided_at_idx" ON "match"("tournament_id", "decided_at");

-- CreateIndex
CREATE UNIQUE INDEX "match_tournament_id_bracket_round_position_key" ON "match"("tournament_id", "bracket", "round", "position");

-- CreateIndex
CREATE UNIQUE INDEX "match_game_match_id_game_number_key" ON "match_game"("match_id", "game_number");

-- Índices únicos parciales (escritos a mano)
CREATE UNIQUE INDEX "tournament_join_code_key" ON "tournament"("join_code") WHERE "join_code" IS NOT NULL;
CREATE UNIQUE INDEX "registration_captain_key" ON "registration"("tournament_id", "captain_id") WHERE "status" <> 'CANCELADO';
CREATE UNIQUE INDEX "registration_team_name_key" ON "registration"("tournament_id", lower("team_name")) WHERE "status" <> 'CANCELADO';
CREATE UNIQUE INDEX "registration_seed_key" ON "registration"("tournament_id", "seed") WHERE "seed" IS NOT NULL;
CREATE UNIQUE INDEX "registration_member_riot_id_key" ON "registration_member"("tournament_id", lower("riot_id"));
