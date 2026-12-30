import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Cpu,
  FileCheck2,
  Lock,
  Radio,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { BrandLockup } from "@/components/brand";
import { DualRolePreview, InteractiveKneeHero } from "@/components/landing-showcase";
import { AccountLinks } from "@/components/legal-links";

const loopSteps = [
  { num: "01", title: "双路佩戴归零", desc: "大腿/小腿 BT50 一键配对并确认零点代次" },
  { num: "02", title: "实时质量核验", desc: "200ms 帧配对、三轴交叉核对与防漂移门控" },
  { num: "03", title: "异常优先置顶", desc: "高危预警全量直达护士，疼痛由家属主动填报" },
  { num: "04", title: "指导闭环回执", desc: "SOAP 记录、远程指导与家属已读确认可追溯" },
] as const;

export default function Home() {
  return (
    <main className="min-h-screen overflow-x-clip bg-[#050811] text-white selection:bg-cyan-400/30 selection:text-white">
      {/* ==================== 1. 炫技首屏：OLED 黑曜石生物力学剧场 ==================== */}
      <section className="relative flex min-h-[100dvh] flex-col overflow-hidden px-4 pb-12 pt-4 sm:px-8 lg:px-14 lg:pb-16 lg:pt-6 xl:px-20">
        {/* 背景极光光晕 + 精密坐标网格 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_55%_at_50%_-10%,rgba(14,165,233,0.22),transparent_65%),radial-gradient(circle_at_85%_45%,rgba(20,184,166,0.16),transparent_50%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.14] [background-image:linear-gradient(to_right,rgba(255,255,255,0.08)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.08)_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_80%)]"
        />

        {/* 悬浮液态玻璃顶栏 */}
        <header className="relative z-20 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-white/[0.10] bg-white/[0.04] px-3 py-2 backdrop-blur-xl sm:px-4">
          <BrandLockup tone="light" subtitle="TKA 术后康复监测" />
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Link
              href="#showcase"
              className="hidden rounded-full px-3.5 py-1.5 text-xs font-medium text-white/65 transition-colors hover:text-white md:inline-flex"
            >
              核心能力
            </Link>
            <Link
              href="#workflow"
              className="hidden rounded-full px-3.5 py-1.5 text-xs font-medium text-white/65 transition-colors hover:text-white md:inline-flex"
            >
              临床闭环
            </Link>
            <Link
              href="/login"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-slate-950 shadow-[0_2px_12px_rgba(255,255,255,0.25)] transition-transform active:scale-95 hover:bg-slate-100"
            >
              登录
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </header>

        {/* 首屏主舞台：左大字宣言 + 右可交互 60fps 膝关节数字孪生 */}
        <div className="relative z-10 mx-auto my-auto grid w-full max-w-6xl items-center gap-8 py-8 lg:grid-cols-[1.02fr_0.98fr] lg:gap-12 lg:py-12">
          <div className="space-y-5 lg:space-y-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-400/[0.08] px-3 py-1 text-[0.75rem] font-medium text-cyan-200">
              <span className="size-1.5 animate-pulse rounded-full bg-cyan-400" />
              双传感器实时生物力学 · 从病区到居家
            </div>

            <h1 className="text-[2.5rem] font-bold leading-[1.08] tracking-[-0.03em] text-white sm:text-[3.5rem] lg:text-[4.25rem]">
              每一次屈伸，
              <br />
              <span className="bg-gradient-to-r from-teal-300 via-cyan-300 to-sky-400 bg-clip-text text-transparent">
                毫米级可见。
              </span>
            </h1>

            <p className="max-w-xl text-[0.9375rem] leading-7 text-white/65 sm:text-base sm:leading-7">
              连接双路 WT9011DCL-BT50 传感器自动捕捉膝关节屈伸轨迹，疼痛评分由患者本人或家属主动填报。异常预警直达病区护士，让居家康复全程有据可循。
            </p>

            {/* 旗舰双胶囊 CTA */}
            <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
              <Link
                href="/login"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white px-7 text-[0.9375rem] font-semibold text-slate-950 shadow-[0_0_32px_rgba(56,189,248,0.28)] transition-all active:scale-[0.98] hover:bg-sky-50"
              >
                登录进入系统
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="/register"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-7 text-[0.9375rem] font-medium text-white backdrop-blur-md transition-all active:scale-[0.98] hover:border-white/30 hover:bg-white/[0.12]"
              >
                注册家属账号
              </Link>
            </div>

            {/* 精密指标微条 */}
            <div className="grid grid-cols-3 gap-3 border-t border-white/[0.09] pt-5">
              <div>
                <p className="tabular font-mono text-lg font-bold text-white sm:text-xl">50 Hz</p>
                <p className="mt-0.5 text-[0.6875rem] text-white/45">双路同步姿态采样</p>
              </div>
              <div>
                <p className="tabular font-mono text-lg font-bold text-teal-300 sm:text-xl">200 ms</p>
                <p className="mt-0.5 text-[0.6875rem] text-white/45">双传感帧配对窗口</p>
              </div>
              <div>
                <p className="tabular font-mono text-lg font-bold text-sky-300 sm:text-xl">100%</p>
                <p className="mt-0.5 text-[0.6875rem] text-white/45">离线证据包可复盘</p>
              </div>
            </div>
          </div>

          {/* 右侧炫技交互舞台：可拖拽实测的膝关节数字孪生 */}
          <InteractiveKneeHero />
        </div>
      </section>

      {/* ==================== 2. Apple 非对称 Bento 能力矩阵 ==================== */}
      <section
        id="showcase"
        className="relative scroll-mt-8 border-t border-white/[0.07] bg-gradient-to-b from-[#070B16] to-[#050811] px-4 py-16 sm:px-8 lg:px-14 lg:py-24 xl:px-20"
      >
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-400">Architecture</p>
            <h2 className="mt-2.5 text-balance text-[1.75rem] font-bold tracking-[-0.02em] text-white sm:text-[2.5rem]">
              不是堆砌图表，
              <span className="inline-block text-white/50">而是临床级质量门控。</span>
            </h2>
          </div>

          {/* 双视角实时切换体验卡 */}
          <DualRolePreview />

          {/* 4 块非对称 Bento 精致暗色玻璃卡片 */}
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Tile 1 (7 col): 实时波形与配对 */}
            <article className="relative overflow-hidden rounded-[26px] border border-white/[0.09] bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-5 sm:p-6 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-teal-300">
                  <Radio className="size-4" />
                  双传感实时流
                </span>
                <span className="rounded-full bg-teal-400/10 px-2.5 py-0.5 font-mono text-[0.6875rem] text-teal-300">
                  P95 - P05 ROM
                </span>
              </div>
              <h3 className="mt-3 text-lg font-bold text-white sm:text-xl">拿不准绝不乱下结论</h3>
              <p className="mt-1.5 text-sm leading-6 text-white/60">
                实时窗口自动比对大腿与小腿三维相对转动，发现佩戴偏移、蓝牙漂移或断帧即刻暂停汇总并提示复核。
              </p>
              {/* Luminous kinematic waveform graphic */}
              <div className="mt-5 overflow-hidden rounded-2xl border border-white/[0.06] bg-black/40 p-3">
                <svg viewBox="0 0 420 92" className="h-20 w-full" aria-hidden="true">
                  <defs>
                    <linearGradient id="waveStroke" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#2DD4BF" />
                      <stop offset="55%" stopColor="#38BDF8" />
                      <stop offset="100%" stopColor="#818CF8" />
                    </linearGradient>
                    <linearGradient id="waveFill" x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <line x1="0" y1="22" x2="420" y2="22" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 4" />
                  <line x1="0" y1="54" x2="420" y2="54" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 4" />
                  <path
                    d="M 0 76 C 32 76, 48 22, 84 22 C 120 22, 134 74, 172 74 C 210 74, 224 14, 264 14 C 304 14, 320 70, 356 70 C 384 70, 398 26, 420 20 L 420 92 L 0 92 Z"
                    fill="url(#waveFill)"
                  />
                  <path
                    d="M 0 76 C 32 76, 48 22, 84 22 C 120 22, 134 74, 172 74 C 210 74, 224 14, 264 14 C 304 14, 320 70, 356 70 C 384 70, 398 26, 420 20"
                    fill="none"
                    stroke="url(#waveStroke)"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                  <circle cx="264" cy="14" r="4.5" fill="#38BDF8" />
                  <circle cx="264" cy="14" r="10" fill="#38BDF8" opacity="0.22" />
                </svg>
              </div>
            </article>

            {/* Tile 2 (5 col): 临床级质量门 */}
            <article className="flex flex-col justify-between rounded-[26px] border border-white/[0.09] bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-5 sm:p-6 lg:col-span-5">
              <div>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
                  <Cpu className="size-4" />
                  算法质量门
                </span>
                <h3 className="mt-3 text-lg font-bold text-white sm:text-xl">三重可信校验</h3>
                <p className="mt-1.5 text-sm leading-6 text-white/60">
                  拒绝混代校准与异常漂移，仅合格训练计入长期康复趋势。
                </p>
              </div>
              <ul className="mt-5 space-y-2.5 text-xs">
                {[
                  "双路归零代次严格一致校验",
                  "三维姿态相对转动交叉核对",
                  "连续回位偏离 > 6° 自动预警",
                ].map((item) => (
                  <li
                    key={item}
                    className="flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.04] px-3.5 py-2.5 text-white/85"
                  >
                    <ShieldCheck className="size-4 shrink-0 text-emerald-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </article>

            {/* Tile 3 (5 col): 离线证据库 */}
            <article className="flex flex-col justify-between rounded-[26px] border border-white/[0.09] bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-5 sm:p-6 lg:col-span-5">
              <div>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-300">
                  <FileCheck2 className="size-4" />
                  离线证据闭环
                </span>
                <h3 className="mt-3 text-lg font-bold text-white sm:text-xl">断网也能完整记录</h3>
                <p className="mt-1.5 text-sm leading-6 text-white/60">
                  Android 网关本地缓存每一场训练，支持导出证据包在浏览器零上传离线回放与复核归档。
                </p>
              </div>
              <div className="mt-5 flex items-center justify-between rounded-2xl border border-white/[0.07] bg-black/35 px-4 py-3 font-mono text-xs">
                <span className="text-indigo-300">tka-local-evidence/v1</span>
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <Lock className="size-3.5" />
                  本机校验
                </span>
              </div>
            </article>

            {/* Tile 4 (7 col): 隐私与适老化 */}
            <article className="flex flex-col justify-between rounded-[26px] border border-white/[0.09] bg-gradient-to-br from-teal-500/[0.10] via-white/[0.04] to-sky-500/[0.08] p-5 sm:p-6 lg:col-span-7">
              <div>
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <Sparkles className="size-4" />
                  患者安全与适老关怀
                </span>
                <h3 className="mt-3 text-lg font-bold text-white sm:text-xl">
                  为长辈与临床团队同时打磨
                </h3>
                <p className="mt-1.5 text-sm leading-6 text-white/65">
                  一键关怀大字模式、严格按患者归属码隔离的数据权限、个人数据随时导出与合规注销，让技术有温度更有底线。
                </p>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2.5 text-center text-xs">
                <div className="rounded-2xl border border-white/[0.08] bg-black/30 px-2 py-3">
                  <Activity className="mx-auto size-4 text-teal-300" />
                  <p className="mt-1.5 font-semibold text-white">长辈大字</p>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-black/30 px-2 py-3">
                  <Lock className="mx-auto size-4 text-sky-300" />
                  <p className="mt-1.5 font-semibold text-white">最小权限</p>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-black/30 px-2 py-3">
                  <ShieldCheck className="mx-auto size-4 text-emerald-300" />
                  <p className="mt-1.5 font-semibold text-white">审计留痕</p>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* ==================== 3. 精炼 4 步临床闭环 ==================== */}
      <section
        id="workflow"
        className="border-t border-white/[0.07] bg-[#050811] px-4 py-16 sm:px-8 lg:px-14 lg:py-24 xl:px-20"
      >
        <div className="mx-auto max-w-6xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-400">Closed Loop</p>
          <h2 className="mt-2.5 text-[1.75rem] font-bold tracking-[-0.02em] text-white sm:text-[2.25rem]">
            四步走完康复闭环。
          </h2>

          <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:mt-12 lg:grid-cols-4">
            {loopSteps.map((step) => (
              <li
                key={step.num}
                className="rounded-[22px] border border-white/[0.08] bg-white/[0.03] p-5 transition-colors hover:border-cyan-400/30 hover:bg-white/[0.05]"
              >
                <span className="font-mono text-sm font-bold text-cyan-400">{step.num}</span>
                <p className="mt-3 text-base font-semibold text-white">{step.title}</p>
                <p className="mt-1.5 text-xs leading-5 text-white/55">{step.desc}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ==================== 4. 旗舰收尾 CTA ==================== */}
      <section className="px-4 pb-16 pt-4 sm:px-8 lg:px-14 lg:pb-24 xl:px-20">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[32px] border border-white/[0.12] bg-gradient-to-br from-[#0C192C] via-[#0A1424] to-[#06181A] px-6 py-14 text-center shadow-[0_30px_90px_-30px_rgba(14,165,233,0.35)] lg:px-16 lg:py-20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-0 h-48 w-[28rem] -translate-x-1/2 rounded-full bg-cyan-400/20 blur-3xl"
          />
          <div className="relative z-10 mx-auto max-w-xl">
            <h2 className="text-[1.75rem] font-bold tracking-tight text-white sm:text-[2.5rem]">
              <span className="inline-block">下一次训练，</span>
              <span className="inline-block bg-gradient-to-r from-teal-300 to-sky-300 bg-clip-text text-transparent">
                从这里开始。
              </span>
            </h2>
            <p className="mt-3 text-sm leading-6 text-white/60 sm:text-base">
              <span className="inline-block">家属与护士统一入口登录，</span>
              <span className="inline-block">系统自动进入各自工作台。</span>
            </p>
            <div className="mt-7 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
              <Link
                href="/login"
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white px-8 text-[0.9375rem] font-semibold text-slate-950 transition-transform active:scale-95 hover:bg-sky-50 sm:w-auto"
              >
                登录进入系统
                <ArrowRight className="size-4" />
              </Link>
              <Link
                href="/register"
                className="inline-flex h-12 w-full items-center justify-center rounded-full border border-white/15 bg-white/[0.06] px-8 text-[0.9375rem] font-medium text-white backdrop-blur transition-colors hover:bg-white/[0.12] sm:w-auto"
              >
                注册家属账号
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== 5. 居中安全须知与极简页脚 ==================== */}
      <footer className="border-t border-white/[0.08] px-4 pb-10 pt-8 sm:px-8 lg:px-14 xl:px-20">
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-1.5 rounded-2xl border border-white/[0.07] bg-white/[0.025] px-4 py-3.5 text-center sm:px-6">
            <p className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-teal-300">
              <ShieldCheck className="size-3.5 shrink-0" />
              康复安全须知
            </p>
            <p className="text-balance text-xs leading-5 text-white/55">
              本平台仅用于术后康复动作记录与医护随访协同，不提供急诊监护或疾病诊断；如出现胸闷气促、小腿剧痛肿胀或切口异常渗液，请立即停止训练并就医。
            </p>
          </div>
          <div className="flex flex-col items-center justify-between gap-4 text-center md:flex-row md:items-center md:text-left [&_a]:text-white/60 [&_a:hover]:text-white [&_nav]:md:items-end">
            <BrandLockup tone="light" subtitle="TKA 术后膝关节康复监测管理平台" className="justify-center md:justify-start" />
            <AccountLinks />
          </div>
        </div>
      </footer>
    </main>
  );
}
