import { TabGuard } from "@/components/tab-guard";
import { FastFillView } from "@/components/fast-fill-view";

export default function FastFillPage() {
  return (
    <TabGuard tab="fast-fill">
      <FastFillView />
    </TabGuard>
  );
}
