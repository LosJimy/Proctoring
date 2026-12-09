/**
 * Categorias de incidente del contrato (seccion H). Valores provisionales definidos por el usuario:
 * no cambiarlos sin su aprobacion. Las usan seed.ts y scripts/sembrar-categorias.ts.
 */
export interface CategoriaBase {
    nombre: string;
    descripcion: string;
    puntaje: number;
    tope: number;
}

/** Ya existen en la base (seed original). Solo se usan para avisar si la BD difiere del contrato. */
export const CATEGORIAS_EXISTENTES: CategoriaBase[] = [
    { nombre: 'Microfono', descripcion: '', puntaje: 1, tope: 10 },
    { nombre: 'Camara', descripcion: '', puntaje: 2, tope: 20 },
    { nombre: 'Combinacion de teclas prohibidas', descripcion: '', puntaje: 3, tope: 30 },
    { nombre: 'Cambio de ventana', descripcion: '', puntaje: 14, tope: 56 },
];

/** Nuevas (Fase 1). */
export const CATEGORIAS_NUEVAS: CategoriaBase[] = [
    { nombre: 'Sin rostro', descripcion: 'No se detecta ningun rostro frente a la camara', puntaje: 2, tope: 20 },
    { nombre: 'Varios rostros', descripcion: 'Se detecta mas de un rostro frente a la camara', puntaje: 3, tope: 30 },
    { nombre: 'Rostro fuera del marco', descripcion: 'El rostro se desvia del encuadre de la camara', puntaje: 1, tope: 10 },
    { nombre: 'Salida de pantalla completa', descripcion: 'El estudiante salio del modo pantalla completa', puntaje: 3, tope: 30 },
    { nombre: 'Varias pantallas', descripcion: 'Se detectan varias pantallas conectadas', puntaje: 3, tope: 30 },
    { nombre: 'Camara desconectada', descripcion: 'La camara se desconecto durante la prueba', puntaje: 2, tope: 20 },
    { nombre: 'Camara virtual sospechosa', descripcion: 'La camara tiene una etiqueta de camara virtual', puntaje: 1, tope: 10 },
];
