import { notFound } from 'next/navigation';
import { DayDetailWorkspace } from '@/components/day/DayDetailWorkspace';
import { assertDateKey } from '@/lib/calendar-date';
import { loadDayDetail } from '@/lib/day-detail';

export const dynamic = 'force-dynamic';

interface PageProps { params: Promise<{ date: string }> }

export default async function DayViewPage({ params }: PageProps) {
  const { date } = await params;
  try { assertDateKey(date); } catch { notFound(); }
  const detail = await loadDayDetail(date);
  return <DayDetailWorkspace key={date} detail={detail} userId={detail.userId} />;
}
