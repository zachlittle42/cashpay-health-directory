'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { NavTree } from './SidebarNav';
import Link from 'next/link';
import { LogoMark } from '@/components/Logo';
import SearchAutocomplete from '@/components/SearchAutocomplete';
import RequestQuoteButton from '@/components/quote/RequestQuoteButton';
import { Search, Menu, X } from 'lucide-react';

const UTILITY_LINKS = [
  { href: '/find', label: 'Map' },
  { href: '/guides', label: 'Guides' },
  { href: '/price-index', label: 'Price Index' },
  { href: '/medical-tourism', label: 'Medical Tourism' },
  { href: '/traditional-healthcare', label: 'By State' },
];

export default function Navigation() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const menu = useRef<HTMLDialogElement>(null);
  const pathname = usePathname() || '/';
  const closeMenu = () => menu.current?.close();

  useEffect(() => {
    const drawer = menu.current;
    if (!mobileOpen || !drawer) return;
    // Release the modal when rotating to the desktop sidebar.
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => { if (desktop.matches) drawer.close(); };
    drawer.showModal();
    onResize();
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, [mobileOpen]);

  return (
    <nav className="sticky top-0 z-40 border-b border-gray-200 bg-white">
      <div className="flex h-16 items-stretch">
        {/* Logo — sits over the sidebar column on desktop (w-64, aligned border) */}
        <Link
          href="/"
          className="hidden w-64 shrink-0 items-center gap-2 border-r border-gray-200 px-4 lg:flex"
        >
          <LogoMark className="h-7 w-auto text-blue-600" />
          <span className="text-lg font-bold tracking-tight text-gray-900">VitalityScout</span>
        </Link>

        {/* Utility bar — spans the content column */}
        <div className="flex flex-1 items-center gap-2 px-3 sm:gap-3 sm:px-6 lg:px-8">
          {/* Logo for mobile (no sidebar logo block) */}
          <Link href="/" className="flex items-center gap-2 lg:hidden">
            <LogoMark className="h-6 w-auto text-blue-600" />
            <span className="text-base min-[400px]:text-lg font-bold tracking-tight text-gray-900">VitalityScout</span>
          </Link>

          {/* Search (desktop) */}
          <div className="hidden w-full max-w-sm lg:block">
            <SearchAutocomplete variant="bar" />
          </div>

          {/* Utility links (desktop) */}
          {/* Tighter below xl, so the search box keeps its room beside six items. */}
          <div className="ml-auto hidden shrink-0 items-center gap-4 whitespace-nowrap lg:flex xl:gap-6">
            {UTILITY_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="text-sm font-medium text-gray-600 hover:text-gray-900">
                {l.label}
              </Link>
            ))}
            <RequestQuoteButton placement="nav" className="px-4 py-2 text-sm font-semibold" />
          </div>

          {/* Mobile: search + menu */}
          <div className="ml-auto flex items-center lg:hidden">
            <RequestQuoteButton placement="nav_mobile" className="min-h-11 whitespace-nowrap px-3 py-2 text-sm font-semibold max-[339px]:hidden">
              <span className="min-[400px]:hidden">Quote</span>
              <span className="max-[399px]:hidden">Get a quote</span>
            </RequestQuoteButton>
            <Link href="/search" aria-label="Search" className="rounded-md p-3 text-gray-500 hover:bg-gray-100">
              <Search className="h-5 w-5" />
            </Link>
            <button onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-haspopup="dialog" aria-expanded={mobileOpen} className="-mr-1 inline-flex h-11 w-11 items-center justify-center rounded-md text-gray-700 hover:bg-gray-100">
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Keep categories inside the header menu, clear of cards and the quote bar. */}
      {mobileOpen && (
        <dialog
          ref={menu}
          aria-label="Browse"
          onClose={() => setMobileOpen(false)}
          onClick={(e) => { if (e.target === e.currentTarget) closeMenu(); }}
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 backdrop:bg-black/40"
        >
          <div className="ml-auto h-full w-80 max-w-[90vw] overflow-y-auto overscroll-contain bg-white pb-[env(safe-area-inset-bottom)] shadow-xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-4 py-2">
              <span className="font-bold text-gray-900">Browse</span>
              <button type="button" onClick={closeMenu} aria-label="Close menu" className="-mr-2 rounded-md p-3 hover:bg-gray-100">
                <X className="h-5 w-5 text-gray-600" />
              </button>
            </div>
            <nav aria-label="Quick links" className="grid grid-cols-2 gap-1 p-3">
              <RequestQuoteButton placement="nav_drawer" onOpen={closeMenu} className="col-span-2 mb-1 min-h-11 px-4 py-2 text-sm font-semibold" />
              {[...UTILITY_LINKS, { href: '/search', label: 'Search' }].map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  onClick={closeMenu}
                  className="flex min-h-11 items-center rounded-lg bg-gray-50 px-3 text-sm font-medium text-gray-800 hover:bg-gray-100"
                >
                  {l.label}
                </Link>
              ))}
            </nav>
            <div className="border-t border-gray-200 px-2">
              <NavTree pathname={pathname} onNavigate={closeMenu} />
            </div>
          </div>
        </dialog>
      )}
    </nav>
  );
}
