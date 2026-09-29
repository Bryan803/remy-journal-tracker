import DataManagement from '@/components/settings/DataManagement';
import { isPrivacyUnlocked } from '@/lib/privacy';

export default async function DataManagementPage() {
  return <DataManagement privateUnlocked={await isPrivacyUnlocked()} />;
}
