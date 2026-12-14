-- ============================================================================
-- PROYECTO BUMAND — ESQUEMA MAESTRO CORREGIDO DE BASE DE DATOS POSTGRESQL (34 TABLAS)
-- ============================================================================
-- Archivo: 002_esquema_completo_34_tablas.sql
-- Ubicación: bumand-backend/src/datos/
-- Repositorios GitHub:
--   - ddavalos12/bummand-backend :: src/datos/002_esquema_completo_34_tablas.sql
--   - ddavalos12/bumand-n        :: bumand-backend/src/datos/002_esquema_completo_34_tablas.sql
--
-- Propósito y Corrección Histórica:
--   Reemplaza y corrige el alcance del archivo histórico 001_esquema_completo_15_tablas.sql
--   (el cual declaraba 15 tablas canónicas y contenía 20 sentencias CREATE TABLE).
--   Este script 002 materializa de forma idempotente el 100% de las 34 entidades reales
--   registradas en ENTIDADES_BUMAND (bumand-backend/src/app.modulo.ts), alineando:
--     1. Los 11 tipos ENUM de PostgreSQL utilizados por TypeORM.
--     2. Todas las columnas evolutivas añadidas a tablas base (usuarios, lugares_practica,
--        becarios, registros_asistencia, solicitudes_pasajes, recorridos, periodos_evaluacion,
--        evaluaciones, aprobaciones_practicas y refrigerios).
--     3. Las 14 tablas completamente ausentes en 001 (documentos_semestrales_becarios,
--        configuraciones_institucionales, cuestionarios, preguntas_cuestionario,
--        entregas_tareas_lideres, casos_seguimiento_pastoral, tarifas_transporte,
--        paradas_transporte, devocionales, citas_seguimiento, eventos,
--        asistencias_eventos, justificaciones y multas).
--     4. Llaves primarias (PK), llaves foráneas (FK con REFERENCES), restricciones UNIQUE,
--        restricciones CHECK, índices compuestos/de búsqueda y datos semilla base.
--
-- Nota de compatibilidad:
--   Se conserva 001_esquema_completo_15_tablas.sql como registro histórico inicial.
--   En este script, las columnas marcadas como "Referencia lógica" mantienen tipo INTEGER
--   sin restricción REFERENCES física en BD cuando en la entidad TypeORM no existe
--   decorador @ManyToOne, preservando idéntica semántica que synchronize de TypeORM.
--
-- Inventario Completo de las 34 Tablas por Dominio:
--   [A] Núcleo Institucional, Usuarios y Becarios (9 tablas):
--       01. usuarios                        02. correos_usuarios
--       03. iglesias                        04. lugares_practica
--       05. becarios                        06. horarios_apoyo
--       07. asignaciones_practica           08. documentos_semestrales_becarios
--       09. configuraciones_institucionales
--   [B] Asistencia, Eventos, Contingencias y Justificaciones (5 tablas):
--       10. eventos                         11. asistencias_eventos
--       12. registros_asistencia            13. multas
--       14. justificaciones
--   [C] Pasajes, Tarifario y Refrigerios (5 tablas):
--       15. tarifas_transporte              16. paradas_transporte
--       17. solicitudes_pasajes             18. recorridos
--       19. refrigerios
--   [D] Evaluaciones 360°, Cuestionarios, Prácticas y Pastoral (13 tablas):
--       20. modulos_evaluacion              21. periodos_evaluacion
--       22. evaluadores                     23. evaluaciones
--       24. evaluaciones_pastor             25. preguntas_bienestar
--       26. cuestionarios                   27. preguntas_cuestionario
--       28. entregas_tareas_lideres         29. casos_seguimiento_pastoral
--       30. aprobaciones_practicas          31. devocionales
--       32. citas_seguimiento
--   [E] Notificaciones y Reportes Documentales (2 tablas):
--       33. notificaciones                  34. reportes_generados
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. TIPOS ENUMERADOS DE POSTGRESQL (11 ENUMS REALES EN TYPEORM)
-- ---------------------------------------------------------------------------

DO $$ BEGIN
    -- Dominio Usuarios y Roles
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'rol_usuario') THEN
        CREATE TYPE rol_usuario AS ENUM ('becario', 'supervisor', 'administrador');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'estado_usuario') THEN
        CREATE TYPE estado_usuario AS ENUM ('activo', 'inactivo');
    END IF;

    -- Dominio Documentos Semestrales del Becario
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tipo_documento_semestral') THEN
        CREATE TYPE tipo_documento_semestral AS ENUM ('kardex', 'programacion_nueva', 'carnet_identidad', 'otro');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'estado_documento_semestral') THEN
        CREATE TYPE estado_documento_semestral AS ENUM ('en_revision', 'convalidado', 'observado');
    END IF;

    -- Dominio Asistencia
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tipo_asistencia') THEN
        CREATE TYPE tipo_asistencia AS ENUM ('practicas', 'escuela_lideres', 'acciones_servicio');
    END IF;

    -- Dominio Pasajes y Recorridos (7 estados reales en EstadoSolicitud)
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'estado_solicitud') THEN
        CREATE TYPE estado_solicitud AS ENUM (
            'borrador',
            'pendiente',
            'revisado_supervisor',
            'aprobado_administracion',
            'aprobado',
            'rechazado',
            'observado'
        );
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tramo_recorrido') THEN
        CREATE TYPE tramo_recorrido AS ENUM ('ida', 'vuelta');
    END IF;

    -- Dominio Evaluaciones 360° (7 estados reales en EstadoEvaluacion)
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'tipo_evaluador') THEN
        CREATE TYPE tipo_evaluador AS ENUM ('pastor', 'becario', 'supervisor', 'facilitador', 'trabajador_social');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'estado_periodo') THEN
        CREATE TYPE estado_periodo AS ENUM ('abierto', 'cerrado');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'estado_evaluacion') THEN
        CREATE TYPE estado_evaluacion AS ENUM (
            'pendiente',
            'borrador',
            'en_revision_supervisor',
            'en_revision_administracion',
            'pre_evaluado',
            'completado',
            'observado'
        );
    END IF;

    -- Dominio Entregas de Tareas Escuela de Líderes
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'estado_entrega_tarea') THEN
        CREATE TYPE estado_entrega_tarea AS ENUM ('pendiente', 'entregado', 'revisado', 'observado');
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. DOMINIO [A]: NÚCLEO INSTITUCIONAL, USUARIOS Y BECARIOS (Tablas 01 - 09)
-- ---------------------------------------------------------------------------

