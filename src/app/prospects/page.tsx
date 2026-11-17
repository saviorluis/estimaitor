import { Suspense } from 'react';
import type { Metadata } from 'next';
import ProspectsExplorer from '@/components/prospects/ProspectsExplorer';
import { LoadingState } from '@/components/prospects/StateViews';
import { DOCUMENT_ATTRIBUTION } from '@/lib/attribution';

export const metadata: Metadata = {
  title: 'Prospects · EstimAItor',
  description: 'Browse commercial, residential and construction prospects (sample data).',
};

export default function ProspectsPage() {
  return (
    <>
      <Suspense fallback={<LoadingState />}>
        <ProspectsExplorer />
      </Suspense>
      <footer className="mt-12 border-t border-slate-200 py-6 text-center text-sm text-gray-500 dark:border-slate-700 dark:text-gray-400">
        <p>{DOCUMENT_ATTRIBUTION}</p>
      </footer>
    </>
  );
}
