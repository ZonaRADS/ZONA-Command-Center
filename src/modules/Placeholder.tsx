import { Hammer } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/ui/primitives';

/** Temporary page used only while a module is being built. */
export function Placeholder({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon={Hammer} title="Not built yet" body="This module has not been implemented in this build." />
    </>
  );
}
