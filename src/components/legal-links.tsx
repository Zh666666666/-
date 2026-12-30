import Link from "next/link";
import { Fragment } from "react";

const legalItems = [
  { href: "/legal/terms", label: "用户协议" },
  { href: "/legal/privacy", label: "隐私政策" },
  { href: "/legal/disclaimer", label: "医疗免责声明" },
  { href: "/help", label: "使用帮助" },
] as const;

export function LegalLinks({ newTab = false }: { newTab?: boolean }) {
  const target = newTab ? "_blank" : undefined;
  return (
    <span className="inline-flex w-full max-w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-center text-sage-700">
      {legalItems.map((item, index) => (
        <Fragment key={item.href}>
          {index > 0 ? (
            <span aria-hidden="true" className="select-none opacity-45">
              ·
            </span>
          ) : null}
          <Link
            href={item.href}
            target={target}
            className="inline-flex min-h-9 items-center px-1 underline-offset-4 transition-colors hover:underline"
          >
            {item.label}
          </Link>
        </Fragment>
      ))}
    </span>
  );
}

export function AccountLinks({ showAccountLinks = true }: { showAccountLinks?: boolean }) {
  return (
    <nav aria-label="账号与协议" className="flex w-full flex-col items-center gap-1.5 text-center text-xs leading-5 md:w-auto md:items-end md:text-right">
      {showAccountLinks ? (
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm font-medium">
          <Link href="/register" className="inline-flex min-h-10 items-center px-1.5 underline-offset-4 hover:underline">
            注册家属账号
          </Link>
          <Link href="/forgot-password" className="inline-flex min-h-10 items-center px-1.5 underline-offset-4 hover:underline">
            忘记密码
          </Link>
        </div>
      ) : null}
      <LegalLinks />
    </nav>
  );
}
