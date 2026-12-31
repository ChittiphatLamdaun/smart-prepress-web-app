import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Smart Prepress Web App — Phase 1',
  description:
    'เครื่องมือเตรียมไฟล์พิมพ์และไดคัทอัตโนมัติ (หน้ากระดาษ A0 หน่วยมิลลิเมตร, Auto Mark 6mm 4 มุม และระบบแยกเลเยอร์อัตโนมัติ)',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" suppressHydrationWarning>
      <body className="bg-slate-50 text-slate-900 antialiased selection:bg-sky-500/20 selection:text-sky-900 dark:bg-slate-950 dark:text-slate-100 dark:selection:bg-sky-500/30 dark:selection:text-sky-100">
        {children}
      </body>
    </html>
  );
}
