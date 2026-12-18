import { useState, useRef, useEffect } from 'react';
import { ExternalLink, Loader2, LogOut, Plus } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppView } from '../types';

interface TopBarProps {
  activeView: AppView;
  user: User | null;
  isSigningIn: boolean;
  driveFolderUrl: string;
  onSelectView: (view: AppView) => void;
  onNewSession: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'library', label: 'Library' },
  { id: 'glossary', label: 'Glossary' },
];

export function TopBar({
  activeView,
  user,
  isSigningIn,
  driveFolderUrl,
  onSelectView,
  onNewSession,
  onSignIn,
  onSignOut,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const initial = user ? (user.displayName || user.email || 'U').charAt(0).toUpperCase() : '';

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-[#1E293B] bg-[#0B1120]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-2 px-3 sm:gap-6 sm:px-6">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectView('studio')}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] rounded"
        >
          MloSub
        </button>

        {/* Zone 2: Primary navigation links */}
        <nav className="flex items-center gap-3.5 sm:gap-8 min-w-0" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`relative py-1 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] rounded ${
                  isActive ? 'text-[#F8FAFC]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[17px] sm:-bottom-[15px] h-[2px] bg-[#2563EB]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: New Session + Optional Google Sign-In */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onNewSession}
            aria-label="New session"
            title="New session"
            className="inline-flex h-8 w-8 sm:w-auto items-center justify-center gap-1.5 rounded-md bg-[#2563EB] sm:px-3 text-xs font-medium text-white transition-colors hover:bg-[#3B82F6] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1120]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">New Session</span>
          </button>

          {user ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Google account menu"
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-[#334155] bg-[#162033] text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#60A5FA] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Google account'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  initial
                )}
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-10 z-50 w-60 rounded-md border border-[#1E293B] bg-[#111827] p-1.5 shadow-2xl">
                  <div className="border-b border-[#1E293B] px-2.5 py-2">
                    <p className="truncate text-xs font-medium text-[#F8FAFC]">
                      {user.displayName || 'Google Account'}
                    </p>
                    <p className="truncate text-[11px] text-[#94A3B8]">{user.email}</p>
                    <p className="mt-1 text-[11px] text-[#60A5FA]">Google Drive connected</p>
                  </div>

                  <a
                    href={driveFolderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenuOpen(false)}
                    className="mt-1 flex w-full items-center justify-between rounded px-2.5 py-2 text-xs text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white"
                  >
                    <span>Open MloSub folder</span>
                    <ExternalLink className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onSignOut();
                    }}
                    className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs text-red-300 hover:bg-[#DC2626]/15 hover:text-red-200 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={isSigningIn}
              onClick={onSignIn}
              aria-label="Sign in with Google"
              title="Sign in with Google"
              className="inline-flex h-8 w-8 sm:w-auto items-center justify-center gap-2 rounded-md border border-[#DADCE0] bg-white sm:px-2.5 text-xs font-medium text-[#1F1F1F] transition-colors hover:bg-[#F8F9FA] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSigningIn ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1F1F1F]" aria-hidden="true" />
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
              )}
              <span className="hidden sm:inline">{isSigningIn ? 'Connecting...' : 'Sign in'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
