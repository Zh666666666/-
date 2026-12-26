import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { LegalLinks } from "@/components/legal-links";
import { termsVersion } from "@/lib/legal";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-[#F2F2F7] px-4 pb-10 pt-3 text-[#1C1C1E] sm:pt-6">
      <div className="mx-auto max-w-3xl">
        <nav aria-label="返回导航" className="flex flex-wrap justify-between text-[15px] font-medium text-[#007AFF]">
          <Link href="/" className="inline-flex min-h-11 items-center hover:underline"><ChevronLeft className="size-5" />返回首页</Link>
          <Link href="/login" className="inline-flex min-h-11 items-center hover:underline"><ChevronLeft className="size-5" />返回登录</Link>
        </nav>
        <article className="mb-6 mt-3 rounded-[24px] bg-white px-5 py-7 text-[15px] leading-7 text-[#3A3A3C] shadow-sm [overflow-wrap:anywhere] sm:p-10 sm:text-base sm:leading-8
          [&_h1]:text-balance [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:leading-tight [&_h1]:text-[#1C1C1E] sm:[&_h1]:text-3xl
          [&_h2]:mb-2 [&_h2]:mt-7 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-[#1C1C1E] [&_p+p]:mt-3">
          <p className="mb-2 text-sm text-[#636366]">协议版本 {termsVersion}</p>
          {children}
        </article>
        <footer className="text-center text-sm [&_a]:text-[#0066CC]"><LegalLinks /></footer>
      </div>
    </main>
  );
}
