import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ResponsiveTableWrapperProps {
  children: React.ReactNode;
  minWidth?: string;
  maxHeight?: string;
  defaultScrollHeight?: boolean;
  className?: string;
  hideVerticalToggle?: boolean;
  theme?: 'dark' | 'slate' | 'blue';
}

/**
 * Conteneur de tableau à ascenseurs vertical et horizontal 100% automatiques.
 * Les barres de défilement et flèches rapides n'apparaissent que lorsque le
 * contenu dépasse réellement la taille de l'écran courant.
 */
export const ResponsiveTableWrapper: React.FC<ResponsiveTableWrapperProps> = ({
  children,
  minWidth = '',
  maxHeight = 'max-h-[65vh]',
  defaultScrollHeight = false,
  className = ''
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hasHOverflow, setHasHOverflow] = useState(false);
  const [hasVOverflow, setHasVOverflow] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const hOverflow = el.scrollWidth > el.clientWidth + 4;
    const vOverflow = el.scrollHeight > el.clientHeight + 4;
    setHasHOverflow(hOverflow);
    setHasVOverflow(vOverflow);
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
  }, []);

  useEffect(() => {
    checkScroll();
    const handleResize = () => checkScroll();
    window.addEventListener('resize', handleResize);

    const el = containerRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => checkScroll());
      observer.observe(el);
      if (el.firstElementChild) {
        observer.observe(el.firstElementChild);
      }
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      if (observer) observer.disconnect();
    };
  }, [checkScroll, children]);

  const scrollHorizontal = (direction: 'left' | 'right') => {
    const el = containerRef.current;
    if (!el) return;
    const step = Math.max(220, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direction === 'left' ? -step : step, behavior: 'smooth' });
  };

  return (
    <div className={`relative overflow-hidden rounded-xl border border-slate-200 bg-white ${className}`}>
      {/* Contrôles discrets affichés uniquement si le contenu déborde horizontalement */}
      {hasHOverflow && (
        <div className="px-2.5 py-1 bg-slate-50/95 border-b border-slate-200/80 flex items-center justify-end gap-1 print:hidden select-none">
          <button
            type="button"
            onClick={() => scrollHorizontal('left')}
            disabled={!canScrollLeft}
            className="p-1 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            title="Défiler à gauche"
            aria-label="Défiler le tableau à gauche"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            onClick={() => scrollHorizontal('right')}
            disabled={!canScrollRight}
            className="p-1 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            title="Défiler à droite"
            aria-label="Défiler le tableau à droite"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}

      {/* Défilement horizontal & vertical adaptatif automatique */}
      <div
        ref={containerRef}
        onScroll={checkScroll}
        className={`w-full overflow-x-auto overflow-y-auto overscroll-contain custom-scrollbar ${
          defaultScrollHeight ? maxHeight : 'max-h-[70vh]'
        }`}
      >
        <div className={minWidth ? `${minWidth} w-full` : 'w-full'}>
          {children}
        </div>
      </div>

      {/* Dégradés subtils sur les bords en cas de défilement horizontal ou vertical */}
      {hasHOverflow && canScrollRight && (
        <div className="pointer-events-none absolute top-8 bottom-0 right-0 w-6 bg-gradient-to-l from-white/90 to-transparent print:hidden" />
      )}
      {hasHOverflow && canScrollLeft && (
        <div className="pointer-events-none absolute top-8 bottom-0 left-0 w-6 bg-gradient-to-r from-white/90 to-transparent print:hidden" />
      )}
      {hasVOverflow && (
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-3 bg-gradient-to-t from-slate-100/60 to-transparent print:hidden" />
      )}
    </div>
  );
};

export default ResponsiveTableWrapper;
