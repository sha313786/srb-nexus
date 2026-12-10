import {
  Heading,
  ScrollArea,
  Sheet,
  SheetTrigger,
  SheetContent,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  Separator,
  Toggle,
  Tooltip,
} from '@/components/ui';
import { useState, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import { Loading, Shield, BarChart3, TrendingUp, Music, Coins, Users, ShieldCheck, MessageCircle, Ticket, Mic, Settings, LogOut, Bookmark, Palette, Package, Clock } from 'lucide-react';

// Simple theme-aware colors
const bgDark = 'rgba(13,13,18,0.8)';
const cardBg = '#14141f';
const borderColor = 'rgba(255,255,255,0.08)';

export default function Dashboard() {
  // Simulated real-time stats — will eventually connect to Fastify WS
  const [serverCount, setServerCount] = useState(0);
  const [memberCount, setMemberCount] = useState(0);
  const [onlineCount, setOnlineCount] = useState(0);
  const [recentEvents, setRecentEvents] = useState<{type:string; desc:string; time:string}[]>([]);

  useEffect(() => {
    // Poll stats every 15 seconds
    const fetchStats = async () => {
      try {
        const res = await fetch('/api/dashboard/stats');
        if (res.ok) {
          const data = await res.json();
          setServerCount(data.servers ?? serverCount);
          setMemberCount(data.members ?? memberCount);
          setOnlineCount(data.online ?? onlineCount);
        }
      } catch (e) {
        console.warn('Dashboard stats fetch error', e);
      }
    };
    fetchStats();
    const interval = setInterval(fetchStats, 15000);
    return () => clearInterval(interval);
  }, []);

  // WebSocket for live events (placeholder for real-time)
  useEffect(() => {
    const socket = io('http://localhost:10000', { transports: ['websocket'] });
    socket.on('connect', () => console.log('Dashboard WS connected'));
    socket.on('security_event', (data: any) => {
      setRecentEvents(prev => [{
        type: data.eventType || 'security',
        desc: data.reason || 'Security event',
        time: new Date().toLocaleTimeString(),
      }, ...prev].slice(0, 10));
    });
    return () => socket.disconnect();
  }, []);

  const navItems = [
    { key: 'overview', title: 'Overview', icon: 'Dashboard', href: '#' },
    { key: 'moderation', title: 'Moderation', icon: 'Shield', href: '#' },
    { key: 'security', title: 'Security', icon: 'Lock', href: '#' },
    { key: 'economy', title: 'Economy', icon: 'Coins', href: '#' },
    { key: 'levels', title: 'Leveling', icon: 'Tag', href: '#' },
    { key: 'music', title: 'Music', icon: 'Music', href: '#' },
    { key: 'tickets', title: 'Tickets', icon: 'MessageSquare', href: '#' },
    { key: 'settings', title: 'Settings', icon: 'Settings', href: '#' },
  ];

  return (
    <div className="min-h-screen bg-gray-950/80 dark:bg-gray-950 antialiased">
      {/* Header with global search and server switcher */}
      <header className="border-b border-gray-900/60 bg-gray-950/90 dark:bg-gray-950/90 sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <a href="/" className="flex items-center gap-2.5 group">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-500 flex items-center justify-center text-white font-bold text-sm shadow-lg shadow-purple-500/25">
                ⚡
              </div>
              <span className="font-heading font-extrabold tracking-wider text-white group-hover:scale-105 transition-transform duration-150">SRB NEXUS</span>
            </a>
          </div>

          {/* Global Search & Notifications */}
          <div className="flex items-center gap-4 hidden md:block">
            <div className="relative flex-1">
              <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 text-xs" />
              <input
                type="text"
                placeholder="Search..."
                className="w-full bg-gray-900 border border-gray-800/80 rounded-xl pl-8 pr-3 py-2 text-sm text-white focus:outline-none focus:border-purple-500 focus:shadow-outline transition"
                aria-label="Search"
              />
            </div>
            <Button variant="ghost" size="icon" aria-label="Notifications">
              <i className="fa-solid fa-bell" />
            </Button>
          </div>

          {/* Server Switcher */}
          <div className="flex items-center gap-3">
            <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-gray-800 border border-gray-700/60 text-xs text-slate-400">
              <span>Server:</span>
              <span className="font-medium text-slate-200">Main Guild</span>
              <i className="fa-solid fa-chevron-down text-slate-500 text-xs" />
            </div>
          </div>
        </div>
      </header>

      {/* Main Grid */}
      <main className="max-w-[1600px] mx-auto w-full px-6 py-6 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">

        {/* Overview Card */}
        <Card className="grid-col-span-full md:grid-col-span-2 lg:grid-col-span-3">
          <CardHeader className="flex flex-row items-start justify-between">
            <CardTitle>Overall Statistics</CardTitle>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Refresh stats">
                  <i className="fa-solid fa-rotate" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Refresh dashboard statistics
              </TooltipContent>
            </Tooltip>
          </CardHeader>
          <CardDescription className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-2xl font-bold text-white" id="stat-servers">{serverCount}</div>
              <div className="text-sm text-slate-400">Servers</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white" id="stat-members">{memberCount}</div>
              <div className="text-sm text-slate-400">Members</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white" id="stat-online">{onlineCount}</div>
              <div className="text-sm text-slate-400">Online</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-white" id="stat-channels">0</div>
              <div className="text-sm text-slate-400">Channels</div>
            </div>
          </CardDescription>
        </Card>

        {/* Recent Security Events */}
        <Card className="grid-col-span-full md:grid-col-span-2 lg:grid-col-span-3">
          <CardHeader>
            <CardTitle>Recent Security Events</CardTitle>
          </CardHeader>
          <CardDescription>
            <ScrollArea className="h-64 overflow-hidden" style={{ maxHeight: '64px' }}>
              <div className="space-y-2 text-xs text-slate-400">
                {recentEvents.map((event, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <div className="w-1 h-1 rounded-full bg-brand" style={{ opacity: 0.5, marginTop: 4 }} />
                    <span>{event.desc}</span>
                  </div>
                ))}
                {recentEvents.length === 0 && (
                  <div className="text-center py-4 text-slate-500">No recent events</div>
                )}
              </div>
            </ScrollArea>
          </CardDescription>
        </Card>

        {/* Service Health Cards */}
        {[['Moderation', '2,437 actions', 'shields-up', '#e85d5d'], ['Economy', '$124,567 total', 'coins', '#88c0d0'], ['Music', '1,287 plays', 'music', '#a5d6a7'], ['Tickets', '23 open tickets', 'message-circle', '#fda085']].map(
          ([title, value, icon, color]) => (
            <Card key={title} className="grid-col-span-full md:grid-col-span-2 lg:grid-col-span-3">
              <CardHeader className="flex flex-row items-start justify-between">
                <CardTitle className="flex items-center gap-2">
                  <i data-lucide={icon} className="w-3.5 h-3.5 text-[var(--lucide-color)]" />
                  {title}
                </CardTitle>
              </CardHeader>
              <CardDescription>
                <div className="text-xs text-slate-500">{value}</div>
              </CardDescription>
            </Card>
          ),
        )}

        {/* Navigation Sidebar (visible on larger screens) */}
        {navItems.map((item) => (
          <Button key={item.key} variant="outline" size="icon" className="mt-2 hidden md:block">
            <i data-lucide={item.icon} className="w-4 h-4" />
          </Button>
        ))}

      </main>

      {/* Footer */}
      <footer className="border-t border-gray-900/60 bg-gray-950/90 dark:bg-gray-950/90 py-4 text-xs text-slate-500 flex items-center justify-center">
        SRB NEXUS Dashboard · 2026 · Built with Fastify & Next.js
      </footer>
    </div>
  );
}
