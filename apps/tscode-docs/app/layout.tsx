import { DocsLayout } from '@open-agent-toolkit/docs-theme';
import { RootProvider } from 'fumadocs-ui/provider/next';
import type { ReactNode } from 'react';

import './globals.css';
import StaticSearchDialog from '@/components/search';
import { source } from '@/lib/source';

export const metadata = {
  title: 'TS Code',
  description: 'How this custom T3 Code works: the desktop web client, the phone app, and the tools around them.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang='en' suppressHydrationWarning>
      <body>
        <RootProvider
          search={{
            SearchDialog: StaticSearchDialog,
          }}
        >
          <DocsLayout
            branding={{
              title: 'TS Code',
              description: 'How this custom T3 Code works: the desktop web client, the phone app, and the tools around them.',
            }}
            tree={source.getPageTree()}
          >
            {children}
          </DocsLayout>
        </RootProvider>
      </body>
    </html>
  );
}
