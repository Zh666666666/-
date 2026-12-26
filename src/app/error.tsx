"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-5 text-ink-900">
      <section className="max-w-md rounded-2xl bg-white p-8 shadow-e3">
        <h1 className="display-md text-2xl">康复页面暂时无法显示</h1>
        <p className="my-5 leading-7">请稍后重试。如果刚刚提交了训练或护理记录，请先核对保存结果，避免重复提交。</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="outline"><Link href="/">返回首页</Link></Button>
          <Button onClick={reset}>重试</Button>
        </div>
      </section>
    </main>
  );
}
