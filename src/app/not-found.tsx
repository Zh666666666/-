"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-5 text-ink-900">
      <section className="max-w-md rounded-2xl bg-white p-8 shadow-e3">
        <h1 className="display-md text-2xl">找不到此康复页面</h1>
        <p className="my-5 leading-7">链接可能已失效或地址有误。请核对地址，或返回首页重新进入家属端或护士端。</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="outline"><Link href="/">返回首页</Link></Button>
          <Button onClick={() => window.location.reload()}>重试</Button>
        </div>
      </section>
    </main>
  );
}
