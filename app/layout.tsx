import type { Metadata, Viewport } from "next";
// @ts-ignore Next.js handles global CSS imports at runtime.
import "./globals.css";

export const metadata: Metadata = {
  title: "일정 공유 숭숭",
  description: "누가 언제 어디로 가는지 한눈에 보는 일정표",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
