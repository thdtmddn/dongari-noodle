import type { Metadata } from "next";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";
import "./pos.css";

export const metadata: Metadata = {
  title: "카운터 · 라면가게",
  description: "라면가게 동아리의 주문, 조리와 테이블 관리",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko">
      <body>
        {children}
        <Toaster position="top-center" theme="light" />
      </body>
    </html>
  );
}
