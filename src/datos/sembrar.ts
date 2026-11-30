import { NestFactory } from '@nestjs/core';
import { AppModulo } from '../app.modulo';
import { SemillaServicio } from './semilla.servicio';

async function bootstrap() {
  if (!process.env.OMITIR_SEMILLA_INICIO) {
    process.env.OMITIR_SEMILLA_INICIO = 'true';
  }
  const args = process.argv.slice(2);
  const app = await NestFactory.createApplicationContext(AppModulo, {
    logger: ['log', 'warn', 'error'],
  });
  const semilla = app.get(SemillaServicio);

  if (args.includes('--limpiar-todo')) {
    console.log('>>> Ejecutando Limpieza Total (Enfoque B: hoja en blanco)...');
    await semilla.limpiarTodo();
    console.log('>>> Limpieza total y creación de Administrador Primario (.env) completada.');
  } else if (args.includes('--limpiar-datos')) {
    console.log('>>> Ejecutando Limpieza de Datos Operativos (Tipo 1: preserva usuarios y catálogos)...');
    await semilla.limpiarDatosOperativos();
    console.log('>>> Limpieza de declaraciones y datos operativos completada con éxito.');
  } else if (args.includes('--limpiar-becarios')) {
    console.log('>>> Ejecutando Limpieza de Usuarios Tipo Becario (Enfoque A)...');
    await semilla.limpiarBecarios();
    console.log('>>> Limpieza de usuarios tipo becario completada con éxito.');
  } else if (args.includes('--usuarios')) {
    console.log('>>> Sembrando únicamente usuarios institucionales (admins y supervisores)...');
    await semilla.sembrarUsuarios();
    console.log('>>> Usuarios sembrados con éxito.');
  } else if (args.includes('--becarios')) {
    console.log('>>> Sembrando nómina oficial de 23 becarios (usuario_id = null)...');
    await semilla.sembrarBecarios();
    console.log('>>> Nómina de becarios sembrada con éxito.');
  } else if (args.includes('--catalogos')) {
    console.log('>>> Sembrando únicamente catálogos institucionales base...');
    await semilla.sembrarCatalogos();
    console.log('>>> Catálogos base sembrados con éxito.');
  } else if (args.includes('--cuestionarios')) {
    console.log('>>> Sembrando únicamente cuestionarios y preguntas dinámicas...');
    await semilla.sembrarCuestionarios();
    console.log('>>> Cuestionarios sembrados con éxito.');
  } else if (args.includes('--solo-usuarios-becarios')) {
    console.log('>>> Sembrando exclusivamente administradores, mentores/supervisores, catálogos base y nómina de becarios...');
    await semilla.asegurarEsquemaBase();
    await semilla.sembrarUsuarios();
    await semilla.sembrarCatalogos();
    await semilla.sembrarBecarios();
    console.log('>>> Usuarios (admins y mentores) y nómina de becarios (sin usuarios becarios ni datos operativos) sembrados con éxito.');
  } else if (args.includes('--horarios')) {
    console.log('>>> Sincronizando horarios oficiales, régimen y materias del 2do Semestre 2026...');
    await semilla.asegurarEsquemaBase();
    await semilla.sincronizarHorariosOficiales2doSemestre();
    console.log('>>> Sincronización de horarios oficiales completada con éxito.');
  } else {
    console.log('>>> Ejecutando siembra completa institucional de BUMAND...');
    await semilla.ejecutarSemilla();
    console.log('>>> Siembra institucional completada con éxito.');
  }

  await app.close();
}

bootstrap().catch((err) => {
  console.error('Error durante la ejecución del sembrador institucional:', err);
  process.exit(1);
});
