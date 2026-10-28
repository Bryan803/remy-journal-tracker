import { loadPlannerSettings } from '@/actions/planner';
import { loadCalendarIntegrationSettings } from '@/actions/calendar-integrations';
import { CalendarIntegrationManager } from '@/components/settings/CalendarIntegrationManager';
import { PlannerTemplateManager } from '@/components/settings/PlannerTemplateManager';

export const dynamic = 'force-dynamic';

export default async function PlannerSettingsPage({ searchParams }: { searchParams: Promise<{ calendar?: string; provider?: string; calendar_error?: string }> }) {
  const [{ templates, defaults }, integrations, params] = await Promise.all([loadPlannerSettings(), loadCalendarIntegrationSettings(), searchParams]);
  return <div className="mx-auto max-w-6xl px-1 py-3 sm:px-2 sm:py-6"><div className="mb-8"><h1 className="text-3xl font-semibold">Planner settings</h1><p className="mt-2 max-w-2xl text-sm text-[var(--muted-foreground)]">Connect read-only calendars and shape reusable daily reflections.</p></div><CalendarIntegrationManager initialSettings={integrations} oauthStatus={params.calendar} oauthProvider={params.provider} oauthError={params.calendar_error} /><div className="my-10 border-t border-[var(--border)]" /><section aria-labelledby="daily-log-templates-heading"><div className="mb-6"><h2 id="daily-log-templates-heading" className="text-2xl font-semibold">Daily-log templates</h2><p className="mt-2 max-w-2xl text-sm text-[var(--muted-foreground)]">Shape reusable daily reflections with typed fields and weekday defaults. Started logs never change when a template is edited.</p></div><PlannerTemplateManager initialTemplates={templates} initialDefaults={defaults} /></section></div>;
}
