import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { Client } from 'minio';

const ejecutar = process.argv.includes('--ejecutar');
const prisma = new PrismaClient();
const e = process.env;

const faltan = ['S3_HOST', 'S3_PORT', 'S3_ACCESS_KEY', 'S3_SECRET_KEY', 'S3_BUCKET'].filter((k) => !e[k]);
if (faltan.length) {
  console.error('Faltan variables en .env:', faltan.join(', '));
  process.exit(1);
}

const s3 = new Client({
  endPoint: e.S3_HOST!,
  port: Number(e.S3_PORT),
  useSSL: e.S3_USE_SSL === 'true',
  accessKey: e.S3_ACCESS_KEY!,
  secretKey: e.S3_SECRET_KEY!,
});

async function main() {
  const bucket = e.S3_BUCKET!;
  const objetos: string[] = [];
  await new Promise<void>((ok, fail) => {
    const st = s3.listObjectsV2(bucket, '', true);
    st.on('data', (o: any) => o.name && objetos.push(o.name));
    st.on('end', () => ok());
    st.on('error', fail);
  });

  const sesiones = await prisma.sesion_Examen.count();
  const incidentes = await prisma.incidente.count();
  const grabaciones = await prisma.grabacion.count();
  console.log(`Objetos en ${bucket}: ${objetos.length}`);
  console.log(`Sesiones: ${sesiones} | Incidentes: ${incidentes} | Grabaciones: ${grabaciones}`);

  if (!ejecutar) {
    console.log('SIMULACION: no se borró nada. Usa --ejecutar para aplicar.');
    return;
  }
  if (objetos.length) await s3.removeObjects(bucket, objetos);
  await prisma.auditoriaAcceso.deleteMany();
  await prisma.sesion_Examen.deleteMany();
  console.log('Reinicio completo.');
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());