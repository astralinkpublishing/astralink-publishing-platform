import { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, ChevronDown, FileText, Headphones, House, UserRound, Wallet, ChartNoAxesColumn, FileSignature, X } from 'lucide-react';
import './unifiedAccountShell.css';

export type AccountMenuId = 'home' | 'plans' | 'agreement' | 'books' | 'payments' | 'royalties' | 'documents' | 'support' | 'profile';
export interface AccountMenuItem { id: AccountMenuId; href: string; onSelect?: () => void; badge?: number }
const menu = {
  home: { label: 'Dashboard', icon: House },
  plans: { label: 'Publishing Plans', icon: BookOpen },
  agreement: { label: 'Agreements', icon: FileSignature }, books: { label: 'My Books', icon: BookOpen },
  payments: { label: 'Payments', icon: Wallet }, royalties: { label: 'Royalties', icon: ChartNoAxesColumn },
  documents: { label: 'Documents', icon: FileText }, support: { label: 'Support', icon: Headphones },
  profile: { label: 'My Profile', icon: UserRound },
} as const;
const groups: { label?: string; ids: AccountMenuId[] }[] = [
  { ids: ['home', 'plans', 'agreement'] },
  { ids: ['books', 'payments', 'royalties', 'documents'] },
  { ids: ['profile', 'support'] },
];
export default function UnifiedAccountSidebar({ items, active, logoSrc = '/assets/identity/astralink-horizontal.svg' }: {
  items: readonly AccountMenuItem[]; active: AccountMenuId; logoSrc?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const menuId = useId();
  const sidebarRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { setExpanded(false); }, [active]);
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setExpanded(false); toggleRef.current?.focus(); }
    };
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !sidebarRef.current?.contains(event.target)) setExpanded(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer); };
  }, [expanded]);
  const selected = menu[active]; const CurrentIcon = selected.icon;
  return <aside ref={sidebarRef} className={'ua-sidebar'+(expanded?' ua-sidebar-expanded':'')} aria-label="My Account navigation">
    <div className="ua-sidebar-brand">
      <a href="/" aria-label="Astralink Publishing website"><img src={logoSrc} alt="Astralink Publishing" /></a>
      <button ref={toggleRef} type="button" className="ua-mobile-menu" aria-label={expanded ? "Close account menu" : "Open account menu: "+selected.label} aria-expanded={expanded} aria-controls={menuId} onClick={() => setExpanded(v => !v)}>
        <CurrentIcon size={17} aria-hidden="true" /><span>{selected.label}</span>{expanded ? <X size={16} /> : <ChevronDown size={16} />}
      </button>
    </div>
    <nav id={menuId} className={'ua-menu' + (expanded ? ' ua-menu-open' : '')} aria-label="Account sections">
      {groups.map((group, i) => {
        const visible = group.ids.map(id => items.find(item => item.id === id)).filter((item): item is AccountMenuItem => Boolean(item));
        if (!visible.length) return null;
        return <div className="ua-menu-group" key={i}>
          {group.label && <span className="ua-menu-label">{group.label}</span>}
          {visible.map(item => {
            const { label, icon: Icon } = menu[item.id];
            return <a key={item.id} href={item.href} aria-current={active === item.id ? 'page' : undefined}
              className={'ua-menu-item' + (active === item.id ? ' ua-menu-active' : '')}
              onClick={event => {
                if (item.onSelect && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
                  event.preventDefault(); item.onSelect();
                }
                setExpanded(false);
              }}>
              <Icon size={18} strokeWidth={1.7} aria-hidden="true" /><span>{label}</span>
              {!!item.badge && <span className="ua-menu-count" aria-label={item.badge + ' pending'}>{item.badge}</span>}
            </a>;
          })}
        </div>;
      })}
    </nav>
  </aside>;
}
