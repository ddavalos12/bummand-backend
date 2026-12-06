export interface PreguntaMentorEscala {
  numero: number;
  enunciado: string;
}

export interface PreguntaAbiertaMentor {
  numero: number;
  enunciado: string;
  puntaje_maximo: number;
}

export const PREGUNTAS_MENTOR_ESCALA: PreguntaMentorEscala[] = [
  { numero: 1, enunciado: '¿Cumplió el becario con los plazos establecidos para sus tareas?' },
  { numero: 2, enunciado: 'Califique la calidad general del trabajo del becario' },
  { numero: 3, enunciado: '¿El becario mostró atención al detalle en sus entregables?' },
  { numero: 4, enunciado: '¿Se adapta a situaciones de trabajo bajo presión?' },
  { numero: 5, enunciado: '¿Aplica correctamente sus conocimientos técnicos en el desarrollo de sus actividades?' },
  { numero: 6, enunciado: '¿El becario tomó iniciativa para resolver problemas o mejorar procesos sin que se lo pidiera?' },
  { numero: 7, enunciado: '¿Se comunicó el becario de manera clara y empática con el equipo?' },
  { numero: 8, enunciado: '¿Contribuyó de manera efectiva en las actividades de equipo?' },
  { numero: 9, enunciado: '¿Cuál es la actitud del becario hacia su responsable directo?' },
  { numero: 10, enunciado: '¿Muestra respeto hacia los colaboradores (cliente interno)?' },
  { numero: 11, enunciado: '¿Muestra respeto hacia proveedores, visitas o clientes (cliente externo)?' },
  { numero: 12, enunciado: '¿Aceptó la retroalimentación constructiva de forma positiva?' },
  { numero: 13, enunciado: 'Califica la actitud del becario para colaborar con otros miembros del equipo.' },
  { numero: 14, enunciado: '¿El becario se adaptó bien a los cambios inesperados en las tareas encomendadas?' },
  { numero: 15, enunciado: '¿El becario asiste regularmente a sus prácticas pre profesionales (al menos 9 horas semanales)?' },
  { numero: 16, enunciado: '¿El Becario fue puntual y consistente en su asistencia?' },
  { numero: 17, enunciado: '¿El becario entiende y comparte la misión, visión, principios y valores de Diaconía IFD?' },
  { numero: 18, enunciado: '¿Mostró un claro compromiso con la misión y los objetivos de la unidad o área?' },
];

export const PREGUNTAS_ABIERTAS_MENTOR: PreguntaAbiertaMentor[] = [
  {
    numero: 19,
    enunciado: '¿Cómo describiría el apoyo que ha recibido del becario durante este semestre?',
    puntaje_maximo: 3.33,
  },
  {
    numero: 20,
    enunciado: '¿Hubo alguna tarea o proyecto en particular en el que el becario haya destacado positivamente?',
    puntaje_maximo: 3.33,
  },
  {
    numero: 21,
    enunciado: '¿Qué sugerencias tiene respecto al programa BUMAND?',
    puntaje_maximo: 3.34,
  },
];
