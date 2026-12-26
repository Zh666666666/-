import Link from "next/link";

export function LegalLinks({ newTab = false }: { newTab?: boolean }) {
  const target = newTab ? "_blank" : undefined;
  return (
    <span className="inline-flex max-w-full flex-wrap justify-center gap-y-1 text-sage-700 underline underline-offset-4">
      <Link href="/legal/terms" target={target}>《用户协议》</Link>
      <Link href="/legal/privacy" target={target}>《隐私政策》</Link>
      <Link href="/legal/disclaimer" target={target}>《医疗免责声明》</Link>
      <Link href="/help" target={target}>使用帮助</Link>
    </span>
  );
}

export function AccountLinks({ showAccountLinks = true }: { showAccountLinks?: boolean }) {
  return (
    <nav aria-label="账号与协议" className="flex flex-col items-center gap-3 text-xs leading-5">
      {showAccountLinks && <div className="flex gap-5 text-sm font-medium">
        <Link href="/register">注册家属账号</Link>
        <Link href="/forgot-password">忘记密码</Link>
      </div>}
      <LegalLinks />
    </nav>
  );
}
