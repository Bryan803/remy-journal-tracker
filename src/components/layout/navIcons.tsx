// Navigation destinations and their icons, shared by the desktop Sidebar and the phone BottomNav.
// One stroke weight (2) and one 24px grid for every icon.
type IconProps = { className?: string };

const Svg = ({ className, children }: IconProps & { children: React.ReactNode }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

export const HomeIcon = (p: IconProps) => <Svg {...p}><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" /></Svg>;
export const PlannerIcon = (p: IconProps) => <Svg {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4m8-4v4M3 10h18M8 14h3m2 0h3m-8 4h3m2 0h3" /></Svg>;
export const HabitsIcon = (p: IconProps) => <Svg {...p}><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></Svg>;
export const TasksIcon = (p: IconProps) => <Svg {...p}><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></Svg>;
export const NotesIcon = (p: IconProps) => <Svg {...p}><path d="M6 3h9l3 3v15H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M14 3v4h4M8 12h8M8 16h6" /></Svg>;
export const JournalIcon = (p: IconProps) => <Svg {...p}><path d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" /></Svg>;
export const PrivateIcon = (p: IconProps) => <Svg {...p}><rect x="4" y="10" width="12" height="10" rx="2" /><path d="M7 10V7a4 4 0 0 1 7.5-2M15 15h5m-2-2v4m-2-2h4" /></Svg>;
export const StatsIcon = (p: IconProps) => <Svg {...p}><path d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></Svg>;
export const SettingsIcon = (p: IconProps) => <Svg {...p}><path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></Svg>;
export const AccountIcon = (p: IconProps) => <Svg {...p}><path d="M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-4 7a7 7 0 0 0-7 7h14a7 7 0 0 0-7-7Z" /></Svg>;
export const MoreIcon = ({ className }: IconProps) => <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>;

export const destinations = {
  home: { href: '/', label: 'Home', icon: HomeIcon },
  planner: { href: '/planner', label: 'Planner', icon: PlannerIcon },
  habits: { href: '/habits', label: 'Habits', icon: HabitsIcon },
  tasks: { href: '/tasks', label: 'Tasks', icon: TasksIcon },
  notes: { href: '/notes', label: 'Notes', icon: NotesIcon },
  journal: { href: '/journal', label: 'Journal', icon: JournalIcon },
  private: { href: '/private', label: 'Private', icon: PrivateIcon },
  stats: { href: '/stats', label: 'Statistics', icon: StatsIcon },
  settings: { href: '/settings', label: 'Settings', icon: SettingsIcon },
};

export const isActivePath = (pathname: string, href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));
