import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/format.ts';

type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';

interface TriggerProps {
  ref: (node: HTMLElement | null) => void;
  onClick: (event: React.MouseEvent) => void;
  'aria-expanded': boolean;
  'aria-haspopup': 'dialog' | 'menu';
}

interface PopoverProps {
  trigger: (props: TriggerProps, open: boolean) => ReactNode;
  children: (close: (restoreFocus?: boolean) => void) => ReactNode;
  placement?: Placement;
  className?: string;
  onOpenChange?: (open: boolean) => void;
  /** Ekran okuyucunun açılan yüzeye vereceği ad, ör. “Etiket setleri”. */
  label?: string;
  /** Menüde yüzey kendisi “dialog” değildir; içindeki `role="menu"` rolü taşır. */
  menu?: boolean;
}

// Açılışta odaklanacak ilk öğe; sekme sırasından çıkarılmış (tabindex=-1) seçenekler atlanır.
const FOCUSABLE = [
  '[role="menuitem"]',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([tabindex="-1"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Tetikleyiciye yapışan açılır yüzey. Gövdeye taşınır ve sabit konumlanır;
 * böylece kaydırılan ya da taşması gizlenen kapsayıcılar tarafından kırpılmaz.
 * İletişim kutularının (üst katman) içindeyken de görünsün diye en yakın
 * <dialog>'un içine yerleşir.
 */
export function Popover({ trigger, children, placement = 'bottom-start', className, onOpenChange, label, menu }: PopoverProps) {
  const [open, setOpenState] = useState(false);
  const anchor = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ visibility: 'hidden' });

  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  /**
   * Kapatır. Seçimle, Esc ya da Tab ile kapanınca odak tetikleyiciye döner (klavyeyle
   * çalışan kişi yerini kaybetmez); dışarı tıklanınca dönmez, sayfa kaymaz ve tıklama
   * gittiği yere ulaşır.
   */
  const close = useCallback((restoreFocus = true) => {
    if (restoreFocus && panel.current?.contains(document.activeElement)) anchor.current?.focus({ preventScroll: true });
    setOpen(false);
  }, [setOpen]);

  const position = useCallback(() => {
    const a = anchor.current?.getBoundingClientRect();
    const p = panel.current;
    if (!a || !p) return;
    const gap = 6;
    const margin = 8;
    const width = p.offsetWidth;
    const height = p.offsetHeight;
    let top = placement.startsWith('bottom') ? a.bottom + gap : a.top - height - gap;
    // Yer yoksa karşı tarafa çevir.
    if (placement.startsWith('bottom') && top + height > window.innerHeight - margin && a.top - height - gap > margin) {
      top = a.top - height - gap;
    } else if (placement.startsWith('top') && top < margin) {
      top = a.bottom + gap;
    }
    let left = placement.endsWith('start') ? a.left : a.right - width;
    left = Math.min(window.innerWidth - width - margin, Math.max(margin, left));
    top = Math.min(window.innerHeight - height - margin, Math.max(margin, top));
    setStyle({ top, left, visibility: 'visible' });
  }, [placement]);

  useLayoutEffect(() => {
    if (!open) return;
    setStyle({ visibility: 'hidden' });
    position();
  }, [open, position]);

  // Açılınca odak yüzeyin içine taşınır: yüzey sayfanın sonuna yerleştiği için Tab ile
  // ulaşılamaz. Kendi odağını alan bir alan (autoFocus) varsa ona dokunulmaz.
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const root = panel.current;
      if (!root || root.contains(document.activeElement)) return;
      root.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      close(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Bir pencerenin içindeki açılır yüzeyde Esc yalnızca yüzeyi kapatsın, pencereyi değil.
        event.stopPropagation();
        event.preventDefault();
        close(false);
        anchor.current?.focus({ preventScroll: true });
      }
    };
    const onMove = () => position();
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    const observer = new ResizeObserver(onMove);
    if (panel.current) observer.observe(panel.current);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
      observer.disconnect();
    };
  }, [open, close, position]);

  const host = (open && anchor.current?.closest('dialog')) || document.body;
  // Kenar çubuğu kendi katmanını kurar (çekmece olarak açıldığında içeriğin üstünde durur);
  // içinden açılan menü onun da üstüne çıkmazsa arkasında kalır ve görünmez.
  const layer = open && anchor.current?.closest('aside') ? 'calc(var(--z-modal) + 1)' : 'var(--z-dropdown)';

  return (
    <>
      {trigger(
        {
          ref: (node) => {
            anchor.current = node;
          },
          onClick: (event) => {
            event.stopPropagation();
            setOpen(!open);
          },
          'aria-expanded': open,
          'aria-haspopup': menu ? 'menu' : 'dialog',
        },
        open,
      )}
      {open &&
        createPortal(
          <div
            ref={panel}
            role={menu ? undefined : 'dialog'}
            aria-label={menu ? undefined : label}
            style={{ position: 'fixed', zIndex: layer, ...style }}
            className={cx('pop animate-rise origin-top p-1.5', className)}
            onClick={(event) => event.stopPropagation()}
          >
            {children(close)}
          </div>,
          host,
        )}
    </>
  );
}

export interface MenuEntry {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  hidden?: boolean;
}

interface MenuProps {
  trigger: PopoverProps['trigger'];
  items: (MenuEntry | 'divider')[];
  placement?: Placement;
}

export function Menu({ trigger, items: all, placement = 'bottom-end' }: MenuProps) {
  const shown = all.filter((item) => item === 'divider' || !item.hidden);
  const items = shown.filter((item, index) => item !== 'divider' || (index > 0 && index < shown.length - 1 && shown[index - 1] !== 'divider'));
  while (items[items.length - 1] === 'divider') items.pop();
  return (
    <Popover trigger={trigger} placement={placement} className="min-w-44" menu>
      {(close) => (
        <div
          role="menu"
          onKeyDown={(event) => {
            // Ok tuşlarıyla öğeler arasında dolaşılır; Tab menüyü kapatıp tetikleyiciye döner.
            const entries = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
            const at = entries.indexOf(document.activeElement as HTMLElement);
            const go = (index: number) => {
              event.preventDefault();
              // Sayfanın kendi ok tuşu kısayolları (ışık kutusu, tasarım) aynı tuşla çalışmasın.
              event.stopPropagation();
              entries[(index + entries.length) % entries.length]?.focus();
            };
            if (event.key === 'ArrowDown') go(at + 1);
            else if (event.key === 'ArrowUp') go(at - 1);
            else if (event.key === 'Home') go(0);
            else if (event.key === 'End') go(entries.length - 1);
            else if (event.key === 'Tab') {
              event.preventDefault();
              close();
            }
          }}
        >
          {items.map((item, index) =>
            item === 'divider' ? (
              <div key={`d${index}`} className="my-1 border-t border-line" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="menu-item"
                data-danger={item.danger || undefined}
                onClick={() => {
                  close();
                  item.onSelect();
                }}
              >
                {item.icon}
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </Popover>
  );
}
