import { Suspense } from "react";

import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-[100dvh] items-center justify-center bg-[#F2F2F7] lg:bg-[#F5F5F7]">
          <span className="flex items-center gap-3 text-sm text-[#636366]">
            <span
              aria-hidden="true"
              className="size-4 animate-spin rounded-full border-2 border-[#007AFF]/20 border-t-[#007AFF]"
            />
            正在加载登录页
          </span>
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
