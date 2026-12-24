import Link from "next/link";

import { LegalLinks } from "@/components/legal-links";
import { termsVersion } from "@/lib/legal";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-canvas px-4 py-8 text-ink-900">
      <div className="mx-auto max-w-3xl">
        <nav className="flex justify-between text-sm">
          <Link href="/">返回首页</Link>
          <Link href="/login">返回登录</Link>
        </nav>
        <article className="my-6 rounded-2xl bg-white p-6 leading-8 shadow-e3 sm:p-10 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:font-semibold">
          <p className="mb-3 text-sm text-sage-700">协议版本 {termsVersion}</p>
          {children}
        </article>
        <footer className="text-sm"><LegalLinks /></footer>
      </div>
    </main>
  );
}
