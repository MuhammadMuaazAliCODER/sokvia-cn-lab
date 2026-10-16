import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../ui/button';

export function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('sokvia-theme') as 'light' | 'dark') || 'dark');
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('sokvia-theme', theme); }, [theme]);
  return <Button variant="ghost" className="size-10 p-0" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Use ${theme === 'dark' ? 'light' : 'dark'} theme`}>
    {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
  </Button>;
}
