import type { ReactNode } from "react";

import { Card, CardTitle } from "@/components/ui/card";

export function DetailCard({ children }: { children: ReactNode }) {
  return (
    <Card className="min-w-0 rounded-[22px] border-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] md:rounded-2xl md:border md:border-[var(--hairline)] md:shadow-e2">
      {children}
    </Card>
  );
}

export function DetailTitle({ children }: { children: ReactNode }) {
  return (
    <CardTitle className="flex items-center gap-2 text-[17px] leading-snug text-[#1C1C1E] md:text-xl md:text-[#12211c] [&>svg]:shrink-0">
      {children}
    </CardTitle>
  );
}
