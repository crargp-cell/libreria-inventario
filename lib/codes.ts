/** Número visible de una solicitud (lo usan el servidor y el navegador). */
export const requestCode = (n: number) => `SOL-${String(n).padStart(5, '0')}`;
