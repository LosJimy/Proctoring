/*
  Warnings:

  - A unique constraint covering the columns `[Moodle_User_Id]` on the table `Estudiante` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[ID_Sesion,Clave_Cliente]` on the table `Incidente` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[ID_Prueba,Moodle_Attempt_Id]` on the table `Sesion_Examen` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "Incidente_Clave_Cliente_key";

-- AlterTable
ALTER TABLE "AuditoriaAcceso" ADD COLUMN     "Moodle_User_Id" INTEGER,
ALTER COLUMN "ID_Usuario" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Estudiante" ADD COLUMN     "Moodle_User_Id" INTEGER;

-- AlterTable
ALTER TABLE "Sesion_Examen" ADD COLUMN     "Consentimiento_Fecha" TIMESTAMP(3),
ADD COLUMN     "Consentimiento_Texto_Hash" TEXT,
ADD COLUMN     "Dispositivos" TEXT,
ADD COLUMN     "Hora_Limite" TIMESTAMP(3),
ADD COLUMN     "Hora_Limite_Origen" TEXT,
ADD COLUMN     "Moodle_Attempt_Id" INTEGER,
ADD COLUMN     "Moodle_Cmid" INTEGER,
ADD COLUMN     "Moodle_User_Id" INTEGER,
ADD COLUMN     "Preflight_OK_En" TIMESTAMP(3),
ADD COLUMN     "Ultimo_Heartbeat" TIMESTAMP(3),
ALTER COLUMN "Puntaje_Total" SET DEFAULT 0,
ALTER COLUMN "Puntaje_Total" SET DATA TYPE DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "Prueba_Cuestionario" (
    "ID_Prueba_Cuestionario" SERIAL NOT NULL,
    "Moodle_Cmid" INTEGER NOT NULL,
    "ID_Prueba" INTEGER NOT NULL,
    "Activo" BOOLEAN NOT NULL DEFAULT true,
    "Creado_En" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Prueba_Cuestionario_pkey" PRIMARY KEY ("ID_Prueba_Cuestionario")
);

-- CreateIndex
CREATE UNIQUE INDEX "Prueba_Cuestionario_Moodle_Cmid_key" ON "Prueba_Cuestionario"("Moodle_Cmid");

-- CreateIndex
CREATE INDEX "Prueba_Cuestionario_ID_Prueba_idx" ON "Prueba_Cuestionario"("ID_Prueba");

-- CreateIndex
CREATE UNIQUE INDEX "Estudiante_Moodle_User_Id_key" ON "Estudiante"("Moodle_User_Id");

-- CreateIndex
CREATE UNIQUE INDEX "Incidente_ID_Sesion_Clave_Cliente_key" ON "Incidente"("ID_Sesion", "Clave_Cliente");

-- CreateIndex
CREATE INDEX "Sesion_Examen_Estado_Token_Expira_idx" ON "Sesion_Examen"("Estado", "Token_Expira");

-- CreateIndex
CREATE INDEX "Sesion_Examen_Moodle_Cmid_Moodle_User_Id_idx" ON "Sesion_Examen"("Moodle_Cmid", "Moodle_User_Id");

-- CreateIndex
CREATE UNIQUE INDEX "Sesion_Examen_ID_Prueba_Moodle_Attempt_Id_key" ON "Sesion_Examen"("ID_Prueba", "Moodle_Attempt_Id");

-- AddForeignKey
ALTER TABLE "Prueba_Cuestionario" ADD CONSTRAINT "Prueba_Cuestionario_ID_Prueba_fkey" FOREIGN KEY ("ID_Prueba") REFERENCES "Prueba"("ID_Prueba") ON DELETE CASCADE ON UPDATE CASCADE;
