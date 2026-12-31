import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'smart-prepress-theme';

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

function readStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function persistTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

interface ThemeStoreState {
  theme: ThemeMode;
  hydrated: boolean;
  hydrateTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
}

export const useThemeStore = create<ThemeStoreState>((set, get) => ({
  theme: 'light',
  hydrated: false,

  hydrateTheme: () => {
    const theme = readStoredTheme();
    applyThemeToDocument(theme);
    set({ theme, hydrated: true });
  },

  setTheme: (theme) => {
    applyThemeToDocument(theme);
    persistTheme(theme);
    set({ theme, hydrated: true });
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
    applyThemeToDocument(next);
    persistTheme(next);
    set({ theme: next, hydrated: true });
  },
}));
