import { TabGuard } from "@/components/tab-guard";
import { NotificationsView } from "@/components/notifications-view";

export default function NotificationsPage() {
  return (
    <TabGuard tab="notifications">
      <NotificationsView />
    </TabGuard>
  );
}
