import type { Metadata } from 'next';
import type { ReactElement, ReactNode } from 'react';
import '@learning/renderer-react/styles.css';
import '@learning/components-basic/styles.css';
import '@learning/components-math/styles.css';
import './globals.css';

export const metadata: Metadata = { title: 'Studio' };

export default function RootLayout({ children }: { readonly children: ReactNode }): ReactElement {
    return (
        <html lang="ko">
            <body>{children}</body>
        </html>
    );
}
