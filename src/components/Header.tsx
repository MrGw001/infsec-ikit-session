import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { NavTab } from '../types';

interface HeaderProps {
  wordmark: string;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenAdmin: () => void;
  isAdminRoute: boolean;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'catalog', label: 'Индекс' },
  { id: 'graph', label: 'Карта связей' },
  { id: 'about', label: 'О проекте' },
];

export function Header({
  wordmark,
  activeTab,
  onSelectTab,
  onOpenAdmin,
  isAdminRoute,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = (tab: NavTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#252522] bg-[#0F0F0E]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line wordmark */}
        <button
          type="button"
          onClick={() => handleNavClick('catalog')}
          className="font-mono text-sm font-medium tracking-tight text-[#ECEAE3] hover:text-[#D89B3C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {wordmark}
        </button>

        {/* Zone 2: Minimal single-line nav links */}
        <nav
          aria-label="Основная навигация"
          className="hidden md:flex items-center gap-7 text-[13px]"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = !isAdminRoute && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#ECEAE3]'
                    : 'text-[#8F8D85] hover:text-[#ECEAE3]'
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 -bottom-[15px] h-[1px] bg-[#D89B3C] transition-opacity ${
                    isActive ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Admin route link (+ mobile toggle) */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenAdmin}
            className={`font-mono text-xs px-3 py-1.5 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isAdminRoute
                ? 'border-[#ECEAE3] bg-[#ECEAE3] text-[#0F0F0E]'
                : 'border-[#3A3A35] text-[#ECEAE3] hover:border-[#D89B3C] hover:text-[#D89B3C]'
            }`}
          >
            {isAdminRoute ? 'На сайт' : 'Управление'}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden inline-flex h-8 w-8 items-center justify-center border border-[#252522] text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          aria-label="Мобильная навигация"
          className="md:hidden border-t border-[#252522] bg-[#0F0F0E] px-4 py-2"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = !isAdminRoute && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center justify-between border-b border-[#1E1E1B] py-2.5 text-left text-sm last:border-b-0 cursor-pointer ${
                  isActive ? 'text-[#D89B3C]' : 'text-[#8F8D85]'
                }`}
              >
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
