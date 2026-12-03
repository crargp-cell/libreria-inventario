/** Pie de página con la autoría del sistema y el número de contacto. */
export function Footer({ className = '' }: { className?: string }) {
  return (
    <footer className={`text-center text-xs text-gray-500 ${className}`}>
      <span className="inline-block">
        Desarrollado por <span className="font-semibold text-[#0B1B4D]">Sumatria</span>
      </span>
      <span aria-hidden="true"> · </span>
      {/* En pantallas angostas el contacto baja entero a otra línea; en el teléfono se puede tocar para llamar */}
      <span className="inline-block">
        Contacto:{' '}
        <a href="tel:+59157153235" className="font-semibold text-[#1D4ED8] hover:underline tabular">
          +591 57153235
        </a>
      </span>
    </footer>
  );
}
