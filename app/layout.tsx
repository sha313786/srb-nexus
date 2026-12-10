import { ThemeProvider } from '../context/ThemeContext';
import { Inter } from 'next/font/google';
import './globals.css';
import '@/styles/tailwind.css';

const inter = Inter({ subsets: ['latin'] });

export const metadata = {
  title: 'SRB NEXUS — Control Panel',
  description: 'Premium Discord management and security dashboard',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full">
      <body className={`
        h-full min-h-screen bg-background text-foreground antialiased
        transition-colors duration-300
      `}>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
