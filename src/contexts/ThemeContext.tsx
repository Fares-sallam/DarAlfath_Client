import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { FORCE_THEME_EVENT } from '@/lib/homePreview';

type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  isDark: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getInitialTheme(): Theme {
  try {
    const stored = localStorage.getItem('daralfath-theme') as Theme | null;
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {}
  return getSystemTheme();
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  // the dashboard's preview can show the other mode: it is shown, not saved (the visitor's own choice stays as it was)
  const forced = useRef(false);
  useEffect(() => {
    const onForce = (e: Event) => {
      const next = (e as CustomEvent<Theme>).detail;
      if (next !== 'light' && next !== 'dark') return;
      forced.current = true;
      setTheme(next);
    };
    window.addEventListener(FORCE_THEME_EVENT, onForce);
    return () => window.removeEventListener(FORCE_THEME_EVENT, onForce);
  }, []);

  // Apply/remove class on <html> whenever theme changes
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    if (forced.current) return;
    try {
      localStorage.setItem('daralfath-theme', theme);
    } catch {}
  }, [theme]);

  // Follow system preference changes if user hasn't manually chosen
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      try {
        const stored = localStorage.getItem('daralfath-theme');
        if (!stored) {
          setTheme(e.matches ? 'dark' : 'light');
        }
      } catch {
        setTheme(e.matches ? 'dark' : 'light');
      }
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  const toggleTheme = () => {
    setTheme(t => {
      const next = t === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('daralfath-theme', next); } catch {}
      return next;
    });
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, isDark: theme === 'dark' }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