-- Tabla 01: usuarios (Entidad: Usuario)
CREATE TABLE IF NOT EXISTS usuarios (
    id                  SERIAL PRIMARY KEY,
    nombre              VARCHAR(150)        NOT NULL,
    correo              VARCHAR(150)        NOT NULL UNIQUE,
    correo_alternativo  VARCHAR(150)        UNIQUE,
    contrasena_hash     VARCHAR(255)        NOT NULL,
    rol                 rol_usuario         NOT NULL,
    estado              estado_usuario      NOT NULL DEFAULT 'activo',
    fcm_token           VARCHAR(255),
    reset_codigo        VARCHAR(10),
    reset_expira        TIMESTAMP,
    correo_confirmado   BOOLEAN             NOT NULL DEFAULT false,
    token_confirmacion  VARCHAR(255),
    created_at          TIMESTAMP           NOT NULL DEFAULT now()
);
COMMENT ON TABLE usuarios IS 'Cuentas de acceso del ecosistema BUMAND (becarios, supervisores/mentores y administradores).';

-- Tabla 02: correos_usuarios (Entidad: CorreoUsuario)
CREATE TABLE IF NOT EXISTS correos_usuarios (
    id                  SERIAL PRIMARY KEY,
    usuario_id          INTEGER             NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    correo              VARCHAR(150)        NOT NULL UNIQUE,
    etiqueta            VARCHAR(60),
    created_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_correos_usuarios_correo_unico
    ON correos_usuarios (correo);
CREATE INDEX IF NOT EXISTS idx_correos_usuarios_usuario_id
    ON correos_usuarios (usuario_id);
COMMENT ON TABLE correos_usuarios IS 'Correos adicionales vinculados a un usuario para inicio de sesión multi-correo (N:1 con usuarios).';

-- Tabla 03: iglesias (Entidad: Iglesia)
CREATE TABLE IF NOT EXISTS iglesias (
    id                  SERIAL PRIMARY KEY,
    nombre              VARCHAR(150)        NOT NULL,
    direccion           VARCHAR(255),
    latitud             DECIMAL(9,6),
    longitud            DECIMAL(9,6),
    radio_tolerancia_m  INTEGER             NOT NULL DEFAULT 60,
    pastor_nombre       VARCHAR(150),
    pastor_telefono     VARCHAR(30),
    pastor_correo       VARCHAR(150)
);
COMMENT ON TABLE iglesias IS 'Catálogo oficial de iglesias afiliadas y datos de contacto de sus pastores evaluadores.';

-- Tabla 04: lugares_practica (Entidad: LugarPractica)
CREATE TABLE IF NOT EXISTS lugares_practica (
    id                  SERIAL PRIMARY KEY,
    nombre              VARCHAR(150)        NOT NULL,
    direccion           VARCHAR(255),
    latitud             DECIMAL(9,6)        NOT NULL,
    longitud            DECIMAL(9,6)        NOT NULL,
    radio_tolerancia_m  INTEGER             NOT NULL,
    bloques             TEXT                -- simple-array de TypeORM (bloques separados por coma)
);
COMMENT ON TABLE lugares_practica IS 'Sedes y agencias de Diaconía FRIF-IFD con geocerca (latitud, longitud, radio) y bloques habilitados.';

-- Tabla 05: becarios (Entidad: Becario)
CREATE TABLE IF NOT EXISTS becarios (
    id                                  SERIAL PRIMARY KEY,
    usuario_id                          INTEGER         UNIQUE REFERENCES usuarios(id) ON DELETE SET NULL,
    nombre                              VARCHAR(150),
    ci                                  VARCHAR(20)     UNIQUE,
    carrera                             VARCHAR(100)    NOT NULL,
    universidad                         VARCHAR(150)    NOT NULL,
    institucion                         VARCHAR(150),
    iglesia_id                          INTEGER         REFERENCES iglesias(id) ON DELETE SET NULL,
    lugar_practica_id                   INTEGER         REFERENCES lugares_practica(id) ON DELETE SET NULL,
    fecha_ingreso                       DATE            NOT NULL,
    supervisor_id                       INTEGER         REFERENCES usuarios(id) ON DELETE SET NULL,
    unidad                              VARCHAR(100),
    ubicacion                           VARCHAR(100),
    lugar_expedicion                    VARCHAR(30),
    estado_civil                        VARCHAR(30),
    sexo                                VARCHAR(10),
    ceti                                INTEGER,
    celular                             VARCHAR(30),
    fecha_nacimiento                    VARCHAR(30),
    edad                                INTEGER,
    direccion                           VARCHAR(255),
    ciudad                              VARCHAR(80),
    horario_semanal                     JSONB,
    datos_confirmados                   BOOLEAN         NOT NULL DEFAULT false,
    datos_validados                     BOOLEAN         NOT NULL DEFAULT false,
    fecha_ultima_confirmacion           TIMESTAMP,
    ultimo_mes_datos_confirmados        VARCHAR(7),
    modalidad_pasajes                   VARCHAR(20)     NOT NULL DEFAULT 'ida_y_vuelta',
    configuracion_pasajes_actividades   JSONB,
    modalidad_carrera                   VARCHAR(50),
    cantidad_materias                   VARCHAR(80),
    tipo_beca                           VARCHAR(50),
    comentario_academico                TEXT,
    comentario_iglesia                  TEXT,
    url_carnet                          TEXT,
    url_kardex                          TEXT
);
CREATE INDEX IF NOT EXISTS idx_becarios_supervisor_id ON becarios (supervisor_id);
CREATE INDEX IF NOT EXISTS idx_becarios_iglesia_id ON becarios (iglesia_id);
CREATE INDEX IF NOT EXISTS idx_becarios_lugar_practica_id ON becarios (lugar_practica_id);
COMMENT ON TABLE becarios IS 'Expediente integral del becario: identidad, carrera, sede, iglesia, mentor asignado y reglas de pasajes.';

-- Tabla 06: horarios_apoyo (Entidad: HorarioApoyo)
CREATE TABLE IF NOT EXISTS horarios_apoyo (
    id                  SERIAL PRIMARY KEY,
    becario_id          INTEGER             NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    dia_semana          SMALLINT            NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),
    hora_inicio         VARCHAR(10)         NOT NULL,
    hora_fin            VARCHAR(10)         NOT NULL,
    horas_diarias       DECIMAL(4,2)        NOT NULL DEFAULT 4.00,
    turno               VARCHAR(30)         DEFAULT 'mañana',
    activo              BOOLEAN             NOT NULL DEFAULT true,
    created_at          TIMESTAMP           NOT NULL DEFAULT now(),
    updated_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_horarios_apoyo_becario_dia ON horarios_apoyo (becario_id, dia_semana);
COMMENT ON TABLE horarios_apoyo IS 'Turnos semanales asignados al becario (0: Domingo ... 6: Sábado) para validación de puntualidad.';

-- Tabla 07: asignaciones_practica (Entidad: AsignacionPractica)
CREATE TABLE IF NOT EXISTS asignaciones_practica (
    id                  SERIAL PRIMARY KEY,
    becario_id          INTEGER             NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    lugar_practica_id   INTEGER             NOT NULL REFERENCES lugares_practica(id) ON DELETE RESTRICT,
    supervisor_id       INTEGER             REFERENCES usuarios(id) ON DELETE SET NULL,
    area_departamento   VARCHAR(150),
    fecha_inicio        DATE                NOT NULL,
    fecha_conclusion    DATE,
    estado              VARCHAR(50)         NOT NULL DEFAULT 'vigente',
    created_at          TIMESTAMP           NOT NULL DEFAULT now(),
    updated_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_asignaciones_practica_becario ON asignaciones_practica (becario_id, estado);
COMMENT ON TABLE asignaciones_practica IS 'Asignación histórica y vigente de un becario a una sede de práctica y mentor supervisor.';

-- Tabla 08: documentos_semestrales_becarios (Entidad: DocumentoSemestralBecario)
-- Nota: Se crea luego de definir periodos_evaluacion o se declara con FK tras periodos_evaluacion.
--       Por orden topológico, periodos_evaluacion se crea primero o se agrega FK; aquí creamos
--       los catálogos independientes de Evaluaciones/Pasajes antes o ordenamos limpiamente.
--       Ver bloque de orden topológico: definimos periodos_evaluacion en la sección [D] o aquí.
--       Para mantener 100% orden topológico sin ALTER posterior, declaramos los catálogos base primero
--       o movemos documentos_semestrales_becarios inmediatamente después de periodos_evaluacion.
--       Alternativamente, añadimos la FK de periodo_id inmediatamente tras crear periodos_evaluacion.

-- Tabla 09: configuraciones_institucionales (Entidad: ConfiguracionInstitucional)
CREATE TABLE IF NOT EXISTS configuraciones_institucionales (
    id                              SERIAL PRIMARY KEY,
    confirmacion_datos_activa       BOOLEAN         NOT NULL DEFAULT false,
    fecha_ultima_orden_confirmacion TIMESTAMP,
    emitida_por_usuario_id          INTEGER,        -- Referencia lógica a usuarios(id)
    clave                           VARCHAR(100),
    valor_json                      JSONB,
    fecha_actualizacion             TIMESTAMP       NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_configuraciones_institucionales_clave
    ON configuraciones_institucionales (clave);
COMMENT ON TABLE configuraciones_institucionales IS 'Parámetros globales de configuración y órdenes de confirmación periódica de datos.';

-- ---------------------------------------------------------------------------
-- 3. DOMINIO [B]: ASISTENCIA, EVENTOS, CONTINGENCIAS Y JUSTIFICACIONES (Tablas 10 - 14)
-- ---------------------------------------------------------------------------

-- Tabla 10: eventos (Entidad: Evento)
CREATE TABLE IF NOT EXISTS eventos (
    id                      SERIAL PRIMARY KEY,
    creador_id              INTEGER             REFERENCES usuarios(id) ON DELETE SET NULL,
    titulo                  VARCHAR(200)        NOT NULL,
    descripcion             TEXT                NOT NULL,
    tipo_evento             VARCHAR(50)         NOT NULL DEFAULT 'reunion',
    fecha                   DATE                NOT NULL,
    hora_inicio             VARCHAR(10)         NOT NULL,
    hora_fin                VARCHAR(10)         NOT NULL,
    latitud                 DECIMAL(10,7)       NOT NULL,
    longitud                DECIMAL(10,7)       NOT NULL,
    radio_tolerancia_m      INTEGER             NOT NULL DEFAULT 100,
    direccion_referencia    VARCHAR(255)        NOT NULL,
    estado                  VARCHAR(30)         NOT NULL DEFAULT 'programado',
    created_at              TIMESTAMP           NOT NULL DEFAULT now(),
    updated_at              TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_eventos_fecha_estado ON eventos (fecha, estado);
COMMENT ON TABLE eventos IS 'Convocatorias y eventos institucionales con geocerca de tolerancia para registro de asistencia.';

-- Tabla 11: asistencias_eventos (Entidad: AsistenciaEvento)
CREATE TABLE IF NOT EXISTS asistencias_eventos (
    id                  SERIAL PRIMARY KEY,
    evento_id           INTEGER             NOT NULL REFERENCES eventos(id) ON DELETE CASCADE,
    becario_id          INTEGER             NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    hora_marcacion      VARCHAR(15)         NOT NULL,
    latitud             DECIMAL(10,7)       NOT NULL,
    longitud            DECIMAL(10,7)       NOT NULL,
    distancia_m         DECIMAL(8,2)        NOT NULL,
    dentro_de_radio     BOOLEAN             NOT NULL DEFAULT false,
    estado              VARCHAR(30)         NOT NULL DEFAULT 'presente',
    observaciones       TEXT,
    created_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_asistencias_eventos_evento_becario
    ON asistencias_eventos (evento_id, becario_id);
COMMENT ON TABLE asistencias_eventos IS 'Marcaciones geolocalizadas de becarios en eventos especiales con cálculo Haversine.';

-- Tabla 12: registros_asistencia (Entidad: RegistroAsistencia)
CREATE TABLE IF NOT EXISTS registros_asistencia (
    id                          SERIAL PRIMARY KEY,
    becario_id                  INTEGER         NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    tipo                        tipo_asistencia NOT NULL,
    fecha                       DATE            NOT NULL,
    hora_ingreso                TIME,
    hora_salida                 TIME,
    lat_ingreso                 DECIMAL(9,6),
    lng_ingreso                 DECIMAL(9,6),
    lat_salida                  DECIMAL(9,6),
    lng_salida                  DECIMAL(9,6),
    horas_trabajadas            DECIMAL(5,2),
    dentro_de_radio             BOOLEAN         NOT NULL DEFAULT false,
    dentro_de_horario           BOOLEAN,
    minutos_retraso             INTEGER         NOT NULL DEFAULT 0,
    hora_prevista               VARCHAR(10),
    bloque                      VARCHAR(100),
    confirmado_organizador      BOOLEAN         NOT NULL DEFAULT false,
    es_registro_manual          BOOLEAN         NOT NULL DEFAULT false,
    motivo_contingencia         TEXT,
    lugar_practica_id           INTEGER,        -- Referencia lógica a lugares_practica(id)
    evento_id                   INTEGER,        -- Referencia lógica a eventos(id)
    estado_aprobacion           VARCHAR(30)     NOT NULL DEFAULT 'pendiente',
    revisado_por_supervisor_id  INTEGER,        -- Referencia lógica a usuarios(id)
    fecha_revision_supervisor   TIMESTAMP,
    observacion_supervisor      TEXT,
    aprobado_por_admin_id       INTEGER,        -- Referencia lógica a usuarios(id)
    fecha_aprobacion_admin      TIMESTAMP,
    observacion_admin           TEXT,
    created_at                  TIMESTAMP       NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_registros_asistencia_becario_fecha
    ON registros_asistencia (becario_id, fecha);
CREATE INDEX IF NOT EXISTS idx_registros_asistencia_estado_aprobacion
    ON registros_asistencia (estado_aprobacion);
COMMENT ON TABLE registros_asistencia IS 'Control diario de asistencia (prácticas, escuela de líderes, acciones de servicio) con geocerca, contingencia y doble aprobación.';

-- Tabla 13: multas (Entidad: Multa)
CREATE TABLE IF NOT EXISTS multas (
    id                  SERIAL PRIMARY KEY,
    becario_id          INTEGER             NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    asistencia_id       INTEGER             REFERENCES registros_asistencia(id) ON DELETE SET NULL,
    minutos_retraso     INTEGER             NOT NULL,
    monto_bs            DECIMAL(10,2)       NOT NULL,
    motivo              VARCHAR(255)        NOT NULL,
    fecha_aplicacion    TIMESTAMP           NOT NULL,
    es_institucional    BOOLEAN             NOT NULL DEFAULT true,
    created_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_multas_becario_fecha ON multas (becario_id, fecha_aplicacion);
COMMENT ON TABLE multas IS 'Sanciones económicas por retrasos o faltas descontadas en la liquidación de pasajes.';

-- Tabla 14: justificaciones (Entidad: Justificacion)
CREATE TABLE IF NOT EXISTS justificaciones (
    id                          SERIAL PRIMARY KEY,
    becario_id                  INTEGER         NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    tipo_incidencia             VARCHAR(50)     NOT NULL,
    referencia_id               INTEGER,        -- Referencia lógica a registros_asistencia(id) o eventos(id)
    fecha_incidencia            DATE            NOT NULL,
    motivo                      VARCHAR(200)    NOT NULL,
    descripcion                 TEXT            NOT NULL,
    archivo_prueba_url          TEXT,
    nombre_archivo_prueba       VARCHAR(255),
    estado                      VARCHAR(30)     NOT NULL DEFAULT 'pendiente',
    supervisor_id               INTEGER         REFERENCES usuarios(id) ON DELETE SET NULL,
    observacion_supervisor      TEXT,
    fecha_resolucion            TIMESTAMP,
    revisado_por_supervisor_id  INTEGER,        -- Referencia lógica a usuarios(id)
    fecha_revision_supervisor   TIMESTAMP,
    aprobado_por_admin_id       INTEGER,        -- Referencia lógica a usuarios(id)
    fecha_aprobacion_admin      TIMESTAMP,
    observacion_admin           TEXT,
    created_at                  TIMESTAMP       NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_justificaciones_becario_estado ON justificaciones (becario_id, estado);
COMMENT ON TABLE justificaciones IS 'Solicitudes de justificación de faltas o retrasos con respaldo probatorio y cadena de dictamen.';

-- ---------------------------------------------------------------------------
-- 4. DOMINIO [C]: PASAJES, TARIFARIO Y REFRIGERIOS (Tablas 15 - 19)
-- ---------------------------------------------------------------------------

-- Tabla 15: tarifas_transporte (Entidad: TarifaTransporte)
CREATE TABLE IF NOT EXISTS tarifas_transporte (
    id                  SERIAL PRIMARY KEY,
    medio_transporte    VARCHAR(100)        NOT NULL,
    descripcion         VARCHAR(255)        NOT NULL,
    costo_bs            DECIMAL(5,2)        NOT NULL,
    tramo_tipo          VARCHAR(50)         NOT NULL DEFAULT 'urbano',
    activo              BOOLEAN             NOT NULL DEFAULT true,
    vigente_desde       DATE                NOT NULL DEFAULT CURRENT_DATE,
    vigente_hasta       DATE,
    created_at          TIMESTAMP           NOT NULL DEFAULT now()
);
COMMENT ON TABLE tarifas_transporte IS 'Tarifario oficial regulado de transporte público (La Paz / El Alto) para validación de pasajes.';

-- Tabla 16: paradas_transporte (Entidad: ParadaTransporte)
CREATE TABLE IF NOT EXISTS paradas_transporte (
    id                  SERIAL PRIMARY KEY,
    nombre              VARCHAR(150)        NOT NULL,
    zona                VARCHAR(100)        NOT NULL,
    ciudad              VARCHAR(50)         NOT NULL,
    latitud             DECIMAL(10,7)       NOT NULL,
    longitud            DECIMAL(10,7)       NOT NULL,
    tipo_transporte     VARCHAR(100)        NOT NULL,
    tarifa_referencial  DECIMAL(5,2)        NOT NULL DEFAULT 2.60,
    es_nodo_principal   BOOLEAN             NOT NULL DEFAULT false,
    created_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_paradas_transporte_ciudad ON paradas_transporte (ciudad);
COMMENT ON TABLE paradas_transporte IS 'Nodos y paradas georreferenciadas para declaración estructurada de recorridos.';

-- Tabla 17: solicitudes_pasajes (Entidad: SolicitudPasajes)
CREATE TABLE IF NOT EXISTS solicitudes_pasajes (
    id                          SERIAL PRIMARY KEY,
    becario_id                  INTEGER             NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    periodo                     VARCHAR(20)         NOT NULL,
    monto_total                 DECIMAL(8,2)        NOT NULL DEFAULT 0.00,
    monto_devolucion            DECIMAL(8,2)        NOT NULL DEFAULT 0.00,
    estado                      estado_solicitud    NOT NULL DEFAULT 'borrador',
    observaciones               TEXT,
    supervisor_id               INTEGER             REFERENCES usuarios(id) ON DELETE SET NULL,
    datos_becario               JSONB,
    fecha_envio                 TIMESTAMP,
    fecha_resolucion            TIMESTAMP,
    revisado_por_supervisor_id  INTEGER,            -- Referencia lógica a usuarios(id)
    fecha_revision_supervisor   TIMESTAMP,
    observacion_supervisor      TEXT,
    aprobado_por_admin_id       INTEGER,            -- Referencia lógica a usuarios(id)
    fecha_aprobacion_admin      TIMESTAMP,
    observacion_admin           TEXT,
    created_at                  TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_solicitudes_pasajes_becario_periodo
    ON solicitudes_pasajes (becario_id, periodo);
CREATE INDEX IF NOT EXISTS idx_solicitudes_pasajes_estado
    ON solicitudes_pasajes (estado);
COMMENT ON TABLE solicitudes_pasajes IS 'Declaraciones mensuales de reintegro de pasajes (regla del 80% y cierre hasta día 24).';

-- Tabla 18: recorridos (Entidad: Recorrido)
CREATE TABLE IF NOT EXISTS recorridos (
    id                  SERIAL PRIMARY KEY,
    solicitud_id        INTEGER             NOT NULL REFERENCES solicitudes_pasajes(id) ON DELETE CASCADE,
    fecha               DATE                NOT NULL,
    tramo               tramo_recorrido     NOT NULL,
    origen              VARCHAR(150)        NOT NULL,
    destino             VARCHAR(150)        NOT NULL,
    tarifa              DECIMAL(6,2)        NOT NULL,
    lat_origen          DECIMAL(9,6),
    lng_origen          DECIMAL(9,6),
    lat_destino         DECIMAL(9,6),
    lng_destino         DECIMAL(9,6),
    apoyo_realizado     TEXT,
    tipo_actividad      VARCHAR(50)         NOT NULL DEFAULT 'practicas',
    calles_declaradas   TEXT,
    medio_transporte    VARCHAR(150),
    detalle_tramos_json TEXT,
    created_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_recorridos_solicitud_id ON recorridos (solicitud_id);
COMMENT ON TABLE recorridos IS 'Detalle diario de tramos (ida/vuelta), tarifas y medios de transporte por solicitud de pasaje.';

-- Tabla 19: refrigerios (Entidad: Refrigerio)
CREATE TABLE IF NOT EXISTS refrigerios (
    id                                  SERIAL PRIMARY KEY,
    fecha                               DATE            NOT NULL,
    evento_id                           INTEGER         REFERENCES eventos(id) ON DELETE SET NULL,
    lugar_practica_id                   INTEGER         REFERENCES lugares_practica(id) ON DELETE SET NULL,
    descripcion                         VARCHAR(255)    NOT NULL,
    cantidad_raciones                   INTEGER         NOT NULL,
    costo_unitario_bs                   DECIMAL(8,2)    NOT NULL,
    costo_total_bs                      DECIMAL(10,2)   NOT NULL,
    responsable_id                      INTEGER         NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    responsable_entrega                 VARCHAR(150)    DEFAULT 'Coordinación General BUMAND',
    observaciones                       TEXT,
    becario_encargado_1_id              INTEGER,        -- Referencia lógica a becarios(id)
    becario_encargado_1_nombre          VARCHAR(150),
    becario_encargado_2_id              INTEGER,        -- Referencia lógica a becarios(id)
    becario_encargado_2_nombre          VARCHAR(150),
    becario_id                          INTEGER,        -- Compatibilidad encargado único
    becario_nombre                      VARCHAR(150),
    modalidad_preparacion               VARCHAR(50)     NOT NULL DEFAULT 'cocina_diaconia',
    detalle_ingredientes                JSONB,
    presupuesto_referencial_bs          DECIMAL(10,2)   NOT NULL DEFAULT 115.00,
    porcentaje_devolucion               DECIMAL(5,2)    NOT NULL DEFAULT 100.00,
    monto_devolucion_bs                 DECIMAL(10,2)   NOT NULL DEFAULT 0.00,
    becario_receptor_devolucion_id      INTEGER,        -- Referencia lógica a becarios(id)
    becario_receptor_devolucion_nombre  VARCHAR(150),
    fecha_entrega_devolucion            TIMESTAMP,
    entregado_por_usuario_id            INTEGER,        -- Referencia lógica a usuarios(id)
    estado_reposicion                   VARCHAR(50)     NOT NULL DEFAULT 'sorteado_programado',
    revisado_por_supervisor_id          INTEGER,        -- Referencia lógica a usuarios(id)
    fecha_revision_supervisor           TIMESTAMP,
    observacion_supervisor              TEXT,
    firmas_conformidad                  JSONB,
    created_at                          TIMESTAMP       NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_refrigerios_fecha ON refrigerios (fecha);
CREATE INDEX IF NOT EXISTS idx_refrigerios_evento_id ON refrigerios (evento_id);
COMMENT ON TABLE refrigerios IS 'Gestión de duplas sorteadas, rendición de insumos y reembolso íntegro (100%) de refrigerios.';

-- ---------------------------------------------------------------------------
-- 5. DOMINIO [D]: EVALUACIONES 360°, CUESTIONARIOS, PRÁCTICAS Y PASTORAL (Tablas 20 - 32 + Tabla 08)
-- ---------------------------------------------------------------------------

-- Tabla 20: modulos_evaluacion (Entidad: ModuloEvaluacion)
CREATE TABLE IF NOT EXISTS modulos_evaluacion (
    id                  SERIAL PRIMARY KEY,
    nombre              VARCHAR(100)        NOT NULL,
    descripcion         TEXT,
    orden               INTEGER             NOT NULL
);
COMMENT ON TABLE modulos_evaluacion IS 'Catálogo de los 5 módulos de la evaluación integral 360° de BUMAND.';

-- Tabla 21: periodos_evaluacion (Entidad: PeriodoEvaluacion)
CREATE TABLE IF NOT EXISTS periodos_evaluacion (
    id                  SERIAL PRIMARY KEY,
    nombre              VARCHAR(50)         NOT NULL,
    fecha_inicio        DATE                NOT NULL,
    fecha_fin           DATE                NOT NULL,
    estado              estado_periodo      NOT NULL DEFAULT 'abierto',
    peso_academica      DECIMAL(5,2)        NOT NULL DEFAULT 20.00,
    peso_liderazgo      DECIMAL(5,2)        NOT NULL DEFAULT 20.00,
    peso_practicas      DECIMAL(5,2)        NOT NULL DEFAULT 20.00,
    peso_mentor         DECIMAL(5,2)        NOT NULL DEFAULT 20.00,
    peso_socioeconomica DECIMAL(5,2)        NOT NULL DEFAULT 20.00
);
COMMENT ON TABLE periodos_evaluacion IS 'Períodos semestrales de evaluación con ponderación porcentual configurable por módulo.';

-- Tabla 08 (materializada en orden topológico tras periodos_evaluacion): documentos_semestrales_becarios
CREATE TABLE IF NOT EXISTS documentos_semestrales_becarios (
    id                  SERIAL PRIMARY KEY,
    becario_id          INTEGER                     NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    periodo_id          INTEGER                     NOT NULL REFERENCES periodos_evaluacion(id) ON DELETE CASCADE,
    tipo_documento      tipo_documento_semestral    NOT NULL,
    url_archivo         TEXT                        NOT NULL,
    nombre_archivo      VARCHAR(255)                NOT NULL,
    tamano_archivo      VARCHAR(50),
    estado              estado_documento_semestral  NOT NULL DEFAULT 'en_revision',
    observacion         TEXT,
    created_at          TIMESTAMP                   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_docs_semestrales_becario_periodo
    ON documentos_semestrales_becarios (becario_id, periodo_id);
COMMENT ON TABLE documentos_semestrales_becarios IS 'Respaldos documentales semestrales del becario (Kárdex, programación, C.I.) vinculados al período.';

-- Tabla 22: evaluadores (Entidad: Evaluador)
CREATE TABLE IF NOT EXISTS evaluadores (
    id                  SERIAL PRIMARY KEY,
    nombre              VARCHAR(150)        NOT NULL,
    tipo                tipo_evaluador      NOT NULL,
    correo              VARCHAR(150),
    telefono            VARCHAR(30)
);
COMMENT ON TABLE evaluadores IS 'Directorio de actores evaluadores (pastor, becario, supervisor, facilitador, trabajador social).';

-- Tabla 23: evaluaciones (Entidad: Evaluacion)
CREATE TABLE IF NOT EXISTS evaluaciones (
    id                          SERIAL PRIMARY KEY,
    becario_id                  INTEGER             NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    periodo_id                  INTEGER             NOT NULL REFERENCES periodos_evaluacion(id) ON DELETE RESTRICT,
    modulo_id                   INTEGER             NOT NULL REFERENCES modulos_evaluacion(id) ON DELETE RESTRICT,
    evaluador_id                INTEGER             NOT NULL REFERENCES evaluadores(id) ON DELETE RESTRICT,
    puntaje                     DECIMAL(5,2)        CHECK (puntaje >= 0 AND puntaje <= 100),
    estado                      estado_evaluacion   NOT NULL DEFAULT 'pendiente',
    observaciones               TEXT,
    archivo_pdf                 VARCHAR(255),
    archivo_record_academico    TEXT,
    archivo_historial_academico TEXT,
    promedio_academico          DECIMAL(5,2),
    datos_formulario            JSONB,
    semaforo_socioeconomico     VARCHAR(20),
    fecha_evaluacion            DATE,
    created_at                  TIMESTAMP           NOT NULL DEFAULT now(),
    CONSTRAINT uq_evaluacion_becario_periodo_modulo UNIQUE (becario_id, periodo_id, modulo_id)
);
CREATE INDEX IF NOT EXISTS idx_evaluaciones_becario_periodo
    ON evaluaciones (becario_id, periodo_id);
COMMENT ON TABLE evaluaciones IS 'Evaluación única por (becario, período, módulo) con respaldo documental, JSONB de respuestas y semáforo.';

-- Tabla 24: evaluaciones_pastor (Entidad: EvaluacionPastor)
CREATE TABLE IF NOT EXISTS evaluaciones_pastor (
    id                  SERIAL PRIMARY KEY,
    evaluacion_id       INTEGER             NOT NULL UNIQUE REFERENCES evaluaciones(id) ON DELETE CASCADE,
    pastor_nombre       VARCHAR(150)        NOT NULL,
    pastor_correo       VARCHAR(150),
    pastor_celular      VARCHAR(30),
    iglesia_nombre      VARCHAR(150)        NOT NULL,
    iglesia_direccion   VARCHAR(255),
    campos_formulario   JSONB,
    fecha               DATE                NOT NULL DEFAULT CURRENT_DATE
);
COMMENT ON TABLE evaluaciones_pastor IS 'Extensión 1:1 del formulario pastoral F-03 asociado al módulo de Liderazgo en la Iglesia.';

-- Tabla 25: preguntas_bienestar (Entidad: PreguntaBienestar)
CREATE TABLE IF NOT EXISTS preguntas_bienestar (
    id                  SERIAL PRIMARY KEY,
    numero_orden        INTEGER             NOT NULL,
    titulo              VARCHAR(150)        NOT NULL,
    enunciado           TEXT                NOT NULL,
    categoria           VARCHAR(100)        NOT NULL,
    opciones            JSONB               NOT NULL,
    activa              BOOLEAN             NOT NULL DEFAULT true,
    updated_at          TIMESTAMP           NOT NULL DEFAULT now()
);
COMMENT ON TABLE preguntas_bienestar IS 'Banco canónico de preguntas de bienestar estudiantil y semáforo socioeconómico.';

-- Tabla 26: cuestionarios (Entidad: Cuestionario)
CREATE TABLE IF NOT EXISTS cuestionarios (
    id                  SERIAL PRIMARY KEY,
    codigo              VARCHAR(100)        NOT NULL UNIQUE,
    titulo              VARCHAR(200)        NOT NULL,
    descripcion         TEXT,
    tipo_evaluador      VARCHAR(100)        NOT NULL DEFAULT 'general',
    modulo_id           INTEGER             REFERENCES modulos_evaluacion(id) ON DELETE SET NULL,
    activo              BOOLEAN             NOT NULL DEFAULT true,
    created_at          TIMESTAMP           NOT NULL DEFAULT now(),
    updated_at          TIMESTAMP           NOT NULL DEFAULT now()
);
COMMENT ON TABLE cuestionarios IS 'Definición dinámica de instrumentos de evaluación (Bienestar, F-03 Pastoral, Mentor, Escuela de Líderes).';

-- Tabla 27: preguntas_cuestionario (Entidad: PreguntaCuestionario)
CREATE TABLE IF NOT EXISTS preguntas_cuestionario (
    id                  SERIAL PRIMARY KEY,
    cuestionario_id     INTEGER             NOT NULL REFERENCES cuestionarios(id) ON DELETE CASCADE,
    numero_orden        INTEGER             NOT NULL,
    seccion             VARCHAR(150)        NOT NULL DEFAULT 'General',
    titulo              VARCHAR(200),
    enunciado           TEXT                NOT NULL,
    tipo_pregunta       VARCHAR(50)         NOT NULL DEFAULT 'likert',
    opciones            JSONB               NOT NULL DEFAULT '[]'::jsonb,
    peso_puntos         DECIMAL(5,2)        NOT NULL DEFAULT 1.00,
    obligatoria         BOOLEAN             NOT NULL DEFAULT true,
    activa              BOOLEAN             NOT NULL DEFAULT true,
    updated_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_preguntas_cuestionario_orden
    ON preguntas_cuestionario (cuestionario_id, numero_orden);
COMMENT ON TABLE preguntas_cuestionario IS 'Reactivos parametrizados pertenecientes a un cuestionario dinámico.';

-- Tabla 28: entregas_tareas_lideres (Entidad: EntregaTareaLideres)
CREATE TABLE IF NOT EXISTS entregas_tareas_lideres (
    id                      SERIAL PRIMARY KEY,
    becario_id              INTEGER                 NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    periodo_id              INTEGER                 NOT NULL REFERENCES periodos_evaluacion(id) ON DELETE RESTRICT,
    tarea_numero            INTEGER                 NOT NULL,
    tarea_codigo            VARCHAR(50)             NOT NULL,
    titulo_tarea            VARCHAR(255)            NOT NULL,
    archivo_evidencia_url   TEXT,
    nombre_archivo          VARCHAR(255),
    tamano_archivo          VARCHAR(50),
    comentario_becario      TEXT,
    estado                  estado_entrega_tarea    NOT NULL DEFAULT 'pendiente',
    puntaje_obtenido        DECIMAL(5,2),
    ponderacion_maxima      DECIMAL(5,2)            NOT NULL DEFAULT 8.33,
    comentario_revisor      TEXT,
    revisor_id              INTEGER                 REFERENCES usuarios(id) ON DELETE SET NULL,
    fecha_entrega           TIMESTAMP,
    fecha_revision          TIMESTAMP,
    created_at              TIMESTAMP               NOT NULL DEFAULT now(),
    updated_at              TIMESTAMP               NOT NULL DEFAULT now(),
    CONSTRAINT uq_entrega_tarea_becario_periodo_num UNIQUE (becario_id, periodo_id, tarea_numero)
);
CREATE INDEX IF NOT EXISTS idx_entregas_tareas_becario_periodo
    ON entregas_tareas_lideres (becario_id, periodo_id);
COMMENT ON TABLE entregas_tareas_lideres IS 'Evidencias entregadas por becarios en las 12 tareas de la Escuela de Líderes.';

-- Tabla 29: casos_seguimiento_pastoral (Entidad: CasoSeguimientoPastoral)
CREATE TABLE IF NOT EXISTS casos_seguimiento_pastoral (
    id                      SERIAL PRIMARY KEY,
    becario_id              INTEGER         NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    origen                  VARCHAR(150)    NOT NULL DEFAULT 'Formulario F-03 (Pastor)',
    observacion_pastoral    TEXT            NOT NULL,
    plan_accion             TEXT,
    estado                  VARCHAR(20)     NOT NULL DEFAULT 'PENDIENTE',
    prioridad               VARCHAR(20)     NOT NULL DEFAULT 'ALTA',
    responsable_nombre      VARCHAR(150),
    notas_seguimiento       JSONB           NOT NULL DEFAULT '[]'::jsonb,
    conclusion_resolucion   TEXT,
    fecha_resolucion        DATE,
    created_at              TIMESTAMP       NOT NULL DEFAULT now(),
    updated_at              TIMESTAMP       NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_casos_pastorales_becario_estado
    ON casos_seguimiento_pastoral (becario_id, estado);
COMMENT ON TABLE casos_seguimiento_pastoral IS 'Casos de acompañamiento y tutoría pastoral derivados de alertas F-03 o semáforo.';

-- Tabla 30: aprobaciones_practicas (Entidad: AprobacionPracticas)
CREATE TABLE IF NOT EXISTS aprobaciones_practicas (
    id                          SERIAL PRIMARY KEY,
    becario_id                  INTEGER         NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    supervisor_id               INTEGER         NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    periodo                     VARCHAR(20)     NOT NULL,
    horas_aprobadas             DECIMAL(6,2)    NOT NULL,
    firma_digital               TEXT,
    estado                      VARCHAR(30)     NOT NULL DEFAULT 'revisado_supervisor',
    observaciones               TEXT,
    revisado_por_supervisor_id  INTEGER,        -- Referencia lógica a usuarios(id)
    fecha_revision_supervisor   TIMESTAMP,
    observacion_supervisor      TEXT,
    aprobado_por_admin_id       INTEGER,        -- Referencia lógica a usuarios(id)
    fecha_aprobacion_admin      TIMESTAMP,
    observacion_admin           TEXT,
    created_at                  TIMESTAMP       NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_aprobaciones_practicas_becario_periodo
    ON aprobaciones_practicas (becario_id, periodo);
COMMENT ON TABLE aprobaciones_practicas IS 'Convalidación oficial de horas de práctica por período con firma digital y doble revisión.';

-- Tabla 31: devocionales (Entidad: Devocional)
CREATE TABLE IF NOT EXISTS devocionales (
    id                  SERIAL PRIMARY KEY,
    becario_id          INTEGER             NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    fecha               DATE                NOT NULL,
    cita_biblica        VARCHAR(150)        NOT NULL,
    titulo              VARCHAR(200)        NOT NULL,
    reflexion           TEXT                NOT NULL,
    oracion_peticion    TEXT                NOT NULL,
    comentario_pastoral TEXT,
    revisado_por_pastor BOOLEAN             NOT NULL DEFAULT false,
    created_at          TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_devocionales_becario_fecha ON devocionales (becario_id, fecha);
COMMENT ON TABLE devocionales IS 'Diario devocional bíblico del becario con retroalimentación pastoral o de mentor.';

-- Tabla 32: citas_seguimiento (Entidad: CitaSeguimiento)
CREATE TABLE IF NOT EXISTS citas_seguimiento (
    id                          SERIAL PRIMARY KEY,
    supervisor_id               INTEGER         NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    becario_id                  INTEGER         NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    fecha_cita                  DATE            NOT NULL,
    hora_cita                   VARCHAR(10)     NOT NULL,
    modalidad                   VARCHAR(20)     NOT NULL DEFAULT 'presencial',
    lugar_o_enlace              VARCHAR(255)    NOT NULL,
    motivo_retroalimentacion    TEXT            NOT NULL,
    cita_biblica                VARCHAR(120),
    acuerdos_retroalimentacion  TEXT,
    estado                      VARCHAR(20)     NOT NULL DEFAULT 'programada',
    created_at                  TIMESTAMP       NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_citas_seguimiento_becario_fecha
    ON citas_seguimiento (becario_id, fecha_cita);
CREATE INDEX IF NOT EXISTS idx_citas_seguimiento_supervisor_fecha
    ON citas_seguimiento (supervisor_id, fecha_cita);
COMMENT ON TABLE citas_seguimiento IS 'Agenda de sesiones presenciales o virtuales de retroalimentación entre mentor y becario.';

-- ---------------------------------------------------------------------------
-- 6. DOMINIO [E]: NOTIFICACIONES Y REPORTES DOCUMENTALES (Tablas 33 - 34)
-- ---------------------------------------------------------------------------

-- Tabla 33: notificaciones (Entidad: Notificacion)
CREATE TABLE IF NOT EXISTS notificaciones (
    id                  SERIAL PRIMARY KEY,
    usuario_id          INTEGER             NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    tipo                VARCHAR(50)         NOT NULL,
    mensaje             TEXT                NOT NULL,
    leido               BOOLEAN             NOT NULL DEFAULT false,
    fecha_envio         TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notificaciones_usuario_leido
    ON notificaciones (usuario_id, leido);
COMMENT ON TABLE notificaciones IS 'Bandeja persistente de alertas y notificaciones enviadas a usuarios (respaldo de FCM y Socket.IO).';

-- Tabla 34: reportes_generados (Entidad: ReporteGenerado)
CREATE TABLE IF NOT EXISTS reportes_generados (
    id                  SERIAL PRIMARY KEY,
    becario_id          INTEGER             NOT NULL REFERENCES becarios(id) ON DELETE CASCADE,
    periodo             VARCHAR(20)         NOT NULL,
    url_pdf             VARCHAR(255)        NOT NULL,
    fecha_generacion    TIMESTAMP           NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reportes_generados_becario_periodo
    ON reportes_generados (becario_id, periodo);
COMMENT ON TABLE reportes_generados IS 'Registro histórico de reportes PDF emitidos por becario y período.';

-- ---------------------------------------------------------------------------
-- 7. DATOS SEMILLA BASE (SEEDING IDEMPOTENTE)
-- ---------------------------------------------------------------------------

-- Catálogo oficial de los 5 Módulos de Evaluación
INSERT INTO modulos_evaluacion (id, nombre, descripcion, orden) VALUES
    (1, 'Liderazgo en la Iglesia',       'Evaluación realizada por el pastor de la congregación (formulario F-03)', 1),
    (2, 'Autoevaluación Académica',      'Autoevaluación del becario sobre su desempeño y avance universitario', 2),
    (3, 'Evaluación del Mentor',         'Evaluación cualitativa y cuantitativa por el supervisor/mentor asignado', 3),
    (4, 'Evaluación Escuela de Líderes', 'Evaluación del facilitador sobre la participación formativa diaconal', 4),
    (5, 'Evaluación Socioeconómica',     'Evaluación y seguimiento periódico por trabajo social institucional', 5)
ON CONFLICT (id) DO UPDATE SET
    nombre = EXCLUDED.nombre,
    descripcion = EXCLUDED.descripcion,
    orden = EXCLUDED.orden;

SELECT setval('modulos_evaluacion_id_seq', (SELECT COALESCE(MAX(id), 1) FROM modulos_evaluacion));

-- Período de evaluación vigente base (Semestre II - 2026)
INSERT INTO periodos_evaluacion (
    id, nombre, fecha_inicio, fecha_fin, estado,
    peso_academica, peso_liderazgo, peso_practicas, peso_mentor, peso_socioeconomica
) VALUES
    (2, 'Semestre II - 2026', '2026-07-01', '2026-12-31', 'abierto', 20.00, 20.00, 20.00, 20.00, 20.00)
ON CONFLICT (id) DO UPDATE SET
    nombre = EXCLUDED.nombre,
    fecha_inicio = EXCLUDED.fecha_inicio,
    fecha_fin = EXCLUDED.fecha_fin,
    estado = EXCLUDED.estado;

SELECT setval('periodos_evaluacion_id_seq', (SELECT COALESCE(MAX(id), 1) FROM periodos_evaluacion));

COMMIT;
